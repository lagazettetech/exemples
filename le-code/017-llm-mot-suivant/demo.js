// Démo du Code #017 (npm run demo) — mini-modèle bigramme compté sur corpus.txt (EXEMPLE).
import { candidats, softmax, generer, boucle, graine, mots, CORPUS, VOCABULAIRE, INCONNU } from './modele.js';

const pct = (x) => `${(x * 100).toFixed(1).replace('.', ',')} %`.padStart(8);
const virgule = (x) => String(x).replace('.', ',');

console.log(`Corpus : ${mots(CORPUS).length} mots, vocabulaire : ${VOCABULAIRE.length} mots. Paire jamais vue : note ln(${virgule(INCONNU)}).\n`);

// 1. Glouton : toujours le mot le plus probable.
const DEBUT = 'au';
const g = generer(DEBUT, 14, { T: 0 });
const b = boucle(g);
const m = mots(g);
console.log('1. Glouton (température 0), départ « au » :');
console.log(`   ${g} …`);
console.log(
  `   boucle : « ${m[b.fin]} » revient au mot n° ${b.fin + 1} (déjà vu au n° ${b.debut + 1}) → ` +
    `« ${m.slice(b.debut, b.fin).join(' ')} » se répète tous les ${b.longueur} mots, pour toujours.\n`,
);

// 2. Les 5 premiers candidats après « la », à trois températures.
const MOT = 'la';
const c = candidats(MOT);
const temperatures = [0.2, 1, 2];
const probas = temperatures.map((T) => softmax(c.notes, T));
console.log(`2. Après « ${MOT} » : ${c.mots.length} candidats (tout le vocabulaire). Les 5 premiers (compte dans le corpus, note = ln(compte)) :`);
console.log(`   ${'mot'.padEnd(9)}${'compte'.padStart(7)}${'note'.padStart(7)}${temperatures.map((T) => `T = ${virgule(T)}`.padStart(10)).join('')}`);
for (let i = 0; i < 5; i++) {
  console.log(
    `   ${c.mots[i].padEnd(9)}${String(c.comptes[i]).padStart(7)}${virgule(c.notes[i].toFixed(2)).padStart(7)}` +
      probas.map((p) => pct(p[i]).padStart(10)).join(''),
  );
}
const reste = probas.map((p) => p.slice(5).reduce((a, x) => a + x, 0));
console.log(`   ${`(${c.mots.length - 5} autres)`.padEnd(23)}${reste.map((x) => pct(x).padStart(10)).join('')}`);
const jamais = c.comptes.map((n, i) => i).filter((i) => c.comptes[i] === 0);
const traine = probas.map((p) => jamais.reduce((a, i) => a + p[i], 0));
console.log(`   ${`dont ${jamais.length} jamais vus`.padEnd(23)}${traine.map((x) => pct(x).padStart(10)).join('')}\n`);

// 3. Le réglage courant : température 0,8 + top-p 0,9, graine fixe.
console.log('3. T = 0,8 + top-p 0,9 (graine 7), départ « au » :');
console.log(`   ${generer(DEBUT, 24, { T: 0.8, p: 0.9, rng: graine(7) })}\n`);

// 4. Trop chaud : T = 2, toute la liste (graine fixe).
console.log('4. T = 2, sans top-p (graine 7), départ « au » :');
console.log(`   ${generer(DEBUT, 24, { T: 2, rng: graine(7) })}`);
