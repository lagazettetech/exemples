// Tests du Code #017 — vérifie ce que dit la vidéo (Node 22+, aucune dépendance).
// Mini-modèle bigramme compté sur corpus.txt (EXEMPLE) : notes = ln(compte), ln(0,001) pour une
// paire jamais vue.
//   1. softmax donne des probabilités qui somment à 1 (et ne déborde pas sur de grandes notes) ;
//   2. à T = 1, les notes ln(compte) redonnent les fréquences du corpus ;
//   3. T très petit : le favori prend tout, le tirage devient glouton ;
//   4. T grand : distribution presque uniforme ;
//   5. glouton : la phrase boucle (« de la maison ») en moins de 30 mots, quel que soit le départ ;
//   6. à T = 1, 100 000 tirages à graine fixe : fréquences ≈ probabilités (à 0,01 près) ;
//   7. top-p 0,9 ne garde que le noyau et renormalise ;
//   8. top-p coupe la traîne : à T = 0,8 + top-p 0,9, aucune paire jamais vue ; à T = 2 sans top-p,
//      beaucoup ;
//   9. même graine = même texte ;
//  10. extrait-video.txt = code testé (dans modele.js mot pour mot, exécuté tel quel).
// Lancer : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  softmax, glouton, tirage, topP, generer, graine, boucle, candidats, mots,
  PAIRES, VOCABULAIRE, INCONNU,
} from './modele.js';

const somme = (t) => t.reduce((a, b) => a + b, 0);
const LA = candidats('la');

test('1. softmax : des probabilités qui somment à 1, sans débordement', () => {
  for (const mot of ['la', 'de', 'maison', 'au', 'nouveau']) {
    for (const T of [0.05, 0.2, 0.8, 1, 2, 10]) {
      const p = softmax(candidats(mot).notes, T);
      assert.ok(Math.abs(somme(p) - 1) < 1e-12, `${mot}, T = ${T} : ${somme(p)}`);
      assert.ok(p.every((x) => x >= 0 && x <= 1));
    }
  }
  // grandes notes : sans soustraire le max, Math.exp(1000) vaudrait Infinity
  const p = softmax([1000, 999, 998], 1);
  assert.ok(p.every(Number.isFinite));
  assert.ok(Math.abs(p[0] - 1 / (1 + Math.exp(-1) + Math.exp(-2))) < 1e-12);
});

test('2. à T = 1, les notes ln(compte) redonnent les fréquences du corpus', () => {
  const p = softmax(LA.notes, 1);
  const poids = LA.comptes.map((n) => n || INCONNU);
  LA.mots.forEach((m, i) => assert.ok(Math.abs(p[i] - poids[i] / somme(poids)) < 1e-12, m));
  assert.equal(LA.mots[0], 'maison');
  assert.equal(LA.comptes[0], 12); // « la maison » : 12 fois dans le corpus
  assert.equal(LA.mots.length, VOCABULAIRE.length); // tout le vocabulaire est noté
});

test('3. T très petit : le favori prend tout, et le tirage devient glouton', () => {
  const p = softmax(LA.notes, 0.01);
  assert.ok(p[0] > 0.999999, `p(maison) = ${p[0]}`);
  assert.ok(softmax(LA.notes, 0.2)[0] > 0.99);
  const rng = graine(3);
  for (const mot of ['la', 'de', 'maison', 'au', 'bord', 'le']) {
    const c = candidats(mot);
    const q = softmax(c.notes, 0.01);
    for (let k = 0; k < 1000; k++) assert.equal(tirage(q, rng), glouton(c.notes), mot);
  }
  // et la génération à T = 0,01 donne la phrase gloutonne
  assert.equal(generer('au', 20, { T: 0.01, rng: graine(5) }), generer('au', 20, { T: 0 }));
});

test('4. T grand : distribution presque uniforme', () => {
  const p = softmax(LA.notes, 1000);
  const u = 1 / p.length;
  for (const x of p) assert.ok(Math.abs(x - u) / u < 0.01, `${x} vs ${u}`);
  // et la température aplatit : la part du favori baisse quand T monte
  const favori = [0.2, 1, 2, 10].map((T) => softmax(LA.notes, T)[0]);
  for (let i = 1; i < favori.length; i++) assert.ok(favori[i] < favori[i - 1], JSON.stringify(favori));
});

test('5. glouton : la phrase boucle en moins de 30 mots, quel que soit le départ', () => {
  const g = generer('au', 29, { T: 0 });
  assert.ok(g.startsWith('au bord de la maison de la maison de la maison'), g);
  const b = boucle(g);
  assert.ok(b && b.fin < 30, JSON.stringify(b));
  assert.deepEqual(mots(g).slice(b.debut, b.fin), ['de', 'la', 'maison']);
  // la suite ne contient plus que la boucle
  assert.equal(new Set(mots(g).slice(b.debut)).size, 3);
  for (const debut of VOCABULAIRE) {
    const r = boucle(generer(debut, 29, { T: 0 }));
    assert.ok(r && r.fin < 30, debut);
  }
});

test('6. à T = 1, 100 000 tirages (graine fixe) : fréquences ≈ probabilités à 0,01 près', () => {
  const p = softmax(LA.notes, 1);
  const n = 100_000;
  const vus = new Array(p.length).fill(0);
  const rng = graine(2026);
  for (let k = 0; k < n; k++) vus[tirage(p, rng)]++;
  p.forEach((x, i) => assert.ok(Math.abs(vus[i] / n - x) < 0.01, `${LA.mots[i]} : ${vus[i] / n} vs ${x}`));
  assert.ok(Math.abs(vus[0] / n - 0.363) < 0.01); // « maison » ≈ 36 % du temps, pas 100 %
});

test('7. top-p 0,9 : ne garde que le noyau et renormalise', () => {
  assert.deepEqual(
    topP([0.05, 0.5, 0.15, 0.3], 0.9).map((x) => +x.toFixed(6)),
    [0, +(0.5 / 0.95).toFixed(6), +(0.15 / 0.95).toFixed(6), +(0.3 / 0.95).toFixed(6)],
  );
  const p = softmax(LA.notes, 1);
  const q = topP(p, 0.9);
  assert.ok(Math.abs(somme(q) - 1) < 1e-12);
  const gardes = q.map((x, i) => i).filter((i) => q[i] > 0);
  // le noyau : les plus probables, assez pour atteindre 0,9, et pas un de plus
  const masse = somme(gardes.map((i) => p[i]));
  const plusPetit = Math.min(...gardes.map((i) => p[i]));
  assert.ok(masse >= 0.9 && masse - plusPetit < 0.9, `masse ${masse}`);
  assert.ok(p.every((x, i) => q[i] > 0 || x <= plusPetit));
  // les rapports entre mots gardés ne changent pas
  for (const i of gardes) assert.ok(Math.abs(q[i] / q[0] - p[i] / p[0]) < 1e-12);
  assert.ok(gardes.length < p.length / 2, `${gardes.length} gardés sur ${p.length}`);
});

test('8. top-p coupe la traîne : T = 0,8 + top-p 0,9 jamais hors corpus ; T = 2 sans top-p, souvent', () => {
  const horsCorpus = (texte) => {
    const m = mots(texte);
    let n = 0;
    for (let i = 0; i + 1 < m.length; i++) if (!PAIRES.get(m[i])?.has(m[i + 1])) n++;
    return n / (m.length - 1);
  };
  for (let s = 1; s <= 50; s++) {
    assert.equal(horsCorpus(generer('au', 40, { T: 0.8, p: 0.9, rng: graine(s) })), 0, `graine ${s}`);
  }
  let total = 0;
  for (let s = 1; s <= 50; s++) total += horsCorpus(generer('au', 40, { T: 2, rng: graine(s) }));
  assert.ok(total / 50 > 0.3, `${total / 50}`); // plus d'un enchaînement sur trois jamais vu
});

test('9. même graine = même texte (et une autre graine, un autre texte)', () => {
  const a = generer('au', 30, { T: 0.8, p: 0.9, rng: graine(7) });
  const b = generer('au', 30, { T: 0.8, p: 0.9, rng: graine(7) });
  const c = generer('au', 30, { T: 0.8, p: 0.9, rng: graine(8) });
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(generer('au', 30, { T: 2, rng: graine(7) }), generer('au', 30, { T: 2, rng: graine(7) }));
});

test('10. extrait-video.txt = code testé : ≤ 10 lignes, ≤ 32 caractères, dans modele.js, exécuté tel quel', () => {
  const extrait = readFileSync(new URL('./extrait-video.txt', import.meta.url), 'utf8').replace(/\n$/, '');
  const lignes = extrait.split('\n');
  assert.ok(lignes.length <= 10, `${lignes.length} lignes`);
  for (const l of lignes) assert.ok([...l].length <= 32, `ligne trop longue (${[...l].length}) : ${l}`);
  const source = readFileSync(new URL('./modele.js', import.meta.url), 'utf8');
  assert.ok(source.includes(extrait + '\n'), 'extrait absent de modele.js');
  // exécuté dans un contexte vierge : mêmes probabilités que la fonction importée
  const s = vm.runInNewContext(extrait + '\nsoftmax;');
  for (const mot of ['la', 'de', 'maison']) {
    for (const T of [0.2, 1, 2]) assert.deepEqual(s(candidats(mot).notes, T), softmax(candidats(mot).notes, T));
  }
});
