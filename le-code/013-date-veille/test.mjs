// Tests du Code #013 — lancés TROIS fois par `npm test` : TZ=America/Toronto, TZ=America/Montreal, TZ=Europe/Paris.
// Vérifie ce que dit la vidéo (le 17/12/2026) :
//   1. le fuseau : Toronto/Montréal = UTC−5 (heure normale de l'Est), Paris = UTC+1 ;
//   2. naïf : new Date("2026-12-17") = minuit UTC → affiche 16 à Toronto/Montréal, 17 à Paris ;
//   3. bonus naïf : "2027-01-01" recule même d'une ANNÉE à Toronto/Montréal (31/12/2026) ;
//   4. "2026-12-17T00:00" (date-heure sans fuseau) est lu en heure LOCALE : 17 partout, mais pas le même instant ;
//   5. piège miroir : toISOString().slice(0, 10) d'une date locale donne la veille… à Paris ;
//   6. correction (lireDate, construite en local depuis les morceaux) : 17 partout, minuit local ;
//   7. un minuit UTC existant s'affiche juste avec { timeZone: 'UTC' } ;
//   8. Temporal.PlainDate (si le moteur l'a : Node 26+) : 17 partout ;
//   9. l'extrait de la vidéo est le corps de lireDate, à l'identique (≤ 10 lignes, ≤ 32 caractères).
// Lancer : npm test   (Node 18+, aucune dépendance ; macOS/Linux : la variable TZ est posée par le script)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lireDateNaif, lireDate, afficher, afficherMinuitUTC } from './date.js';

const TZ = process.env.TZ;
const attendu = {
  'America/Toronto': { decalage: 300, naif: 16, iso: '2026-12-17T05:00:00.000Z', miroir: '2026-12-17' },
  'America/Montreal': { decalage: 300, naif: 16, iso: '2026-12-17T05:00:00.000Z', miroir: '2026-12-17' },
  'Europe/Paris': { decalage: -60, naif: 17, iso: '2026-12-16T23:00:00.000Z', miroir: '2026-12-16' },
}[TZ];
assert.ok(attendu, `lancer avec TZ=America/Toronto, America/Montreal ou Europe/Paris (reçu : ${TZ}) — ou npm test`);

let n = 0;
const test = (nom, f) => { const suite = f(); n++; console.log('✓ ' + nom + (suite ?? '')); };
console.log(`— TZ=${TZ} (Node ${process.version})`);

test('fuseau le 17/12/2026', () => {
  const d = new Date(2026, 11, 17, 12);
  assert.equal(d.getTimezoneOffset(), attendu.decalage);
  return ` : UTC${attendu.decalage > 0 ? '−' : '+'}${Math.abs(attendu.decalage) / 60}`;
});

test('naïf : new Date("2026-12-17") = minuit UTC', () => {
  const d = lireDateNaif('2026-12-17');
  assert.equal(d.toISOString(), '2026-12-17T00:00:00.000Z');   // le même instant partout…
  assert.equal(d.getDate(), attendu.naif);                     // …mais pas le même jour affiché
  assert.equal(afficher(d), `${attendu.naif}/12/2026`);
  return ` → getDate() = ${d.getDate()}, affiché « ${afficher(d)} » (heure locale : ${d.toString().slice(16, 21)})`;
});

test('naïf : "2027-01-01" (le jour de l\'An)', () => {
  const s = afficher(lireDateNaif('2027-01-01'));
  assert.equal(s, attendu.naif === 16 ? '31/12/2026' : '01/01/2027');
  return ` → « ${s} »`;
});

test('"2026-12-17T00:00" (date-heure sans fuseau) est lu en heure locale', () => {
  const d = new Date('2026-12-17T00:00');
  assert.equal(d.getDate(), 17);
  assert.equal(d.getHours(), 0);
  assert.equal(d.toISOString(), attendu.iso);                  // autre instant que la date seule
  assert.notEqual(d.getTime(), lireDateNaif('2026-12-17').getTime());
  return ` → 17 à minuit local ; toISOString() = ${d.toISOString()}`;
});

test('piège miroir : toISOString().slice(0, 10) d\'une date locale', () => {
  const s = lireDate('2026-12-17').toISOString().slice(0, 10);
  assert.equal(s, attendu.miroir);
  return ` → « ${s} »`;
});

test('correction : lireDate("2026-12-17") construite en local', () => {
  for (const [valeur, jour, mois, an] of [['2026-12-17', 17, 11, 2026], ['2027-01-01', 1, 0, 2027], ['2026-02-28', 28, 1, 2026]]) {
    const d = lireDate(valeur);
    assert.deepEqual([d.getDate(), d.getMonth(), d.getFullYear(), d.getHours(), d.getMinutes()], [jour, mois, an, 0, 0]);
  }
  const s = afficher(lireDate('2026-12-17'));
  assert.equal(s, '17/12/2026');
  return ` → « ${s} »`;
});

test('minuit UTC existant affiché avec { timeZone: "UTC" }', () => {
  assert.equal(afficherMinuitUTC(lireDateNaif('2026-12-17')), '17/12/2026');
  assert.equal(afficherMinuitUTC(new Date('2026-12-17T00:00:00Z')), '17/12/2026');
  return ' → « 17/12/2026 »';
});

test('Temporal.PlainDate', () => {
  if (typeof Temporal === 'undefined') return ' : absent de ce moteur (Node < 26) — ignoré';
  const p = Temporal.PlainDate.from('2026-12-17');
  assert.equal(p.day, 17);
  assert.equal(p.toString(), '2026-12-17');
  return ` → day = ${p.day}`;
});

test('l\'extrait de la vidéo est le corps de lireDate, à l\'identique', () => {
  const extrait = readFileSync(new URL('./extrait-video.txt', import.meta.url), 'utf8').trimEnd();
  const src = readFileSync(new URL('./date.js', import.meta.url), 'utf8');
  const corps = src.split('export function lireDate(valeur) {\n')[1].split('\n}\n')[0];
  assert.equal(extrait, corps);
  const lignes = extrait.split('\n');
  assert.ok(lignes.length <= 10, lignes.length + ' lignes');
  for (const l of lignes) assert.ok([...l].length <= 32, 'ligne trop longue : ' + l);
  return ` : ${lignes.length} lignes, ${Math.max(...lignes.map((l) => [...l].length))} caractères max`;
});

console.log(`${n}/${n} tests verts (TZ=${TZ})\n`);
