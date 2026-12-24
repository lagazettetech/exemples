// Le Code #018 — un vrai serveur node:http qui applique le seau à jetons par client
// et répond 429 Too Many Requests + Retry-After (RFC 6585 §4, RFC 9110 §10.2.3).
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { creerSeau, attente } from './seau.js';

/**
 * Crée le serveur (non démarré).
 * - capacite, parMinute : réglages du seau (un seau par clé client) ;
 * - cle(req) : qui est limité (par défaut l'adresse IP ; une clé d'API en vrai) ;
 * - horloge() : secondes, monotone (injectable pour les tests).
 */
export function creerServeur({
  capacite = 20,
  parMinute = 100,
  cle = (req) => req.socket.remoteAddress,
  horloge = () => performance.now() / 1000,
} = {}) {
  // Limite assumée : une Map en mémoire, propre à CE processus. Avec plusieurs instances
  // derrière un répartiteur, chacune a ses seaux → la limite réelle est multipliée
  // (voir test 9). Il faut alors un compteur partagé (ex. Redis, opération atomique).
  // Et la Map grossit avec le nombre de clients : en vrai, purger les seaux pleins inactifs.
  const seaux = new Map();
  return http.createServer((req, res) => {
    const t = horloge();
    const k = cle(req);
    if (!seaux.has(k)) seaux.set(k, creerSeau({ capacite, parMinute, t }));
    const secondes = attente(seaux.get(k), t);
    if (secondes > 0) {
      res.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': String(secondes) });
      res.end(`Trop de requêtes. Réessaie dans ${secondes} s.\n`);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('ok\n');
  });
}
