// Le Code #017 — mini-modèle bigramme : pour chaque mot, on compte les mots qui le suivent dans
// corpus.txt. Les notes (nos « logits ») sont le logarithme de ces comptes. Comme un vrai modèle,
// il note TOUT le vocabulaire : un mot jamais vu après celui-ci reçoit une petite note, ln(0,001)
// (la « longue traîne »). Mini-modèle jouet, pas un LLM : un vrai modèle calcule ses notes avec
// un réseau de neurones, sur des jetons et pas des mots, mais le tirage du mot suivant est le même.
import { readFileSync } from 'node:fs';

// Découpe en mots : minuscules, ponctuation ignorée (« l'eau » et « grand-mère » restent entiers).
export const mots = (texte) => texte.toLowerCase().match(/[\p{L}'’-]+/gu) ?? [];

// Compte les paires (mot, mot suivant) : Map mot → Map suivant → nombre.
export function compter(texte) {
  const m = mots(texte);
  const paires = new Map();
  for (let i = 0; i + 1 < m.length; i++) {
    if (!paires.has(m[i])) paires.set(m[i], new Map());
    const suivants = paires.get(m[i]);
    suivants.set(m[i + 1], (suivants.get(m[i + 1]) ?? 0) + 1);
  }
  return paires;
}

export const CORPUS = readFileSync(new URL('./corpus.txt', import.meta.url), 'utf8');
export const PAIRES = compter(CORPUS);
export const VOCABULAIRE = [...new Set(mots(CORPUS))];
export const INCONNU = 0.001; // pseudo-compte d'une paire jamais vue

// Tous les candidats après un mot, du mieux noté au moins bien noté (ordre du corpus à égalité).
export function candidats(mot, paires = PAIRES, vocabulaire = VOCABULAIRE) {
  const suivants = paires.get(mot) ?? new Map();
  const liste = vocabulaire
    .map((m) => [m, suivants.get(m) ?? 0])
    .sort((a, b) => b[1] - a[1]);
  return {
    mots: liste.map(([m]) => m),
    comptes: liste.map(([, n]) => n),
    notes: liste.map(([, n]) => Math.log(n || INCONNU)),
  };
}

// Softmax avec température : notes → probabilités qui somment à 1.
// On soustrait la note max avant l'exponentielle (même résultat, sans débordement).
function softmax(notes, T) {
  const m = Math.max(...notes);
  const e = notes.map(n =>
    Math.exp((n - m) / T));
  const s = e.reduce((a, b) =>
    a + b);
  return e.map(x => x / s);
}
export { softmax };

// Glouton (température 0) : toujours l'indice le plus probable (le premier à égalité).
export function glouton(probas) {
  let i = 0;
  for (let k = 1; k < probas.length; k++) if (probas[k] > probas[i]) i = k;
  return i;
}

// Tirage au sort : r uniforme dans [0, 1[, on retire chaque probabilité jusqu'à passer sous 0.
export function tirage(probas, rng) {
  let r = rng();
  let dernier = 0;
  for (let i = 0; i < probas.length; i++) {
    if (probas[i] <= 0) continue;
    dernier = i;
    r -= probas[i];
    if (r < 0) return i;
  }
  return dernier; // arrondi : la somme peut valoir 0,999… au lieu de 1
}

// Top-p (nucleus) : on garde les plus probables jusqu'à atteindre p, on met les autres à 0
// et on renormalise. Le tableau garde sa taille (mêmes indices que les candidats).
export function topP(probas, p) {
  const ordre = probas.map((_, i) => i).sort((a, b) => probas[b] - probas[a]);
  const garde = new Array(probas.length).fill(0);
  let cumul = 0;
  for (const i of ordre) {
    garde[i] = probas[i];
    cumul += probas[i];
    if (cumul >= p - 1e-12) break;
  }
  return garde.map((x) => x / cumul);
}

// Générateur pseudo-aléatoire à graine fixe (mulberry32) : même graine, même suite.
export function graine(s) {
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Génère n mots après `debut`. T = 0 : glouton. p < 1 : top-p avant le tirage.
export function generer(debut, n, { T = 1, p = 1, rng = graine(1) } = {}) {
  const texte = mots(debut);
  for (let k = 0; k < n; k++) {
    const c = candidats(texte.at(-1));
    let i;
    if (T === 0) i = glouton(c.notes);
    else {
      let probas = softmax(c.notes, T);
      if (p < 1) probas = topP(probas, p);
      i = tirage(probas, rng);
    }
    texte.push(c.mots[i]);
  }
  return texte.join(' ');
}

// Bigramme : l'état est le dernier mot. Dès qu'un mot revient en génération gloutonne, la suite
// se répète à l'identique. Renvoie { debut, longueur } de la première boucle, ou null.
export function boucle(texte) {
  const m = mots(texte);
  const vu = new Map();
  for (let i = 0; i < m.length; i++) {
    if (vu.has(m[i])) return { debut: vu.get(m[i]), longueur: i - vu.get(m[i]), fin: i };
    vu.set(m[i], i);
  }
  return null;
}
