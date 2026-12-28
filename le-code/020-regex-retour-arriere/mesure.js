// Le Code #020 — mesures (EXEMPLE : les temps dépendent de la machine et de la version de Node).
// 1. n « a » suivis de « ! » sur le motif ambigu /^(a+)+$/, n = 20 à 28 : le temps double à chaque « a ».
// 2. Même chose sur la validation d'e-mail naïve (emailLent).
// 3. Les motifs corrigés sur 100 000 caractères.
// 4. Pendant la regex, Node ne fait rien d'autre : un setTimeout(0) attend la fin.
// Lancer : node mesure.js (environ 8 s, presque tout pour n = 27 à 30).
import { lent, sur, emailLent, emailSur } from './motifs.js';

/** Durée (ms) d'un appel re.test(texte), et son résultat. */
function chrono(re, texte) {
  const debut = performance.now();
  const resultat = re.test(texte);
  return { ms: performance.now() - debut, resultat };
}

const ms = (x) => (x < 10 ? x.toFixed(2) : x.toFixed(0)).replace('.', ',').padStart(7);
const fois = (x) => ('×' + x.toFixed(1).replace('.', ',')).padStart(6);

// Échauffement : la première exécution d'une regex inclut sa compilation.
for (const re of [lent, sur, emailLent, emailSur]) re.test('a'.repeat(12) + '!');

console.log(`Node ${process.version}, ${process.platform}/${process.arch}`);
console.log('');
console.log('1. « a » × n + « ! » — chaque ligne = 1 mesure, en millisecondes');
console.log('    n |  /^(a+)+$/ | rapport | emailLent | rapport');
let avant = null;
for (let n = 20; n <= 28; n++) {
  const texte = 'a'.repeat(n) + '!';
  const a = chrono(lent, texte);
  const e = chrono(emailLent, texte);
  if (a.resultat || e.resultat) throw new Error('le motif aurait dû refuser');
  const r1 = avant ? fois(a.ms / avant.a) : '      ';
  const r2 = avant ? fois(e.ms / avant.e) : '      ';
  console.log(`   ${String(n).padStart(2)} | ${ms(a.ms)} ms | ${r1}  | ${ms(e.ms)} ms | ${r2}`);
  avant = { a: a.ms, e: e.ms };
}
// Pas mesuré (trop long) : on prolonge le doublement observé à partir de n = 28.
const duree = (t) => (t < 60_000 ? `${Math.round(t / 1000)} s` : t < 3_600_000 ? `${Math.round(t / 60_000)} min` : `${(t / 3_600_000).toFixed(1).replace('.', ',')} h`);
const prolonge = (n) => duree(avant.a * 2 ** (n - 28));
console.log(`   extrapolation (×2 par « a », non mesurée) : n = 30 ≈ ${prolonge(30)}, n = 35 ≈ ${prolonge(35)}, n = 40 ≈ ${prolonge(40)}`);
// La validation d'e-mail est plus lente à démarrer : on la mesure vraiment jusqu'à 30 « a ».
for (let n = 29; n <= 30; n++) {
  const e = chrono(emailLent, 'a'.repeat(n) + '!');
  if (e.resultat) throw new Error('le motif aurait dû refuser');
  console.log(`   emailLent, n = ${n} (mesuré) : ${ms(e.ms).trim()} ms`);
}

console.log('');
console.log('2. Motifs corrigés, 100 000 caractères');
const long = 'a'.repeat(100_000) + '!';
const cas = [
  ['/^a+$/', sur, long],
  ['emailSur', emailSur, long],
  ['emailSur, « a. » répété', emailSur, 'a.'.repeat(50_000) + '!'],
];
for (const [nom, re, texte] of cas) {
  const { ms: t, resultat } = chrono(re, texte);
  console.log(`   ${nom.padEnd(24)} sur ${texte.length.toLocaleString('fr-FR')} car. : ${ms(t)} ms → ${resultat}`);
}

console.log('');
console.log('3. Pendant la regex, la boucle d\'événements est bloquée');
const programme = performance.now();
const tic = new Promise((ok) => setTimeout(() => ok(performance.now() - programme), 0));
const { ms: tRegex } = chrono(lent, 'a'.repeat(25) + '!');
const tAttente = await tic;
console.log(`   setTimeout(0) programmé juste avant /^(a+)+$/ sur 25 « a » + « ! »`);
console.log(`   regex : ${ms(tRegex).trim()} ms ; le minuteur « 0 ms » s'exécute après ${ms(tAttente).trim()} ms`);
