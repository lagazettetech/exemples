// Tests du Code #020 (node --test, aucune dépendance). Temps = EXEMPLE, seuils volontairement larges.
//   1. motifs corrigés : 100 000 caractères en moins de 50 ms
//   2. SYMPTÔME : motif ambigu, 4 caractères de plus → plus de 5 fois plus long (≈ ×2 par caractère)
//   3. pendant la regex, la boucle d'événements est bloquée : un setTimeout(0) programmé avant passe après
//   4. un délai d'expiration autour de la regex ne la coupe pas : elle va au bout, le délai n'a jamais la main
//   5. motifs corrigés = mêmes réponses que les ambigus (toutes les chaînes courtes + adresses réalistes)
//   6. garde de longueur : au-delà de MAX, la regex n'est même pas lancée
//   7. limite : la garde ne sauve pas un motif ambigu (23 caractères passent, le doublement reste)
//   8. extrait-video.txt = code testé (dans motifs.js mot pour mot, exécuté tel quel)
// Lancer : npm test (ou node --test), environ 1 s.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { lent, sur, MAX, valide, emailLent, emailSur, valideEmail } from './motifs.js';

/** Durée (ms) d'un appel f(). */
function duree(f) {
  const debut = performance.now();
  f();
  return performance.now() - debut;
}

/** Médiane de `fois` mesures : un ramasse-miettes ou un autre processus ne fausse pas tout. */
function mediane(f, fois = 5) {
  const t = Array.from({ length: fois }, () => duree(f)).sort((a, b) => a - b);
  return t[Math.floor(fois / 2)];
}

const attaque = (n) => 'a'.repeat(n) + '!'; // n « a » puis un caractère qui fait tout échouer

// Échauffement : la première exécution d'une regex inclut sa compilation.
for (const re of [lent, sur, emailLent, emailSur]) re.test(attaque(12));

test('1. motifs corrigés : 100 000 caractères en moins de 50 ms', () => {
  const cas = [
    [sur, attaque(100_000)],
    [sur, 'a'.repeat(100_000)],
    [emailSur, attaque(100_000)],
    [emailSur, 'a.'.repeat(50_000) + '!'],
    [emailSur, 'a'.repeat(100_000) + '@exemple'],
    [emailSur, 'a@' + 'b.'.repeat(50_000) + '!'],
  ];
  for (const [re, texte] of cas) {
    const t = mediane(() => re.test(texte), 3);
    assert.ok(t < 50, `${re} sur ${texte.length} caractères : ${t.toFixed(2)} ms`);
  }
});

test('2. symptôme : motif ambigu, 4 caractères de plus → plus de 5 fois plus long (≈ ×2 par caractère)', () => {
  // En théorie ×16 pour 4 caractères (2^4) ; le seuil ×5 laisse de la marge au bruit de mesure.
  for (const [re, n] of [[lent, 18], [emailLent, 20]]) {
    const avant = mediane(() => re.test(attaque(n)));
    const apres = mediane(() => re.test(attaque(n + 4)), 3);
    const parCaractere = (apres / avant) ** (1 / 4);
    assert.ok(apres > 5 * avant,
      `${re} : n = ${n} → ${avant.toFixed(2)} ms, n = ${n + 4} → ${apres.toFixed(2)} ms (×${parCaractere.toFixed(2)} par caractère)`);
  }
});

test('3. boucle d\'événements bloquée : un setTimeout(0) programmé avant la regex ne passe qu\'après elle', async () => {
  let execute = false;
  const programme = performance.now();
  const minuteur = new Promise((ok) => setTimeout(() => {
    execute = true;
    ok(performance.now() - programme);
  }, 0));
  const tRegex = duree(() => assert.equal(lent.test(attaque(24)), false));
  assert.equal(execute, false, 'le minuteur « 0 ms » n\'a pas pu passer pendant la regex');
  const attente = await minuteur;
  assert.ok(tRegex > 20, `regex trop rapide pour la démonstration : ${tRegex.toFixed(1)} ms`);
  assert.ok(attente >= tRegex, `minuteur à ${attente.toFixed(1)} ms, regex ${tRegex.toFixed(1)} ms`);
});

test('4. un délai d\'expiration de 10 ms autour de la regex ne la coupe pas', async () => {
  const verifier = async (texte) => lent.test(texte); // async ne rend pas la regex asynchrone
  // Le délai est armé AVANT de lancer la vérification, comme on le ferait pour une requête réseau.
  const avecDelai = (f, ms) => {
    const delai = new Promise((_, non) => setTimeout(() => non(new Error('délai dépassé')), ms));
    return Promise.race([delai, f()]);
  };
  const debut = performance.now();
  const reponse = await avecDelai(() => verifier(attaque(23)), 10);
  const ecoule = performance.now() - debut;
  // La regex a répondu (false) bien après les 10 ms : le délai n'a jamais eu la main pour la couper.
  assert.equal(reponse, false);
  assert.ok(ecoule > 10, `${ecoule.toFixed(1)} ms`);
});

/** Toutes les chaînes de longueur 0 à `max` sur `alphabet`. */
function* toutes(alphabet, max) {
  let niveau = [''];
  for (let l = 0; l <= max; l++) {
    yield* niveau;
    niveau = niveau.flatMap((s) => [...alphabet].map((c) => s + c));
  }
}

test('5. motifs corrigés = mêmes réponses que les ambigus (toutes les chaînes courtes + adresses réalistes)', () => {
  // Chaînes courtes : le motif ambigu y répond vite, on peut comparer partout.
  let n = 0;
  for (const s of toutes('ab', 12)) {
    assert.equal(sur.test(s), lent.test(s), JSON.stringify(s));
    n++;
  }
  for (const s of toutes('aB0.-_@!', 6)) {
    assert.equal(emailSur.test(s), emailLent.test(s), JSON.stringify(s));
    n++;
  }
  assert.ok(n > 300_000, `${n} chaînes comparées`);

  const valides = ['jean.martin@exemple.fr', 'J_M-2@a.b.c', 'contact@la-gazette.tech', 'x@y.z',
    'prenom.nom.2026@sous.domaine.exemple.org'];
  const invalides = ['.jean@x.fr', 'jean..m@x.fr', 'jean.@x.fr', 'jean@x', 'jean@.fr', 'jean@x..fr',
    'jean martin@x.fr', '@x.fr', 'jean@x.fr.', 'jean.martin', 'aaaaaaaaaaaa!'];
  for (const s of valides) {
    assert.equal(emailSur.test(s), true, s);
    assert.equal(emailLent.test(s), true, s);
  }
  for (const s of invalides) {
    assert.equal(emailSur.test(s), false, s);
    assert.equal(emailLent.test(s), false, s);
  }
});

test('6. garde de longueur : au-delà de MAX, la regex n\'est même pas lancée', () => {
  assert.equal(MAX, 254);
  let appels = 0;
  const espion = { test: () => { appels++; return true; } };
  assert.equal(valide('a'.repeat(MAX), espion), true);
  assert.equal(appels, 1);
  assert.equal(valide('a'.repeat(MAX + 1), espion), false);
  assert.equal(valide(attaque(100_000), espion), false);
  assert.equal(appels, 1, 'texte trop long : regex jamais appelée');

  assert.equal(valideEmail('jean.martin@exemple.fr'), true);
  assert.equal(valideEmail('jean..martin@exemple.fr'), false);
  const longue = 'a'.repeat(64) + '@' + 'b'.repeat(63) + '.' + 'c'.repeat(63) + '.' + 'd'.repeat(59) + '.fr';
  assert.equal(longue.length, 255);
  assert.equal(emailSur.test(longue), true, 'le motif seul l\'accepterait');
  assert.equal(valideEmail(longue), false, 'la garde la refuse (255 > 254)');
});

test('7. limite : la garde ne sauve pas un motif ambigu (23 caractères passent, le doublement reste)', () => {
  assert.ok(attaque(22).length <= MAX);
  const avant = mediane(() => valide(attaque(18), lent));
  const apres = mediane(() => valide(attaque(22), lent), 3);
  assert.ok(apres > 5 * avant, `n = 18 → ${avant.toFixed(2)} ms, n = 22 → ${apres.toFixed(2)} ms`);
});

test('8. extrait-video.txt = code testé : ≤ 10 lignes, ≤ 32 caractères, dans motifs.js, exécuté tel quel', () => {
  const extrait = readFileSync(new URL('./extrait-video.txt', import.meta.url), 'utf8').replace(/\n$/, '');
  const lignes = extrait.split('\n');
  assert.ok(lignes.length <= 10, `${lignes.length} lignes`);
  for (const l of lignes) assert.ok([...l].length <= 32, `ligne trop longue (${[...l].length}) : ${l}`);
  const source = readFileSync(new URL('./motifs.js', import.meta.url), 'utf8');
  assert.ok(source.includes(extrait + '\n'), 'extrait absent de motifs.js');

  // Exécuté dans un contexte vierge : mêmes motifs, même garde que le module.
  const x = vm.runInNewContext(extrait + '\n({ lent, sur, MAX, valide });');
  assert.equal(x.lent.source, lent.source);
  assert.equal(x.sur.source, sur.source);
  assert.equal(x.MAX, MAX);
  for (const s of ['', 'a', 'aaaa', 'aab', 'b', attaque(16)]) {
    assert.equal(x.lent.test(s), lent.test(s), s);
    assert.equal(x.sur.test(s), lent.test(s), s);
  }
  assert.equal(x.valide('a'.repeat(254), x.sur), true);
  assert.equal(x.valide('a'.repeat(255), x.sur), false);
  assert.equal(x.valide(attaque(100_000), x.lent), false, 'garde : le motif ambigu n\'est pas lancé');
  // Le motif ambigu de l'extrait double bien lui aussi (4 caractères de plus → plus de ×5).
  const avant = mediane(() => x.lent.test(attaque(18)));
  const apres = mediane(() => x.lent.test(attaque(22)), 3);
  assert.ok(apres > 5 * avant, `${avant.toFixed(2)} → ${apres.toFixed(2)} ms`);
});
