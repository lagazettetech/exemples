// Tests du Code (hors série) — vérifie ce que dit la vidéo (Node 18+, aucune dépendance) :
//   1. SHA-256 sans sel : deux comptes au même mot de passe → même empreinte (le symptôme) ;
//   2. scrypt + sel aléatoire : même mot de passe → empreintes différentes ;
//   3. verifier : bon mot de passe → true, un caractère de différence → false ;
//   4. format stocké : N = 131072, r = 8, p = 1, sel 16 octets, clé 64 octets ;
//   5. N = 2^17 sans lever maxmem → ERR_CRYPTO_INVALID_SCRYPT_PARAMS (défauts de Node trop bas) ;
//   6. aRehacher : une empreinte au défaut de Node (N = 2^14) est à refaire ;
//   7. version asynchrone : le serveur continue de tourner pendant le calcul ; scryptSync le bloque ;
//   8. un essai scrypt coûte au moins 1 000 fois un essai SHA-256 (pas de seuil de temps absolu) ;
//   9. extrait-video.txt exécuté tel quel + mutations (mauvaise saisie, maxmem retiré).
// Lancer : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { sha256, scryptP, hacher, lire, verifier, aRehacher, REGLAGE } from './mdp.js';

// Exemple : deux comptes fictifs qui ont choisi le même mot de passe.
const MDP = 'soleil123';

test('1. SHA-256 sans sel : même mot de passe → même empreinte (la base trahit qui le partage)', () => {
  const alice = sha256(MDP);
  const bruno = sha256(MDP);
  assert.equal(alice, bruno);
  assert.equal(alice.length, 64); // 32 octets en hexadécimal
  assert.notEqual(sha256('soleil124'), alice);
});

test('2. scrypt + sel aléatoire : même mot de passe → deux empreintes différentes', async () => {
  const alice = await hacher(MDP);
  const bruno = await hacher(MDP);
  assert.notEqual(alice, bruno);
  assert.notDeepEqual(lire(alice).sel, lire(bruno).sel);
  assert.notDeepEqual(lire(alice).cle, lire(bruno).cle);
});

test('3. verifier : bon mot de passe → true ; un caractère de différence → false', async () => {
  const stocke = await hacher(MDP);
  assert.equal(await verifier(MDP, stocke), true);
  assert.equal(await verifier('soleil124', stocke), false);
  assert.equal(await verifier('Soleil123', stocke), false);
});

test('4. format stocké : scrypt$131072$8$1$sel(16 octets)$clé(64 octets)', async () => {
  const stocke = await hacher(MDP);
  assert.match(stocke, /^scrypt\$131072\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  const { N, r, p, sel, cle } = lire(stocke);
  assert.deepEqual({ N, r, p }, { N: 131072, r: 8, p: 1 });
  assert.equal(N, 2 ** 17);
  assert.equal(sel.length, 16);
  assert.equal(cle.length, 64);
});

test('5. N = 2^17 sans lever maxmem (défaut Node : 32 Mio) → ERR_CRYPTO_INVALID_SCRYPT_PARAMS', async () => {
  const sel = randomBytes(16);
  await assert.rejects(scryptP(MDP, sel, 64, { N: 2 ** 17 }), { code: 'ERR_CRYPTO_INVALID_SCRYPT_PARAMS' });
  assert.throws(() => scryptSync(MDP, sel, 64, { N: 2 ** 17 }), { code: 'ERR_CRYPTO_INVALID_SCRYPT_PARAMS' });
  // avec maxmem levé (256 Mio > 128 Mio nécessaires), ça passe
  const cle = await scryptP(MDP, sel, 64, { N: 2 ** 17, maxmem: 2 ** 28 });
  assert.equal(cle.length, 64);
  // et sans option du tout, Node prend N = 16384 : c'est le même résultat qu'avec N = 2^14 explicite
  assert.deepEqual(scryptSync(MDP, sel, 64), scryptSync(MDP, sel, 64, { N: 2 ** 14, r: 8, p: 1 }));
});

test('6. aRehacher : empreinte au défaut de Node (N = 2^14) → à refaire ; au réglage actuel → non', async () => {
  const ancien = await hacher(MDP, { N: 2 ** 14 });
  assert.equal(lire(ancien).N, 16384);
  assert.equal(aRehacher(ancien), true);
  assert.equal(await verifier(MDP, ancien), true); // l'ancien reste vérifiable : on re-hache au login réussi
  const actuel = await hacher(MDP);
  assert.equal(aRehacher(actuel), false);
  assert.equal(REGLAGE.N, 2 ** 17);
});

test('7. asynchrone : un minuteur continue de tourner pendant scrypt ; scryptSync bloque tout', async () => {
  let ticks = 0;
  const minuteur = setInterval(() => ticks++, 10);
  await scryptP(MDP, randomBytes(16), 64, { N: 2 ** 17, maxmem: 2 ** 28 });
  clearInterval(minuteur);
  assert.ok(ticks >= 5, `${ticks} ticks pendant le calcul asynchrone`);

  // version synchrone : un minuteur de 10 ms ne peut pas partir avant la fin du calcul
  const debut = performance.now();
  const retard = new Promise((ok) => setTimeout(() => ok(performance.now() - debut), 10));
  const t0 = performance.now();
  scryptSync(MDP, randomBytes(16), 64, { N: 2 ** 17, maxmem: 2 ** 28 });
  const dureeSync = performance.now() - t0;
  assert.ok((await retard) >= dureeSync, 'le minuteur a attendu la fin de scryptSync');
});

test('8. coût : un essai scrypt (N = 2^17) ≥ 1 000 × un essai SHA-256', async () => {
  const n = 100_000;
  let t = performance.now();
  for (let i = 0; i < n; i++) sha256('essai' + i);
  const parEssaiSha = (performance.now() - t) / n;

  t = performance.now();
  await scryptP('essai', randomBytes(16), 64, { N: 2 ** 17, maxmem: 2 ** 28 });
  const parEssaiScrypt = performance.now() - t;

  const rapport = parEssaiScrypt / parEssaiSha;
  assert.ok(rapport >= 1000, `rapport mesuré : ${Math.round(rapport)}×`);
});

// L'extrait affiché dans la vidéo, lu depuis le fichier et exécuté tel quel. On ajoute seulement, à la fin,
// une ligne qui renvoie ses variables ; les imports (randomBytes, scryptP, timingSafeEqual) sont fournis.
const AsyncFunction = (async () => {}).constructor;
const extrait = readFileSync(new URL('./extrait-video.txt', import.meta.url), 'utf8').replace(/\n$/, '');
const executer = (code, mdp, saisie) =>
  new AsyncFunction('randomBytes', 'scryptP', 'timingSafeEqual', 'mdp', 'saisie',
    code + '\nreturn { sel, h, opts, ok };')(randomBytes, scryptP, timingSafeEqual, mdp, saisie);

test('9. extrait-video.txt exécuté tel quel : ≤ 10 lignes, ≤ 32 caractères, même résultat que le module', async () => {
  const lignes = extrait.split('\n');
  assert.ok(lignes.length <= 10, `${lignes.length} lignes`);
  for (const l of lignes) assert.ok([...l].length <= 32, `ligne trop longue (${[...l].length}) : ${l}`);

  // bonne saisie → ok ; ce qu'on garde en base (sel, h, N) suffit au module pour vérifier
  const { sel, h, opts, ok } = await executer(extrait, MDP, MDP);
  assert.equal(ok, true);
  assert.equal(sel.length, 16);
  assert.equal(h.length, 64);
  assert.equal(opts.N, REGLAGE.N);
  const stocke = ['scrypt', opts.N, 8, 1, sel.toString('hex'), h.toString('hex')].join('$');
  assert.equal(await verifier(MDP, stocke), true);
  assert.equal(aRehacher(stocke), false);

  // mutation 1 : un caractère de différence dans la saisie → ok = false
  assert.equal((await executer(extrait, MDP, 'soleil124')).ok, false);

  // mutation 2 : sans la ligne maxmem, l'extrait plante (défauts de Node trop bas pour N = 2^17)
  const sansMaxmem = extrait.replace(',\n  maxmem: 2 ** 28 }', ' }');
  assert.notEqual(sansMaxmem, extrait);
  await assert.rejects(executer(sansMaxmem, MDP, MDP), { code: 'ERR_CRYPTO_INVALID_SCRYPT_PARAMS' });
});
