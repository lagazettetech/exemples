// Le Code #012 — tests sur un VRAI PostgreSQL (embedded-postgres), avec deux connexions :
// A = le relevé (ou le retrait), B = le virement, validé (COMMIT) au milieu de la transaction de A.
// Vérifie ce que dit la vidéo :
//   1. Read Committed (défaut) : A lit le solde, B valide un virement de 30 €, A lit les opérations → ça ne tombe pas juste ;
//   2. Repeatable Read, même entrelacement : solde = somme (valeurs d'avant le virement) ; la transaction suivante le voit ;
//   3. l'instantané Repeatable Read est pris à la PREMIÈRE requête, pas au BEGIN ;
//   4. Repeatable Read + A modifie la ligne que B a changée après son instantané → erreur 40001 ;
//   5. avecReessai : le 1er essai échoue en 40001, le 2e réussit ;
//   6. l'extrait de la vidéo est dans releve.js à l'identique ; ≤ 10 lignes, ≤ 32 caractères.
// L'entrelacement est forcé par `glisserApres` (le virement de B est lancé juste après une requête précise de A) :
// pas de `sleep`, le résultat est le même à chaque exécution.
// Lancer : npm install && npm test   (Node 18+ ; télécharge les binaires PostgreSQL via npm)
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { releveNaif, releve, virement, retrait, avecReessai, glisserApres } from './releve.js';

const dir = mkdtempSync(join(tmpdir(), 'lecode012-'));
const port = 56000 + Math.floor(Math.random() * 1000);
const serveur = new EmbeddedPostgres({ databaseDir: dir, user: 'gazette', password: 'gazette', port, persistent: false, onLog: () => {} });
await serveur.initialise();
await serveur.start();
await serveur.createDatabase('banque');
const conf = { host: 'localhost', port, user: 'gazette', password: 'gazette', database: 'banque' };
const connexion = async () => { const c = new pg.Client(conf); await c.connect(); return c; };

let n = 0; const ok = (m) => { n++; console.log('✓ ' + m); };
// Trois connexions : `admin` prépare et contrôle les données ; A et B sont les deux acteurs concurrents.
const [admin, A, B] = [await connexion(), await connexion(), await connexion()];
await admin.query(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

// Exemple : compte 1 = 100 €, compte 2 = 500 €, chacun avec une opération de dépôt (solde = somme des opérations).
const remettre = async () => {
  await admin.query('TRUNCATE operations, comptes');
  await admin.query('INSERT INTO comptes (id, solde) VALUES (1, 100), (2, 500)');
  await admin.query('INSERT INTO operations (compte_id, montant) VALUES (1, 100), (2, 500)');
};
const etat = async (id = 1) => (await admin.query(
  `SELECT c.solde, (SELECT sum(montant)::int FROM operations WHERE compte_id = c.id) AS operations
     FROM comptes c WHERE c.id = $1`, [id])).rows[0];
// Le virement de 30 € du compte 2 vers le compte 1, sur la connexion B (validé avant de rendre la main).
const virementB = () => virement(B, 2, 1, 30);

try {
  // 1. Read Committed : B valide son virement ENTRE les deux SELECT de A.
  await remettre();
  const niveau = (await A.query('SHOW default_transaction_isolation')).rows[0].default_transaction_isolation;
  assert.equal(niveau, 'read committed');
  const naif = await releveNaif(glisserApres(A, /FROM comptes/, virementB), 1);
  assert.deepEqual(naif, { solde: 100, operations: 130 });
  const e1 = await etat();
  assert.deepEqual(e1, { solde: 130, operations: 130 });   // la base, elle, est cohérente
  ok(`Read Committed (défaut : ${niveau}) : A lit solde ${naif.solde} €, B valide un virement de 30 €, A lit opérations ${naif.operations} € → le relevé ne tombe pas juste (base : ${e1.solde} € / ${e1.operations} €)`);

  // 2. Repeatable Read, même entrelacement.
  await remettre();
  const rr = await releve(glisserApres(A, /FROM comptes/, virementB), 1);
  assert.deepEqual(rr, { solde: 100, operations: 100 });
  const apres = await releve(A, 1);
  assert.deepEqual(apres, { solde: 130, operations: 130 });
  ok(`Repeatable Read, même entrelacement : solde ${rr.solde} €, opérations ${rr.operations} € (cohérent, la photo d'avant le virement) ; transaction suivante : ${apres.solde} € / ${apres.operations} €`);

  // 3. L'instantané est pris à la première requête, pas au BEGIN : B valide entre BEGIN et le 1er SELECT.
  await remettre();
  const tardif = await releve(glisserApres(A, /^BEGIN/, virementB), 1);
  assert.deepEqual(tardif, { solde: 130, operations: 130 });
  ok(`Repeatable Read : virement validé entre BEGIN et le 1er SELECT → A voit ${tardif.solde} € / ${tardif.operations} € (la photo est prise à la 1re requête, pas au BEGIN)`);

  // 4. Repeatable Read + écriture : A lit le compte 1 (instantané), B le modifie et valide, A veut le débiter.
  await remettre();
  const erreur = await retrait(glisserApres(A, /FROM comptes/, virementB), 1, 10).then(() => null, (e) => e);
  assert.ok(erreur, 'le retrait aurait dû échouer');
  assert.equal(erreur.code, '40001');
  assert.equal(erreur.message, 'could not serialize access due to concurrent update');
  assert.equal((await A.query('SELECT 1 AS vivant')).rows[0].vivant, 1);   // ROLLBACK fait : la connexion A est réutilisable
  const e4 = await etat();
  assert.deepEqual(e4, { solde: 130, operations: 130 });                  // le virement est passé, le retrait non
  ok(`Repeatable Read + A débite 10 € sur la ligne modifiée par B après son instantané → erreur ${erreur.code} « ${erreur.message} » ; rien d'écrit par A (base : ${e4.solde} € / ${e4.operations} €)`);

  // 5. avecReessai : B ne glisse son virement que pendant le 1er essai.
  await remettre();
  const journal = [];
  const final = await avecReessai(async (essai) => {
    const db = essai === 1 ? glisserApres(A, /FROM comptes/, virementB) : A;
    try {
      const solde = await retrait(db, 1, 10);
      journal.push(`essai ${essai} → réussi`);
      return solde;
    } catch (e) { journal.push(`essai ${essai} → ${e.code}`); throw e; }
  });
  assert.deepEqual(journal, ['essai 1 → 40001', 'essai 2 → réussi']);
  const e5 = await etat();
  assert.equal(final, 120);
  assert.deepEqual(e5, { solde: 120, operations: 120 });
  // et une autre erreur ne déclenche aucun réessai
  let appels = 0;
  await assert.rejects(avecReessai(async () => { appels++; throw Object.assign(new Error('autre'), { code: '23505' }); }), { code: '23505' });
  assert.equal(appels, 1);
  ok(`avecReessai : ${journal.join(', ')} ; base : ${e5.solde} € / ${e5.operations} € (100 + 30 − 10) ; une autre erreur (23505) n'est pas réessayée`);

  // 6. L'extrait de la vidéo.
  const extrait = readFileSync(new URL('./extrait-video.txt', import.meta.url), 'utf8').trimEnd();
  const lignes = extrait.split('\n');
  assert.ok(lignes.length <= 10, lignes.length + ' lignes');
  const max = Math.max(...lignes.map((l) => l.length));
  assert.ok(max <= 32, 'ligne trop longue : ' + lignes.find((l) => l.length > 32));
  const src = readFileSync(new URL('./releve.js', import.meta.url), 'utf8');
  assert.ok(src.includes(extrait), "l'extrait n'est pas dans releve.js à l'identique");
  assert.ok(!/glisser|action|motif/.test(extrait), "le crochet de test n'apparaît pas dans l'extrait");
  ok(`l'extrait de la vidéo est le code de releve, à l'identique : ${lignes.length} lignes, ${max} caractères max, sans crochet de test`);

  console.log(`\n${n}/${n} tests verts`);
} finally {
  await Promise.all([admin, A, B].map((c) => c.end()));
  await serveur.stop();
}
