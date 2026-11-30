// Tests du Code #011 — `win` est un EventTarget natif de Node (il joue le rôle de window).
// Vérifie ce que dit la vidéo :
//   1-3. après 50 montages/démontages : 50 écouteurs restent (naïf, faux correctif), 0 avec le signal ;
//        un seul 'resize' déclenche 50 appels, 50 appels, 0 appel ;
//   4. le panneau encore monté répond toujours (1 appel) ;
//   5. abort() retire les 2 écouteurs du montage d'un coup ;
//   6. un même signal retire plusieurs écouteurs, même sur des cibles différentes ;
//   7. ramasse-miettes : les données des panneaux fermés restent atteignables en naïf et avec le
//      faux correctif, deviennent collectables avec le signal (WeakRef + --expose-gc) ;
//   8. Exemple : mémoire du tas après 200 montages naïfs vs avec signal (1 Mo de données par montage) ;
//   9. l'extrait de la vidéo est le corps de monterAvecSignal, à l'identique (≤ 10 lignes, ≤ 32 caractères).
// Lancer : npm test   (Node 18+, aucune dépendance ; le script passe --expose-gc à Node)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getEventListeners, setMaxListeners } from 'node:events';
import { appels, monterNaif, monterFauxCorrectif, monterAvecSignal } from './ecouteur.js';

assert.equal(typeof globalThis.gc, 'function', 'lancer avec node --expose-gc test.mjs (ou npm test)');

let n = 0;
const test = async (nom, f) => { const suite = await f(); n++; console.log('✓ ' + nom + (suite ?? '')); };
const remettreAZero = () => { appels.resize = 0; appels.scroll = 0; };
// La « fenêtre » : un EventTarget. Node prévient lui-même au-delà de 10 écouteurs du même type
// (« MaxListenersExceededWarning: Possible EventTarget memory leak detected ») : ici les fuites
// sont voulues, on relève le seuil pour garder une sortie lisible.
const fenetre = () => { const win = new EventTarget(); setMaxListeners(1000, win); return win; };
const ecouteurs = (win, type) => getEventListeners(win, type).length;
// 1 Mo de données par panneau : 131 072 nombres à virgule (8 octets chacun) dans un tableau JS.
const grosTableau = () => new Array(131072).fill(0.5);
// Plusieurs passages du ramasse-miettes, en rendant la main entre deux (WeakRef.deref() garde
// sa cible en vie jusqu'à la fin de la tâche en cours).
async function ramasser() {
  for (let i = 0; i < 6; i++) { globalThis.gc(); await new Promise((r) => setImmediate(r)); }
}
// Ouvre puis ferme le panneau `fois` fois sur la même fenêtre.
function ouvrirFermer(monter, win, fois) {
  for (let i = 0; i < fois; i++) monter(win, { donnees: [i] })();
}

for (const [nom, monter, restants] of [
  ['naïf', monterNaif, 50],
  ['faux correctif (removeEventListener + nouvelle fonction fléchée)', monterFauxCorrectif, 50],
  ['AbortController + signal', monterAvecSignal, 0],
]) {
  await test(`${nom} : 50 ouvertures/fermetures → ${restants} écouteurs restent, 1 resize = ${restants} appels`, () => {
    const win = fenetre(); remettreAZero();
    ouvrirFermer(monter, win, 50);
    assert.equal(ecouteurs(win, 'resize'), restants);
    assert.equal(ecouteurs(win, 'scroll'), restants);
    win.dispatchEvent(new Event('resize'));
    assert.equal(appels.resize, restants);
    win.dispatchEvent(new Event('scroll'));
    assert.equal(appels.scroll, restants);
  });
}

await test('le panneau encore ouvert répond toujours : 50 fermés + 1 ouvert → 1 resize = 1 appel', () => {
  const win = fenetre(); remettreAZero();
  ouvrirFermer(monterAvecSignal, win, 50);
  const etat = { donnees: [1, 2, 3] };
  const demonter = monterAvecSignal(win, etat);
  win.dispatchEvent(new Event('resize'));
  win.dispatchEvent(new Event('scroll'));
  assert.deepEqual(appels, { resize: 1, scroll: 1 });
  assert.equal(etat.hauteur, 3);             // l'écouteur a bien travaillé sur SES données
  demonter();
  win.dispatchEvent(new Event('resize'));
  assert.equal(appels.resize, 1);            // fermé : plus rien
});

await test('abort() retire les 2 écouteurs du montage d\'un coup (et fermer deux fois ne casse rien)', () => {
  const win = fenetre();
  const demonter = monterAvecSignal(win, { donnees: [] });
  assert.equal(ecouteurs(win, 'resize'), 1);
  assert.equal(ecouteurs(win, 'scroll'), 1);
  demonter();
  assert.equal(ecouteurs(win, 'resize'), 0);
  assert.equal(ecouteurs(win, 'scroll'), 0);
  demonter();
  assert.equal(ecouteurs(win, 'resize'), 0);
});

await test('un même signal retire plusieurs écouteurs, sur plusieurs cibles ; un signal déjà annulé n\'ajoute rien', () => {
  const win = fenetre(); const doc = new EventTarget();
  const ctrl = new AbortController(); const { signal } = ctrl;
  let vus = 0; const f = () => vus++;
  win.addEventListener('resize', f, { signal });
  win.addEventListener('keydown', f, { signal });
  doc.addEventListener('click', f, { signal });
  win.dispatchEvent(new Event('keydown'));
  assert.equal(vus, 1);
  ctrl.abort();
  for (const [cible, type] of [[win, 'resize'], [win, 'keydown'], [doc, 'click']]) {
    assert.equal(ecouteurs(cible, type), 0);
    cible.dispatchEvent(new Event(type));
  }
  assert.equal(vus, 1);
  win.addEventListener('resize', f, { signal });   // signal déjà annulé : ignoré
  assert.equal(ecouteurs(win, 'resize'), 0);
});

// Ouvre et ferme un panneau dans une fonction à part : le test ne garde qu'une WeakRef vers
// ses données (une référence faible n'empêche pas le ramasse-miettes de les libérer).
function ouvrirFermerUnPanneau(monter, win) {
  const etat = { donnees: grosTableau() };
  monter(win, etat)();
  return new WeakRef(etat.donnees);
}
const vivants = (refs) => refs.filter((r) => r.deref() !== undefined).length;
await test('ramasse-miettes : 5 panneaux fermés → données toujours en mémoire en naïf (5/5), libérées avec le signal (0/5)', async () => {
  const win = fenetre();
  const cinq = (monter) => Array.from({ length: 5 }, () => ouvrirFermerUnPanneau(monter, win));
  const naif = cinq(monterNaif);
  const faux = cinq(monterFauxCorrectif);
  const signal = cinq(monterAvecSignal);
  // Un panneau reste ouvert, comme dans une vraie page (voir le README : sous Node, la cible
  // garde aussi le DERNIER écouteur ajouté avec un signal tant qu'aucun autre n'arrive).
  const fermer = monterAvecSignal(win, { donnees: [] });
  await ramasser();
  assert.equal(vivants(naif), 5, 'naïf');      // win → écouteur → fermeture → etat → données
  assert.equal(vivants(faux), 5, 'faux correctif');
  assert.equal(vivants(signal), 0, 'signal'); // plus d'écouteur : plus rien ne les retient
  fermer();                                    // win reste vivante jusqu'ici
});

// Mo de tas JS gagnés après 200 ouvertures/fermetures, 1 Mo de données par ouverture.
async function tasApres200(monter) {
  const win = fenetre();
  await ramasser();
  const avant = process.memoryUsage().heapUsed;
  for (let i = 0; i < 200; i++) monter(win, { donnees: grosTableau() })();
  await ramasser();
  const apres = process.memoryUsage().heapUsed;
  assert.equal(ecouteurs(win, 'resize'), monter === monterNaif ? 200 : 0);
  return (apres - avant) / 2 ** 20;
}
await test('Exemple, 200 ouvertures/fermetures avec 1 Mo de données chacune', async () => {
  const naif = await tasApres200(monterNaif);
  const signal = await tasApres200(monterAvecSignal);
  assert.ok(naif > 150, `naïf : ${naif} Mo`);          // marges larges : on montre l'ordre de grandeur
  assert.ok(signal < 20, `signal : ${signal} Mo`);
  return ` : tas +${naif.toFixed(1)} Mo en naïf (200 écouteurs restent), +${signal.toFixed(1)} Mo avec le signal (0 écouteur)`;
});

await test('l\'extrait de la vidéo est le corps de monterAvecSignal, à l\'identique', () => {
  const extrait = readFileSync(new URL('./extrait-video.txt', import.meta.url), 'utf8').trimEnd();
  const src = readFileSync(new URL('./ecouteur.js', import.meta.url), 'utf8');
  const corps = src.split('export function monterAvecSignal(win, etat) {\n')[1].split('\n}\n')[0];
  assert.equal(extrait, corps);
  assert.ok(src.includes(extrait));
  const lignes = extrait.split('\n');
  assert.ok(lignes.length <= 10, lignes.length + ' lignes');
  for (const l of lignes) assert.ok(l.length <= 32, 'ligne trop longue : ' + l);
  return ` : ${lignes.length} lignes, ${Math.max(...lignes.map((l) => l.length))} caractères max`;
});

console.log(`\n${n}/${n} tests verts`);
