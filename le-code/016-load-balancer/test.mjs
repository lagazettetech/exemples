// Tests du Code #016 — vérifie ce que dit la vidéo (Node 22+, aucune dépendance).
// Modèle simplifié (EXEMPLE) : 3 serveurs à une file, A et C à 100 ms, B ralenti à 300 ms,
// une requête toutes les 50 ms, 300 requêtes = 15 s de trafic. Capacité 10 + 3,3 + 10 = 23,3 req/s
// pour 20 req/s reçues : la ferme suffit, c'est la répartition qui coule.
//   1. ferme homogène : round-robin parfait (100/100/100, 100 ms) ;
//   2. le symptôme : B ralenti, round-robin garde 100/100/100 et B monte à ≥ 15 s ;
//   3. le correctif : moins de requêtes en cours → B ≤ 60 requêtes, pire réponse ≤ 300 ms ;
//   4. ajouter un 4e serveur en round-robin ne suffit pas (> 5 s) ;
//   5. le départage tour à tour : sur ferme homogène, les 3 serveurs servent (aucun à 0) ;
//   6. la limite : deux répartiteurs à compteurs locaux choisissent le même serveur au même
//      instant ; « deux au hasard » le fait beaucoup moins souvent ;
//   7. extrait-video.txt = code testé (dans choix.js mot pour mot, exécuté tel quel).
// Lancer : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { roundRobin, moinsDeConnexions, deuxAuHasard, graine } from './choix.js';
import { simuler } from './simulation.js';

const FERME = [100, 100, 100];
const B_LENT = [100, 300, 100];

test('1. ferme homogène : round-robin → 100 / 100 / 100, réponse max 100 ms', () => {
  const r = simuler({ services: FERME, choisir: roundRobin });
  assert.deepEqual(r.recues, [100, 100, 100]);
  assert.equal(r.max, 100);
  assert.equal(r.duree, 15_000);
});

test('2. symptôme : B à 300 ms, round-robin garde 100 / 100 / 100 et B monte à ≥ 15 s', () => {
  const r = simuler({ services: B_LENT, choisir: roundRobin });
  assert.deepEqual(r.recues, [100, 100, 100]); // le tableau de bord dit « équitable »
  assert.ok(r.pireParServeur.B >= 15_000, `B : ${r.pireParServeur.B} ms`);
  assert.equal(r.pireParServeur.B, 15_150);
  assert.equal(r.pireParServeur.A, 100); // A et C, eux, répondent en 100 ms
  assert.equal(r.pireParServeur.C, 100);
  assert.equal(r.mediane, 100); // la médiane ne voit rien
  // la file de B grossit sans fin : la pire attente double quand le trafic dure deux fois plus
  const long = simuler({ services: B_LENT, choisir: roundRobin, requetes: 600 });
  assert.ok(long.pireParServeur.B > 1.9 * r.pireParServeur.B);
});

test('3. correctif : moins de requêtes en cours → B reçoit ≤ 60 requêtes, réponse max ≤ 300 ms', () => {
  const r = simuler({ services: B_LENT, choisir: moinsDeConnexions });
  assert.deepEqual(r.recues, [101, 50, 149]); // des parts inégales
  assert.ok(r.recues[1] <= 60);
  assert.ok(r.max <= 300, `max ${r.max} ms`);
  assert.equal(r.max, 300);
});

test('4. ajouter un 4e serveur en round-robin ne suffit pas (B encore > 5 s)', () => {
  const r = simuler({ services: [100, 300, 100, 100], choisir: roundRobin });
  assert.deepEqual(r.recues, [75, 75, 75, 75]);
  assert.ok(r.pireParServeur.B > 5_000, `B : ${r.pireParServeur.B} ms`);
  assert.equal(r.pireParServeur.B, 7_700);
});

test('5. départage tour à tour : sur ferme homogène, moins de connexions utilise les 3 serveurs', () => {
  const r = simuler({ services: FERME, choisir: moinsDeConnexions });
  assert.ok(r.recues.every((x) => x > 0), JSON.stringify(r.recues));
  assert.deepEqual(r.recues, [100, 100, 100]);
  // sans départage (le premier à égalité gagne toujours), un serveur ne sert jamais :
  const sansDepartage = (srv) => srv.reduce((a, b) => (b.actifs < a.actifs ? b : a));
  assert.deepEqual(simuler({ services: FERME, choisir: sansDepartage }).recues, [150, 150, 0]);
});

test('6. limite : deux répartiteurs à compteurs locaux visent le même serveur ; deux au hasard beaucoup moins', () => {
  // 2 répartiteurs, chacun reçoit une requête toutes les 100 ms (20 req/s au total), 300 instants.
  const base = { services: FERME, intervalle: 100 };
  const local = simuler({ ...base, choisir: [moinsDeConnexions, moinsDeConnexions] });
  assert.equal(local.collisions, 300); // à chaque instant, tous deux ont choisi le même serveur
  const partage = simuler({ ...base, choisir: [moinsDeConnexions, moinsDeConnexions], compteursPartages: true });
  assert.equal(partage.collisions, 0); // avec des compteurs partagés, plus de collision
  const p2c = simuler({ ...base, choisir: [deuxAuHasard(graine(1)), deuxAuHasard(graine(2))] });
  assert.ok(p2c.collisions < local.collisions / 2, `P2C : ${p2c.collisions} collisions`);
  // et deux au hasard protège aussi B ralenti (un seul répartiteur, graine fixe) :
  const b = simuler({ services: B_LENT, choisir: deuxAuHasard(graine(1)) });
  assert.ok(b.recues[1] <= 60 && b.max < 1_000, JSON.stringify(b));
});

test('6 bis. deux au hasard : deux serveurs distincts, le moins chargé des deux', () => {
  const srv = [{ nom: 'A', actifs: 5 }, { nom: 'B', actifs: 1 }, { nom: 'C', actifs: 3 }];
  const tirages = [0.1, 0.9]; // i = 0 (A), j = floor(0.9 × 2) = 1 → 2 après décalage (C)
  const choisir = deuxAuHasard(() => tirages.shift());
  assert.equal(choisir(srv).nom, 'C');
  // le plus chargé ne gagne jamais un duel ; le moins chargé de tous peut ne pas être tiré (c'est voulu)
  const rng = graine(7);
  const p = deuxAuHasard(rng);
  for (let k = 0; k < 1000; k++) assert.notEqual(p(srv).nom, 'A'); // A ne gagne jamais un duel
});

test('7. extrait-video.txt = code testé : ≤ 10 lignes, ≤ 32 caractères, dans choix.js, exécuté tel quel', () => {
  const extrait = readFileSync(new URL('./extrait-video.txt', import.meta.url), 'utf8').replace(/\n$/, '');
  const lignes = extrait.split('\n');
  assert.ok(lignes.length <= 10, `${lignes.length} lignes`);
  for (const l of lignes) assert.ok([...l].length <= 32, `ligne trop longue (${[...l].length}) : ${l}`);
  const source = readFileSync(new URL('./choix.js', import.meta.url), 'utf8');
  assert.ok(source.includes(extrait + '\n'), 'extrait absent de choix.js');
  // exécuté dans un contexte vierge : mêmes choix que les fonctions importées, mêmes chiffres
  const { rr, least } = vm.runInNewContext(extrait + '\n({ rr, least });');
  const rng = graine(42);
  for (let k = 0; k < 2000; k++) {
    const srv = ['A', 'B', 'C', 'D'].slice(0, 2 + (k % 3)).map((nom, i) => ({ nom, i, actifs: Math.floor(rng() * 4) }));
    assert.equal(rr(srv, k), roundRobin(srv, k));
    assert.equal(least(srv, k), moinsDeConnexions(srv, k));
  }
  assert.deepEqual(simuler({ services: B_LENT, choisir: least }).recues, [101, 50, 149]);
  assert.deepEqual(simuler({ services: B_LENT, choisir: rr }).recues, [100, 100, 100]);
});
