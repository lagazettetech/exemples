// Tests du Code #018 (node --test, aucune dépendance). Chiffres = EXEMPLE : « 100 requêtes par minute ».
//   1. seau plein au départ : `capacite` requêtes d'affilée passent, la suivante attend
//   2. recharge : 1 jeton toutes les 0,6 s (100/min), jamais plus que la capacité après une pause
//   3. SYMPTÔME : fenêtre fixe à 100/min, 200 requêtes entre 59,5 s et 60,495 s → les 200 passent (2 × la limite en 1 s)
//   4. même rafale contre le seau (capacité 20, 100/min) → 21 passent ; fenêtre raccourcie à 2/s : 10 appels d'un coup → 2 passent
//   5. borne du seau : sur toute durée d, jamais plus que capacité + recharge × d (trafic martelé 3 min)
//   6. Retry-After : entier ≥ 1 ; le client qui attend Retry-After passe, celui qui arrondit à 0 est refusé
//   7. fenêtre fixe : tous les refusés reçoivent le même rendez-vous (la minute pile)
//   8. serveur node:http : 200 puis 429 + en-tête Retry-After, un seau par client
//   9. limite : 3 serveurs à seaux locaux laissent passer 3 × la capacité ; un seau partagé, 1 ×
//  10. extrait-video.txt = code testé (dans seau.js mot pour mot, exécuté tel quel)
// Lancer : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  creerSeau, attente, creerFenetre, attenteFenetre, rejouer, acceptes, maxSurDuree, rafale,
} from './seau.js';
import { creerServeur } from './serveur.js';

const LIMITE = { capacite: 20, parMinute: 100 }; // EXEMPLE
// 200 requêtes, une toutes les 5 ms, de 59,500 s à 60,495 s : à cheval sur la minute pile.
const RAFALE = rafale(59.5, 200, 0.005);

test('1. seau plein au départ : 20 requêtes passent d\'affilée, la 21e attend', () => {
  const s = creerSeau(LIMITE);
  const r = rejouer(s, attente, Array(21).fill(0));
  assert.equal(acceptes(r).length, 20);
  assert.equal(r[20].attente, 1); // il manque 1 jeton, recharge 0,6 s → Retry-After: 1
});

test('2. recharge : un jeton toutes les 0,6 s, plafonné à la capacité', () => {
  const s = creerSeau(LIMITE);
  rejouer(s, attente, Array(20).fill(0)); // seau vide
  assert.ok(attente(s, 0.59) > 0, 'à 0,59 s, pas encore de jeton');
  assert.equal(attente(s, 0.61), 0, 'à 0,61 s, un jeton est revenu');
  // 10 minutes sans requête : le seau ne dépasse pas 20 jetons
  const r = rejouer(s, attente, Array(25).fill(600));
  assert.equal(acceptes(r).length, 20);
});

test('3. symptôme : fenêtre fixe à 100/min, les 200 requêtes passent en une seconde', () => {
  const r = rejouer(creerFenetre({ limite: 100 }), attenteFenetre, RAFALE);
  const ok = acceptes(r);
  assert.equal(ok.length, 200);
  assert.equal(ok.filter((t) => t < 60).length, 100); // 100 dans la minute qui finit
  assert.equal(ok.filter((t) => t >= 60).length, 100); // 100 dans celle qui commence
  assert.equal(maxSurDuree(ok, 1), 200, '200 acceptées dans une même seconde = 2 × la limite');
  // cas extrême : 100 à 59,999 s et 100 à 60,000 s → 200 en une milliseconde
  const extreme = [...Array(100).fill(59.999), ...Array(100).fill(60)];
  assert.equal(acceptes(rejouer(creerFenetre({ limite: 100 }), attenteFenetre, extreme)).length, 200);
});

test('4. même rafale contre le seau (capacité 20, 100/min) : 21 passent', () => {
  const r = rejouer(creerSeau(LIMITE), attente, RAFALE);
  assert.equal(acceptes(r).length, 21); // 20 jetons + 1 revenu en ≈ 1 s (1,65 jeton)
  assert.ok(r.every((x) => x.attente === 0 || x.attente === 1));
  // un seau de capacité 100 (la limite entière en rafale) : 101
  assert.equal(acceptes(rejouer(creerSeau({ capacite: 100, parMinute: 100 }), attente, RAFALE)).length, 101);
  // le réflexe « fenêtre plus courte » (2 par seconde) : une page qui lance 10 appels d'un coup → 8 refusés ;
  // le seau de 20 jetons les accepte tous (un seul nombre ne règle pas à la fois la rafale et la moyenne)
  const page = Array(10).fill(30);
  assert.equal(acceptes(rejouer(creerFenetre({ limite: 2, dureeS: 1 }), attenteFenetre, page)).length, 2);
  assert.equal(acceptes(rejouer(creerSeau(LIMITE), attente, page)).length, 10);
});

test('5. borne du seau : sur toute durée d, au plus capacité + recharge × d', () => {
  const martele = rafale(0, 1800, 0.1); // 10 requêtes/s pendant 3 min
  const ok = acceptes(rejouer(creerSeau(LIMITE), attente, martele));
  for (const d of [1, 10, 60, 120]) {
    const borne = LIMITE.capacite + (LIMITE.parMinute / 60) * d;
    assert.ok(maxSurDuree(ok, d) <= borne, `d = ${d} s : ${maxSurDuree(ok, d)} > ${borne}`);
  }
  assert.equal(maxSurDuree(ok, 60), 119); // ≤ 120 : 20 de rafale + 100 rechargés en une minute
  // la fenêtre fixe, sous ce trafic régulier, reste à 100 par minute glissante : le pic ne vient que des rafales
  const okF = acceptes(rejouer(creerFenetre({ limite: 100 }), attenteFenetre, martele));
  assert.equal(maxSurDuree(okF, 60), 100);
});

test('6. Retry-After : un entier ≥ 1 ; attendre ce délai suffit, l\'arrondir à 0 ne suffit pas', () => {
  for (const parMinute of [1, 7, 100, 6000]) {
    const s = creerSeau({ capacite: 3, parMinute });
    rejouer(s, attente, [0, 0, 0]);
    const ra = attente(s, 0);
    assert.ok(Number.isInteger(ra) && ra >= 1, `${parMinute}/min : ${ra}`);
    // le client honnête revient après Retry-After : il passe
    assert.equal(attente(s, ra), 0, `${parMinute}/min : refusé après ${ra} s`);
  }
  // 100/min : il manque 0,6 s. Math.floor donnerait « Retry-After: 0 » → le client revient tout de suite, refusé.
  const s = creerSeau(LIMITE);
  rejouer(s, attente, Array(20).fill(5));
  const manque = (1 - s.jetons) / s.r;
  assert.equal(Math.floor(manque), 0);
  assert.ok(attente(s, 5 + Math.floor(manque)) > 0, 'revenu à 0 s : encore refusé');
  assert.equal(attente(s, 5 + Math.ceil(manque)), 0, 'revenu à 1 s : accepté');
});

test('7. fenêtre fixe : tous les refusés ont rendez-vous à la même seconde, la minute pile', () => {
  const r = rejouer(creerFenetre({ limite: 100 }), attenteFenetre, rafale(0, 600, 0.1)); // 10/s pendant 60 s
  const refuses = r.filter((x) => x.attente > 0);
  assert.equal(refuses.length, 500);
  assert.equal(refuses[0].attente, 50); // refusé à 10 s : « reviens dans 50 s »
  const rdv = new Set(refuses.map((x) => Math.floor(x.t + x.attente)));
  assert.deepEqual([...rdv], [60]);
  // le seau, lui, renvoie chaque refusé à moins d'une recharge (≤ 1 s ici)
  const rs = rejouer(creerSeau(LIMITE), attente, rafale(0, 600, 0.1));
  assert.ok(rs.every((x) => x.attente <= 1));
});

test('8. serveur node:http : 200 puis 429 + Retry-After, un seau par client', async () => {
  let qui = 'A';
  const serveur = creerServeur({ capacite: 3, parMinute: 60, cle: () => qui, horloge: () => 10 });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${serveur.address().port}/`;
  try {
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push(await fetch(url));
    assert.deepEqual(codes.map((r) => r.status), [200, 200, 200, 429]);
    assert.equal(codes[3].headers.get('retry-after'), '1');
    await Promise.all(codes.map((r) => r.text()));
    qui = 'B'; // un autre client a son propre seau
    const b = await fetch(url);
    assert.equal(b.status, 200);
    await b.text();
  } finally {
    await new Promise((ok) => serveur.close(ok));
  }
});

test('9. limite : 3 serveurs à seaux locaux → 3 × la capacité ; un seau partagé → 1 ×', () => {
  const instants = Array(90).fill(0); // 90 requêtes au même instant, réparties tour à tour
  const locaux = [creerSeau(LIMITE), creerSeau(LIMITE), creerSeau(LIMITE)];
  const passeLocal = instants.filter((t, i) => attente(locaux[i % 3], t) === 0).length;
  assert.equal(passeLocal, 60);
  const partage = creerSeau(LIMITE);
  assert.equal(instants.filter((t) => attente(partage, t) === 0).length, 20);
});

test('10. extrait-video.txt = code testé : ≤ 10 lignes, ≤ 32 caractères, dans seau.js, exécuté tel quel', () => {
  const extrait = readFileSync(new URL('./extrait-video.txt', import.meta.url), 'utf8').replace(/\n$/, '');
  const lignes = extrait.split('\n');
  assert.ok(lignes.length <= 10, `${lignes.length} lignes`);
  for (const l of lignes) assert.ok([...l].length <= 32, `ligne trop longue (${[...l].length}) : ${l}`);
  const source = readFileSync(new URL('./seau.js', import.meta.url), 'utf8');
  assert.ok(source.includes(extrait + '\n'), 'extrait absent de seau.js');
  // exécuté dans un contexte vierge : mêmes réponses que la fonction importée
  const f = vm.runInNewContext(extrait + '\nattente;');
  const a = creerSeau(LIMITE);
  const b = creerSeau(LIMITE);
  for (const t of RAFALE) assert.equal(f(a, t), attente(b, t));
});
