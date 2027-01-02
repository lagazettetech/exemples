// Tests du Code #022 (node --test, aucune dépendance). Horloge contrôlée : aucune attente réelle.
//   1. PANNE : écrire sur la principale puis lire sur la copie → introuvable ; plus tard → trouvé
//   2. « attendre N ms » échoue quand le retard dépasse N
//   3. repère de session : juste après l'écriture → principale (trouvé) ; copie à jour → copie
//   4. un autre utilisateur sans repère lit la copie (la principale n'est pas chargée)
//   5. extrait-video.txt = code testé (dans replica.js, exécuté tel quel), ≤ 10 lignes, ≤ 32 car.
// Lancer : npm test (ou node --test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  creerHorloge, Principale, Copie, creerSession, publier,
  creerRouteur, creerRouteurNaif, lireApresAttente,
} from './replica.js';

function monde(retard = 800) {
  const horloge = creerHorloge();
  const principale = new Principale(horloge);
  const copie = new Copie(principale, horloge, retard);
  return { horloge, principale, copie };
}

test('1. panne reproduite : le post écrit est introuvable sur la copie, puis trouvé plus tard', () => {
  const { horloge, principale, copie } = monde(800);
  const moi = creerSession();
  const naif = creerRouteurNaif(copie);

  publier(principale, moi, 'post-1', 'Mon premier post');
  assert.equal(principale.lire('post-1'), 'Mon premier post'); // la principale l'a
  assert.equal(naif.lire('post-1'), null); // la copie ne l'a pas encore : « introuvable »
  assert.equal(copie.version, 0);

  horloge.avancer(799);
  assert.equal(naif.lire('post-1'), null); // toujours en retard d'une milliseconde
  horloge.avancer(1);
  assert.equal(naif.lire('post-1'), 'Mon premier post'); // rien n'était perdu : c'était un retard
  assert.equal(copie.version, 1);
});

test('2. « attendre N ms » échoue quand le retard dépasse N', () => {
  // Le retard est de 800 ms : attendre 500 ms ne suffit pas.
  const a = monde(800);
  publier(a.principale, creerSession(), 'p', 'texte');
  assert.equal(lireApresAttente(a.copie, a.horloge, 'p', 500), null);

  // Un jour de charge, le retard passe à 3 000 ms : même une attente de 2 000 ms échoue.
  const b = monde(3000);
  publier(b.principale, creerSession(), 'p', 'texte');
  assert.equal(lireApresAttente(b.copie, b.horloge, 'p', 2000), null);

  // Attendre plus que le retard marche, mais il faut connaître le retard d'avance.
  const c = monde(800);
  publier(c.principale, creerSession(), 'p', 'texte');
  assert.equal(lireApresAttente(c.copie, c.horloge, 'p', 800), 'texte');
});

test('3. avec repère de session : principale juste après l\'écriture, copie une fois à jour', () => {
  const { horloge, principale, copie } = monde(800);
  const routeur = creerRouteur(principale, copie);
  const moi = creerSession();

  publier(principale, moi, 'post-1', 'Mon premier post');
  assert.equal(moi.version, 1); // le repère = version de ma dernière écriture

  // Juste après : la copie est en retard (version 0 < 1) → servie par la principale.
  assert.equal(routeur.lire('post-1', moi), 'Mon premier post');
  assert.equal(principale.lectures, 1);
  assert.equal(copie.lectures, 0);

  // Une fois la copie à jour (version 1 >= 1) → servie par la copie.
  horloge.avancer(800);
  assert.equal(copie.version, 1);
  assert.equal(routeur.lire('post-1', moi), 'Mon premier post');
  assert.equal(principale.lectures, 1); // pas une de plus
  assert.equal(copie.lectures, 1);

  // Une deuxième écriture relève le repère : de nouveau la principale, jusqu'au rattrapage.
  publier(principale, moi, 'post-2', 'Mon deuxième post');
  assert.equal(moi.version, 2);
  assert.equal(routeur.lire('post-2', moi), 'Mon deuxième post');
  assert.equal(principale.lectures, 2);
  horloge.avancer(800);
  assert.equal(routeur.lire('post-2', moi), 'Mon deuxième post');
  assert.equal(principale.lectures, 2);
});

test('4. un autre utilisateur sans repère lit la copie : la principale n\'est pas chargée', () => {
  const { horloge, principale, copie } = monde(800);
  const routeur = creerRouteur(principale, copie);
  const moi = creerSession();
  const autre = creerSession(); // n'a rien écrit : version 0

  publier(principale, moi, 'post-1', 'Mon premier post');

  // L'autre lit à la volée : la copie (version 0 >= 0), qui n'a pas encore le post. Ce n'est pas grave :
  // il n'a pas de raison de l'attendre.
  assert.equal(routeur.lire('post-1', autre), null);
  horloge.avancer(800);
  assert.equal(routeur.lire('post-1', autre), 'Mon premier post');

  for (let i = 0; i < 100; i += 1) routeur.lire('post-1', autre);
  assert.equal(principale.lectures, 0);
  assert.equal(copie.lectures, 102);
});

test('5. extrait-video.txt = code testé (dans replica.js, exécuté tel quel), ≤ 10 lignes, ≤ 32 car.', () => {
  const extrait = readFileSync(new URL('./extrait-video.txt', import.meta.url), 'utf8').trimEnd();
  const lignes = extrait.split('\n');
  assert.ok(lignes.length <= 10, `${lignes.length} lignes`);
  for (const l of lignes) assert.ok(l.length <= 32, `${l.length} car. : ${l}`);

  // Le bloc entre les deux repères de replica.js, sans l'indentation de 2 espaces.
  const source = readFileSync(new URL('./replica.js', import.meta.url), 'utf8').split('\n');
  const debut = source.findIndex((l) => l.includes('--- extrait-video.txt'));
  const fin = source.findIndex((l) => l.includes('--- fin de l\'extrait'));
  assert.ok(debut >= 0 && fin > debut);
  const bloc = source.slice(debut + 1, fin).map((l) => l.replace(/^ {2}/, '')).join('\n');
  assert.equal(bloc, extrait);

  // Exécuté tel quel, avec une copie et une principale de poche.
  const essai = (versionCopie, versionSession) => {
    const ctx = vm.createContext({
      copie: { version: versionCopie, lire: () => 'copie' },
      principale: { lire: () => 'principale' },
    });
    return vm.runInContext(`${extrait}\nlire('x', { version: ${versionSession} })`, ctx);
  };
  assert.equal(essai(0, 1), 'principale');
  assert.equal(essai(1, 1), 'copie');
  assert.equal(essai(2, 1), 'copie');
  assert.equal(essai(0, 0), 'copie');
});
