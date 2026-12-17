// Le Code — stocker un mot de passe : pas SHA-256 (trop rapide), scrypt salé (Node, aucune dépendance).
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

// Version asynchrone : le calcul (≈ 0,3 s) ne bloque pas le serveur pendant ce temps.
export const scryptP = promisify(scrypt);

// Réglage OWASP « si Argon2id n'est pas disponible » : N = 2^17, r = 8, p = 1 (≈ 128 Mio par hachage).
// Les défauts de Node (N = 2^14, maxmem = 32 Mio) sont plus bas : il faut lever maxmem.
export const REGLAGE = { N: 2 ** 17, r: 8, p: 1 };
export const TAILLE_SEL = 16; // octets, aléatoire, un par compte
export const TAILLE_CLE = 64; // octets

// Mémoire nécessaire ≈ 128 × N × r ; on laisse le double de marge.
const maxmemPour = (N, r) => 256 * N * r;

// Ce qu'il ne faut PAS faire pour un mot de passe : rapide, et sans sel.
export const sha256 = (mdp) => createHash('sha256').update(mdp).digest('hex');

// Haché stocké : « scrypt$N$r$p$selHex$cleHex » (les paramètres restent avec l'empreinte).
export async function hacher(mdp, { N = REGLAGE.N, r = REGLAGE.r, p = REGLAGE.p } = {}) {
  const sel = randomBytes(TAILLE_SEL);
  const cle = await scryptP(mdp, sel, TAILLE_CLE, { N, r, p, maxmem: maxmemPour(N, r) });
  return ['scrypt', N, r, p, sel.toString('hex'), cle.toString('hex')].join('$');
}

export function lire(stocke) {
  const [algo, N, r, p, selHex, cleHex] = stocke.split('$');
  if (algo !== 'scrypt' || !cleHex) throw new Error('format inconnu');
  return { N: Number(N), r: Number(r), p: Number(p), sel: Buffer.from(selHex, 'hex'), cle: Buffer.from(cleHex, 'hex') };
}

export async function verifier(saisie, stocke) {
  const { N, r, p, sel, cle } = lire(stocke);
  const essai = await scryptP(saisie, sel, cle.length, { N, r, p, maxmem: maxmemPour(N, r) });
  return timingSafeEqual(cle, essai); // comparaison en temps constant, même longueur
}

// Haché fait avec un coût plus bas que le réglage actuel → à refaire au prochain login réussi.
export function aRehacher(stocke) {
  const { N, r, p } = lire(stocke);
  return N < REGLAGE.N || r !== REGLAGE.r || p !== REGLAGE.p;
}
