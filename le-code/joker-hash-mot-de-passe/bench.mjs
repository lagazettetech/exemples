// Chiffres « Exemple » de la vidéo : ils dépendent de la machine (1 cœur, boucle JavaScript).
// Un attaquant a d'autres machines (GPU) : ces mesures servent à comparer, pas à prédire.
// Lancer : node bench.mjs
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { sha256, scryptP } from './mdp.js';

const machine = `${os.cpus()[0].model}, Node ${process.version}, ${os.platform()} ${os.release()}`;
console.log(`Exemple · ${machine}\n`);

const mediane = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

// Échauffement (le premier passage est toujours plus lent), non compté.
for (let i = 0; i < 10_000; i++) sha256('chauffe' + i);
await scryptP('chauffe', randomBytes(16), 64, { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 });

// E1 / E2 — SHA-256 : 100 000 essais (3 passages)
for (let passage = 1; passage <= 3; passage++) {
  const t = performance.now();
  for (let i = 0; i < 100_000; i++) sha256('essai' + i);
  const s = (performance.now() - t) / 1000;
  console.log(`E2 SHA-256  · 100 000 essais : ${s.toFixed(3)} s  (E1 ≈ ${Math.round(100_000 / s).toLocaleString('fr-FR')} essais/s)`);
}

// E3 — scrypt N = 2^17, r = 8, p = 1 : un essai (5 passages, médiane)
const mesures = [];
for (let passage = 1; passage <= 5; passage++) {
  const t = performance.now();
  await scryptP('essai', randomBytes(16), 64, { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 });
  mesures.push(performance.now() - t);
}
const med = mediane(mesures);
console.log(`E3 scrypt   · 1 essai (N = 2^17, 128 Mio) : ${mesures.map((m) => Math.round(m)).join(', ')} ms (médiane ${Math.round(med)} ms)`);

// E4 — extrapolation : 100 000 essais, pour UN compte (le sel oblige à recommencer pour chaque compte)
console.log(`E4 scrypt   · 100 000 essais ≈ ${(med * 100_000 / 3_600_000).toFixed(1)} h, pour un seul compte`);

// E5 — défaut de Node (N = 2^14, 16 Mio) : un essai
const t = performance.now();
await scryptP('essai', randomBytes(16), 64);
console.log(`E5 scrypt   · 1 essai au défaut de Node (N = 2^14) : ${Math.round(performance.now() - t)} ms`);
