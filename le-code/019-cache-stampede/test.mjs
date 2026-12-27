// Tests du Code #019 (node --test, aucune dépendance). Chiffres = EXEMPLE.
//   1. un cache qui marche : 1er appel → 1 requête en base ; avant l'expiration → plus aucune
//   2. SYMPTÔME : entrée expirée, 1 000 appels simultanés → cache naïf = 1 000 requêtes en base
//   3. une promesse en vol par clé → 1 requête en base, 1 000 réponses identiques
//   4. erreur du recalcul : rejetée aux 1 000 appelants, rien en cache, l'appel suivant réessaie
//   5. deux clés distinctes → 2 recalculs (un par clé), jamais mélangés
//   6. flux 10 lectures/s, recalcul 3 s : naïf = 30 requêtes à l'expiration ; allonger le TTL ne change pas la taille
//   7. expiration anticipée (XFetch, hasard injecté) : recalcule avant l'échéance selon Δ·β·ln(u), jamais si β = 0
//   8. expiration anticipée sur un flux : 1 requête, faite AVANT l'échéance ; moins de lectures en attente
//   9. limite : 10 serveurs à promesses locales → jusqu'à 10 requêtes en base pour la même clé
//  10. extrait-video.txt = code testé (dans cache.js mot pour mot, exécuté tel quel)
// Lancer : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { creerCacheNaif, creerCachePartage, unSeul, probaAnticipee } from './cache.js';
import { creerBase, simulerFlux, hasardGraine } from './simulation.js';

const TTL = 60; // EXEMPLE : la page d'accueil reste 60 s en cache
const N = 1000; // EXEMPLE : 1 000 requêtes au même instant

/** Horloge manipulable à la main (secondes). */
function horlogeManuelle(t = 0) {
  const h = () => h.t;
  h.t = t;
  return h;
}

/** Remplit le cache à t = 0, puis place l'horloge juste après l'expiration (t = 61 s). */
async function cacheExpire(creer) {
  const h = horlogeManuelle(0);
  const cache = creer(h);
  const base = creerBase();
  await cache.lire('accueil', () => base.requete());
  h.t = TTL + 1;
  return { cache, base, h };
}

const enMeme = (n, f) => Promise.all(Array.from({ length: n }, f));

test('1. un cache qui marche : 1 requête au premier appel, 0 ensuite tant que l\'entrée vit', async () => {
  for (const creer of [creerCacheNaif, creerCachePartage]) {
    const h = horlogeManuelle(0);
    const cache = creer({ ttl: TTL, horloge: h });
    const base = creerBase();
    assert.equal(await cache.lire('accueil', () => base.requete()), "page d'accueil n° 1");
    h.t = 59.9;
    await enMeme(N, () => cache.lire('accueil', () => base.requete()));
    assert.equal(base.appels, 1);
  }
});

test('2. symptôme : entrée expirée, 1 000 appels simultanés → le cache naïf envoie 1 000 requêtes', async () => {
  const { cache, base } = await cacheExpire((h) => creerCacheNaif({ ttl: TTL, horloge: h }));
  const avant = base.appels;
  const reponses = await enMeme(N, () => cache.lire('accueil', () => base.requete()));
  assert.equal(base.appels - avant, 1000);
  assert.equal(new Set(reponses).size, 1000, '1 000 calculs, 1 000 versions de la même page');
});

test('3. une promesse en vol par clé : 1 000 appels simultanés → 1 requête, 1 000 réponses identiques', async () => {
  const { cache, base } = await cacheExpire((h) => creerCachePartage({ ttl: TTL, horloge: h }));
  const avant = base.appels;
  const reponses = await enMeme(N, () => cache.lire('accueil', () => base.requete()));
  assert.equal(base.appels - avant, 1);
  assert.equal(new Set(reponses).size, 1);
  assert.equal(cache.enVol.size, 0, 'promesse retirée une fois réglée');
  // la valeur est en cache : un nouvel appel ne touche plus la base
  await cache.lire('accueil', () => base.requete());
  assert.equal(base.appels - avant, 1);
});

test('4. erreur du recalcul : propagée aux 1 000 appelants, pas mise en cache, l\'appel suivant réessaie', async () => {
  const h = horlogeManuelle(0);
  const cache = creerCachePartage({ ttl: TTL, horloge: h });
  const enPanne = creerBase({ echouer: true });
  const resultats = await Promise.allSettled(
    Array.from({ length: N }, () => cache.lire('accueil', () => enPanne.requete())),
  );
  assert.equal(enPanne.appels, 1, 'une seule requête, même en échec');
  assert.ok(resultats.every((r) => r.status === 'rejected'));
  assert.equal(new Set(resultats.map((r) => r.reason)).size, 1, 'la même erreur pour tous');
  assert.equal(resultats[0].reason.message, 'base indisponible');
  assert.equal(cache.entrees.has('accueil'), false, 'l\'erreur n\'est pas mise en cache');
  assert.equal(cache.enVol.size, 0, 'la promesse rejetée ne reste pas en vol');
  // la base revient : l'appel suivant relance un calcul et réussit
  const reparee = creerBase();
  assert.equal(await cache.lire('accueil', () => reparee.requete()), "page d'accueil n° 1");
  assert.equal(reparee.appels, 1);
});

test('5. deux clés distinctes : 2 recalculs, un par clé, sans mélange', async () => {
  const cache = creerCachePartage({ ttl: TTL, horloge: horlogeManuelle(0) });
  const base = { accueil: 0, produits: 0 };
  const calcul = (cle) => async () => {
    base[cle] += 1;
    await new Promise((ok) => setTimeout(ok, 5));
    return `contenu de ${cle}`;
  };
  const reponses = await enMeme(N, (_, i) => {
    const cle = i % 2 ? 'produits' : 'accueil';
    return cache.lire(cle, calcul(cle)).then((v) => [cle, v]);
  });
  assert.deepEqual(base, { accueil: 1, produits: 1 });
  assert.ok(reponses.every(([cle, v]) => v === `contenu de ${cle}`));
});

test('6. flux de 10 lectures/s, recalcul de 3 s : 30 requêtes à l\'expiration, avec un TTL de 60 s comme de 1 h', async () => {
  // exemple chiffré de Vattani et al. (VLDB 2015) : 10 accès/s × 3 s de recalcul = 30 recalculs
  for (const ttl of [60, 3600]) {
    const flux = { parSeconde: 10, calculS: 3, depuis: ttl - 10, jusqua: ttl + 10 };
    const naif = await simulerFlux({ ...flux, creer: (h) => creerCacheNaif({ ttl, horloge: h }) });
    assert.equal(naif.requetes, 30, `TTL ${ttl} s`);
    assert.equal(naif.departs[0], ttl, 'la ruée commence pile à l\'expiration');
    assert.equal(naif.departs.at(-1), ttl + 2.9, '…et dure tant que le premier calcul n\'est pas fini');
    const partage = await simulerFlux({ ...flux, creer: (h) => creerCachePartage({ ttl, horloge: h }) });
    assert.deepEqual(partage.departs, [ttl], 'une seule requête, au même instant');
    assert.equal(partage.attentes, 30, 'mais 30 lectures attendent le calcul');
  }
});

test('7. expiration anticipée (hasard injecté) : t − Δ·β·ln(u) ≥ expire', async () => {
  const h = horlogeManuelle(0);
  let u = 1;
  const cache = creerCachePartage({ ttl: TTL, horloge: h, beta: 1, hasard: () => u });
  let appels = 0;
  const lent = async () => {
    appels += 1;
    h.t += 2; // le calcul dure 2 s → Δ = 2
    return `v${appels}`;
  };
  await cache.lire('accueil', lent); // de 0 à 2 s → expire à 62 s
  assert.deepEqual(cache.entrees.get('accueil'), { valeur: 'v1', delta: 2, expire: 62 });

  h.t = 10; // 52 s avant l'échéance : il faudrait u ≤ e^-26
  u = 0.001; // 10 + 2 × 6,9 = 23,8 < 62
  assert.equal(await cache.lire('accueil', lent), 'v1');
  h.t = 61; // 1 s avant : recalcul si u ≤ e^-0,5 ≈ 0,607
  u = 0.7; // 61 + 0,71 < 62 → on sert le cache
  assert.equal(await cache.lire('accueil', lent), 'v1');
  u = 0.5; // 61 + 1,39 ≥ 62 → recalcul AVANT l'échéance
  assert.equal(await cache.lire('accueil', lent), 'v2');
  assert.equal(appels, 2);
  assert.equal(cache.entrees.get('accueil').expire, 123, 'nouvelle échéance : 63 + 60');

  // à 62 s, l'instant où l'ancienne entrée expirait, 1 000 lectures → 0 requête
  h.t = 62;
  u = 1;
  await enMeme(N, () => cache.lire('accueil', lent));
  assert.equal(appels, 2);

  // β = 0 : jamais d'anticipation, même avec un tirage extrême
  const sans = creerCachePartage({ ttl: TTL, horloge: h, beta: 0, hasard: () => 1e-300 });
  h.t = 0;
  await sans.lire('k', lent);
  h.t = 61.9;
  await sans.lire('k', lent);
  assert.equal(appels, 3);

  // probabilité théorique : e^(−avance / (Δ·β))
  assert.equal(probaAnticipee({ avance: 1, delta: 2 }).toFixed(3), '0.607');
  assert.equal(probaAnticipee({ avance: 0, delta: 2 }), 1);
});

test('8. expiration anticipée sur un flux : 1 requête, avant l\'échéance, et moins de lectures bloquées', async () => {
  const flux = { parSeconde: 10, calculS: 3, depuis: 30, jusqua: 70 };
  for (const graine of [1, 2, 3, 42]) {
    const r = await simulerFlux({
      ...flux,
      creer: (h) => creerCachePartage({ ttl: TTL, horloge: h, beta: 1, hasard: hasardGraine(graine) }),
    });
    assert.equal(r.requetes, 1, `graine ${graine}`);
    assert.ok(r.departs[0] < TTL, `graine ${graine} : recalcul à ${r.departs[0]} s, avant 60 s`);
    assert.ok(r.attentes < 30, `graine ${graine} : ${r.attentes} lectures en attente`);
  }
  // même graine → même résultat (test reproductible)
  const a = await simulerFlux({ ...flux, creer: (h) => creerCachePartage({ ttl: TTL, horloge: h, beta: 1, hasard: hasardGraine(7) }) });
  const b = await simulerFlux({ ...flux, creer: (h) => creerCachePartage({ ttl: TTL, horloge: h, beta: 1, hasard: hasardGraine(7) }) });
  assert.deepEqual(a, b);
});

test('9. limite : 10 serveurs, chacun sa mémoire → jusqu\'à 10 requêtes pour la même clé', async () => {
  const h = horlogeManuelle(TTL + 1);
  const base = creerBase();
  const serveurs = Array.from({ length: 10 }, () => creerCachePartage({ ttl: TTL, horloge: h }));
  // 1 000 requêtes réparties tour à tour sur les 10 serveurs (répartiteur de charge)
  await enMeme(N, (_, i) => serveurs[i % 10].lire('accueil', () => base.requete()));
  assert.equal(base.appels, 10);
});

test('10. extrait-video.txt = code testé : ≤ 10 lignes, ≤ 32 caractères, dans cache.js, exécuté tel quel', async () => {
  const extrait = readFileSync(new URL('./extrait-video.txt', import.meta.url), 'utf8').replace(/\n$/, '');
  const lignes = extrait.split('\n');
  assert.ok(lignes.length <= 10, `${lignes.length} lignes`);
  for (const l of lignes) assert.ok([...l].length <= 32, `ligne trop longue (${[...l].length}) : ${l}`);
  const source = readFileSync(new URL('./cache.js', import.meta.url), 'utf8');
  assert.ok(source.includes(extrait + '\n'), 'extrait absent de cache.js');
  assert.equal(unSeul.toString(), extrait, 'la fonction exportée est bien l\'extrait');
  // exécuté dans un contexte vierge : 1 000 appels simultanés → 1 calcul, même promesse pour tous
  const f = vm.runInNewContext(extrait + '\nunSeul;');
  const enVol = new Map();
  let calculs = 0;
  const calcul = () => new Promise((ok) => setTimeout(() => ok(++calculs), 5));
  const promesses = Array.from({ length: N }, () => f(enVol, 'accueil', calcul));
  assert.equal(new Set(promesses).size, 1, 'une seule promesse en vol');
  assert.deepEqual(new Set(await Promise.all(promesses)), new Set([1]));
  assert.equal(enVol.size, 0);
});
