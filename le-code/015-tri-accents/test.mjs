// Tests du Code #015 — vérifie ce que dit la vidéo (Node 20+, aucune dépendance) :
//   1-2. le tri naïf de la liste d'exemple, et pourquoi (les numéros des caractères) ;
//   3.   le Collator fr remet la liste dans l'ordre (et la locale fr est bien disponible) ;
//   4-5. même cause, autre symptôme : [10, 9, 1] et « Facture 10 / Facture 9 » ;
//   6.   localeCompare(b, "fr", …) donne le même ordre que le Collator ;
//   7.   la limite : en suédois, « ä » se range après « z » ;
//   8.   sort() trie sur place, toSorted() renvoie une copie ;
//   9-10. détails de la spec : undefined à la fin ; « É » décomposé (NFD) ne vaut plus 201 ;
//   11.  l'extrait de la vidéo est exécuté tel quel (lu depuis extrait-video.txt).
// Lancer : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { trierNaif, trierFr, collatorFr } from './tri.js';

const invites = ['Zoé', 'Émilie', 'alice', 'Bruno'];
const texte = (liste) => liste.join(', ');

test('1. naïf : sort() → « Bruno, Zoé, alice, Émilie »', () => {
  assert.equal(texte(trierNaif(invites)), 'Bruno, Zoé, alice, Émilie');
});

test('2. pourquoi : B = 66 < Z = 90 < a = 97 < z = 122 < É = 201 (unités de code UTF-16)', () => {
  const codes = ['B', 'Z', 'a', 'z', 'É'].map((c) => c.charCodeAt(0));
  assert.deepEqual(codes, [66, 90, 97, 122, 201]);
  // la première lettre suffit à départager les 4 prénoms : l'ordre naïf est l'ordre de ces numéros
  const premieres = trierNaif(invites).map((p) => p.charCodeAt(0));
  assert.deepEqual(premieres, [66, 90, 97, 201]);
});

test('3. Collator("fr", { numeric: true }) → « alice, Bruno, Émilie, Zoé »', () => {
  assert.equal(collatorFr.resolvedOptions().locale, 'fr'); // ICU complet : fr disponible
  assert.equal(collatorFr.resolvedOptions().numeric, true);
  assert.equal(texte(trierFr(invites)), 'alice, Bruno, Émilie, Zoé');
});

test('4. même cause : [10, 9, 1].sort() → [1, 10, 9] (les nombres deviennent des chaînes)', () => {
  assert.deepEqual([10, 9, 1].sort(), [1, 10, 9]);
  assert.deepEqual([10, 9, 1].sort((a, b) => a - b), [1, 9, 10]); // pour des nombres : comparer des nombres
});

test('5. « Facture 10 » avant « Facture 9 » en naïf ; numeric: true remet 9 avant 10', () => {
  const factures = ['Facture 10', 'Facture 9'];
  assert.equal(texte(trierNaif(factures)), 'Facture 10, Facture 9');
  assert.equal(texte(trierFr(factures)), 'Facture 9, Facture 10');
  assert.equal(texte(trierFr([...invites, ...factures])),
    'alice, Bruno, Émilie, Facture 9, Facture 10, Zoé');
});

test('6. a.localeCompare(b, "fr", { numeric: true }) : même ordre que le Collator', () => {
  const liste = [...invites, 'Facture 10', 'Facture 9', 'émile', 'Emile'];
  const viaLocaleCompare = liste.toSorted((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
  assert.deepEqual(viaLocaleCompare, trierFr(liste));
  for (const a of liste) for (const b of liste) {
    assert.equal(Math.sign(a.localeCompare(b, 'fr', { numeric: true })), Math.sign(collatorFr.compare(a, b)));
  }
});

test('7. limite : la langue décide — en suédois « ä » se range après « z », en français avec « a »', () => {
  const sv = new Intl.Collator('sv');
  const fr = new Intl.Collator('fr');
  assert.equal(sv.resolvedOptions().locale, 'sv');
  assert.equal(texte(['a', 'z', 'ä'].sort(sv.compare)), 'a, z, ä');
  assert.equal(texte(['a', 'z', 'ä'].sort(fr.compare)), 'a, ä, z');
  assert.equal(texte(['Zoé', 'Ärla', 'alice'].sort(sv.compare)), 'alice, Zoé, Ärla');
  assert.equal(texte(['Zoé', 'Ärla', 'alice'].sort(fr.compare)), 'alice, Ärla, Zoé');
});

test('8. sort() trie sur place (même tableau) ; toSorted() renvoie une copie', () => {
  const liste = [...invites];
  const resultat = liste.sort();
  assert.equal(resultat, liste); // même référence
  assert.equal(texte(liste), 'Bruno, Zoé, alice, Émilie'); // l'original a changé
  const original = [...invites];
  const copie = original.toSorted(collatorFr.compare);
  assert.notEqual(copie, original);
  assert.equal(texte(original), 'Zoé, Émilie, alice, Bruno'); // intact
  assert.equal(texte(copie), 'alice, Bruno, Émilie, Zoé');
});

test('9. spec : sans comparateur, undefined va à la fin, le reste est comparé en chaînes', () => {
  assert.deepEqual([undefined, 'b', 10, 'a', 9].sort(), [10, 9, 'a', 'b', undefined]);
});

test('10. « É » décomposé (NFD : E + accent) vaut 69 en naïf ; le Collator range les deux formes pareil', () => {
  const nfd = 'Émilie'.normalize('NFD');
  assert.equal(nfd.charCodeAt(0), 69); // « E »
  assert.equal(texte(trierNaif(['Zoé', nfd, 'alice', 'Bruno']).map((p) => p.normalize('NFC'))),
    'Bruno, Émilie, Zoé, alice');
  assert.equal(collatorFr.compare('Émilie', nfd), 0);
  assert.equal(texte(trierFr(['Zoé', nfd, 'alice', 'Bruno']).map((p) => p.normalize('NFC'))),
    'alice, Bruno, Émilie, Zoé');
});

test('11. extrait-video.txt exécuté tel quel : ≤ 10 lignes, ≤ 32 caractères, commentaires = résultats réels', () => {
  const extrait = readFileSync(new URL('./extrait-video.txt', import.meta.url), 'utf8').replace(/\n$/, '');
  const lignes = extrait.split('\n');
  assert.ok(lignes.length <= 10, `${lignes.length} lignes`);
  for (const l of lignes) assert.ok([...l].length <= 32, `ligne trop longue (${[...l].length}) : ${l}`);
  // Chaque commentaire « // … » doit être exactement le contenu de `invites` à cet endroit :
  // on exécute le code jusqu'à ce commentaire (dans un contexte vierge) et on compare.
  let verifies = 0;
  lignes.forEach((l, i) => {
    if (!l.startsWith('// ')) return;
    const code = lignes.slice(0, i).join('\n') + '\ninvites.join(", ");';
    assert.equal(vm.runInNewContext(code), l.slice(3));
    verifies++;
  });
  assert.equal(verifies, 2);
});
