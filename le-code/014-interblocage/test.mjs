// Le Code #014 — tests sur un VRAI PostgreSQL (embedded-postgres), avec deux connexions A et B.
// Vérifie ce que dit la vidéo :
//   a. version naïve (débit puis crédit) + deux virements croisés A→B et B→A : cycle → une transaction échoue en
//      40P01 « deadlock detected », l'autre passe, un virement manque, la somme totale reste juste ;
//   b. version ordonnée (SELECT … ORDER BY id FOR UPDATE), mêmes virements croisés : aucune erreur, les deux passent ;
//   c. le réessai : 40P01 simulé → rollback, réessayé → réussi ; une autre erreur n'est pas réessayée ; borné ;
//      c bis. même chose quand le 40P01 tombe sur le SELECT … FOR UPDATE (transaction avortée → ROLLBACK obligatoire) ;
//   d. l'extrait de la vidéo est dans virement.mjs à l'identique ; ≤ 10 lignes, ≤ 32 caractères, sans crochet de test.
// L'entrelacement est forcé sans `sleep` : un point de rendez-vous (`rendezVous`) retient chaque virement après sa
// première écriture jusqu'à ce que l'AUTRE ait aussi la sienne. Résultat identique à chaque exécution
// (sauf QUEL virement est annulé : la doc dit « difficile à prévoir » ; le test n'en fait donc pas une règle).
// Lancer : npm install && npm test   (Node 18+ ; télécharge les binaires PostgreSQL via npm)
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { virementNaif, virement, avecReessai } from './virement.mjs';

const dir = mkdtempSync(join(tmpdir(), 'lecode014-'));
const port = 56000 + Math.floor(Math.random() * 1000);
const serveur = new EmbeddedPostgres({ databaseDir: dir, user: 'gazette', password: 'gazette', port, persistent: false, onLog: () => {} });
await serveur.initialise();
await serveur.start();
await serveur.createDatabase('banque');
const conf = { host: 'localhost', port, user: 'gazette', password: 'gazette', database: 'banque' };
const connexion = async () => { const c = new pg.Client(conf); await c.connect(); return c; };

let n = 0; const ok = (m) => { n++; console.log('✓ ' + m); };
const [admin, A, B] = [await connexion(), await connexion(), await connexion()];
await admin.query(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

// Exemple : compte 1 = 100 €, compte 2 = 100 €. Virement « A » : 1 → 2 de 10 €. Virement « B » : 2 → 1 de 25 €.
const remettre = async () => {
  await admin.query('TRUNCATE comptes');
  await admin.query('INSERT INTO comptes (id, solde) VALUES (1, 100), (2, 100)');
};
const soldes = async () => (await admin.query('SELECT id, solde FROM comptes ORDER BY id')).rows.map((r) => r.solde);

// Rendez-vous : le n-ième arrivant attend que les `n` soient arrivés (aucun sleep).
const rendezVous = (nb) => {
  let arrives = 0; let ouvrir; const porte = new Promise((r) => { ouvrir = r; });
  return async () => { if (++arrives >= nb) ouvrir(); await porte; };
};
// Enveloppe d'une connexion : exécute `action()` UNE fois, juste après la 1re requête dont le texte correspond à `motif`.
const apres = (db, motif, action) => {
  let fait = false;
  return { async query(texte, valeurs) {
    const r = await db.query(texte, valeurs);
    if (!fait && motif.test(texte)) { fait = true; await action(); }
    return r;
  } };
};
// Lance les deux virements croisés ; renvoie, pour chacun, 'ok' ou le code d'erreur.
const croises = (fn, dbA, dbB) => Promise.all([
  fn(dbA, 1, 2, 10).then(() => 'ok', (e) => e),
  fn(dbB, 2, 1, 25).then(() => 'ok', (e) => e),
]);
const statut = (r) => (r === 'ok' ? 'ok' : r.code);

try {
  // a. Naïf : chacun garde sa 1re ligne (le débit) jusqu'à ce que l'autre ait la sienne, puis demande la 2e → cycle.
  await remettre();
  const rdv = rendezVous(2);
  const t0 = Date.now();
  const ra = await croises(virementNaif, apres(A, /solde - /, rdv), apres(B, /solde - /, rdv));
  const ms = Date.now() - t0;
  const codes = ra.map(statut).sort();
  assert.deepEqual(codes, ['40P01', 'ok']);
  const echec = ra.find((r) => r !== 'ok');
  assert.equal(echec.message, 'deadlock detected');
  assert.ok(ms >= 900, `l'interblocage n'est détecté qu'après deadlock_timeout (1 s) : ${ms} ms`);
  const sa = await soldes();
  assert.equal(sa[0] + sa[1], 200);                                   // la somme totale reste juste (aucun euro perdu)
  const attendus = ra[0] === 'ok' ? [100 - 10, 100 + 10] : [100 + 25, 100 - 25];   // A→B seul : 90/110 ; B→A seul : 125/75
  assert.deepEqual(sa, ra[0] === 'ok' ? [90, 110] : [125, 75]);
  assert.deepEqual(sa, attendus);
  assert.equal((await A.query('SELECT 1 AS vivant')).rows[0].vivant, 1);   // ROLLBACK fait : connexions réutilisables
  assert.equal((await B.query('SELECT 1 AS vivant')).rows[0].vivant, 1);
  ok(`Naïf, virements croisés : ${codes.join(' + ')} (« ${echec.message} », erreur détectée après ≈ ${(ms / 1000).toFixed(1)} s) ; un virement manque (soldes ${sa.join(' / ')} €), somme totale ${sa[0] + sa[1]} € juste`);

  // b. Ordonné : les deux demandent leurs verrous dans l'ordre des id ; l'un attend l'autre, aucune erreur.
  await remettre();
  const rdvB = rendezVous(2);                       // les deux ont fait BEGIN avant de verrouiller : vraie course
  const rb = await croises(virement, apres(A, /^BEGIN/, rdvB), apres(B, /^BEGIN/, rdvB));
  assert.deepEqual(rb, ['ok', 'ok']);
  const sb = await soldes();
  assert.deepEqual(sb, [100 - 10 + 25, 100 + 10 - 25]);                // 115 / 85 : les deux virements sont passés
  ok(`Ordonné (ORDER BY id FOR UPDATE), mêmes virements croisés : ${rb.join(' + ')}, aucune erreur ; soldes ${sb.join(' / ')} € (100 − 10 + 25, 100 + 10 − 25)`);

  // Le plan confirme l'ordre : le verrouillage (LockRows) s'applique APRÈS le tri.
  const plan = (await admin.query('EXPLAIN SELECT id FROM comptes WHERE id IN (1, 2) ORDER BY id FOR UPDATE')).rows.map((r) => r['QUERY PLAN']).join('\n');
  assert.match(plan, /LockRows[\s\S]*Sort|LockRows[\s\S]*Index/);

  // c. Réessai. 40P01 simulé sur le 1er essai (le virement échoue, ROLLBACK fait), 2e essai : réussi.
  await remettre();
  const journal = [];
  const final = await avecReessai(async (essai) => {
    const db = essai === 1
      ? apres(A, /^UPDATE/, async () => { throw Object.assign(new Error('deadlock detected'), { code: '40P01' }); })
      : A;
    try { await virement(db, 1, 2, 10); journal.push(`essai ${essai} → réussi`); return 'fait'; }
    catch (e) { journal.push(`essai ${essai} → ${e.code}`); throw e; }
  });
  assert.equal(final, 'fait');
  assert.deepEqual(journal, ['essai 1 → 40P01', 'essai 2 → réussi']);
  assert.deepEqual(await soldes(), [90, 110]);                         // débité UNE seule fois : le 1er essai a été défait
  // une autre erreur n'est pas réessayée
  let appels = 0;
  await assert.rejects(avecReessai(async () => { appels++; throw Object.assign(new Error('autre'), { code: '23505' }); }), { code: '23505' });
  assert.equal(appels, 1);
  // le réessai est borné
  appels = 0;
  await assert.rejects(avecReessai(async () => { appels++; throw Object.assign(new Error('deadlock detected'), { code: '40P01' }); }, 3), { code: '40P01' });
  assert.equal(appels, 3);
  ok(`Réessai : ${journal.join(', ')} ; soldes ${(await soldes()).join(' / ')} € (débité une seule fois) ; une autre erreur (23505) n'est pas réessayée ; borné à 3 essais`);

  // c bis. Réessai quand le 40P01 tombe sur le verrouillage lui-même (le SELECT … FOR UPDATE) : un vrai 40P01 laisse la
  // transaction avortée ; sans ROLLBACK, l'essai suivant serait refusé (25P02 « current transaction is aborted »).
  // On avorte donc réellement la transaction (requête en erreur) avant de lever le 40P01 simulé.
  await remettre();
  const journal2 = [];
  const final2 = await avecReessai(async (essai) => {
    const db = essai === 1
      ? apres(A, /SELECT id FROM comptes/, async () => {
        await A.query('SELECT 1/0').catch(() => {});
        throw Object.assign(new Error('deadlock detected'), { code: '40P01' });
      })
      : A;
    try { await virement(db, 1, 2, 10); journal2.push(`essai ${essai} → réussi`); return 'fait'; }
    catch (e) { journal2.push(`essai ${essai} → ${e.code}`); throw e; }
  });
  assert.equal(final2, 'fait');
  assert.deepEqual(journal2, ['essai 1 → 40P01', 'essai 2 → réussi']);
  assert.deepEqual(await soldes(), [90, 110]);
  ok(`Réessai, 40P01 sur le SELECT … FOR UPDATE (transaction réellement avortée) : ${journal2.join(', ')} ; ROLLBACK fait, soldes ${(await soldes()).join(' / ')} €`);

  // d. Les extraits de la vidéo.
  const src = readFileSync(new URL('./virement.mjs', import.meta.url), 'utf8');
  const extraire = (nom) => {
    const m = src.match(new RegExp(`^( *)// <${nom}>\\n([\\s\\S]*?)^ *// </${nom}>`, 'm'));
    assert.ok(m, `repères ${nom} introuvables`);
    const retrait = m[1].length;
    return m[2].split('\n').filter((l, i, t) => l !== '' || i < t.length - 1).map((l) => {
      assert.ok(l.startsWith(' '.repeat(retrait)), 'retrait incohérent');
      return l.slice(retrait);
    }).join('\n');
  };
  const infos = [];
  for (const nom of ['extrait-video', 'extrait-reessai']) {
    const extrait = extraire(nom);
    const lignes = extrait.split('\n');
    assert.ok(lignes.length <= 10, `${nom} : ${lignes.length} lignes`);
    const max = Math.max(...lignes.map((l) => l.length));
    assert.ok(max <= 32, 'ligne trop longue : ' + lignes.find((l) => l.length > 32));
    assert.ok(!/rendezVous|apres|action|motif|glisser|test/i.test(extrait), 'crochet de test dans ' + nom);
    assert.equal(extrait, readFileSync(new URL(`./${nom}.txt`, import.meta.url), 'utf8').trimEnd(), `${nom}.txt diffère du module`);
    infos.push(`${nom} : ${lignes.length} lignes, ${max} car. max`);
  }
  ok(`les extraits de la vidéo sont le code du module, à l'identique, sans crochet de test (${infos.join(' ; ')})`);

  console.log(`\n${n}/${n} tests verts`);
} finally {
  await Promise.all([admin, A, B].map((c) => c.end()));
  await serveur.stop();
}
