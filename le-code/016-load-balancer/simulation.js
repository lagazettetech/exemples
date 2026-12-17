// Le Code #016 — simulateur déterministe d'un répartiteur de charge (modèle simplifié, EXEMPLE).
//
// Modèle : chaque serveur traite UNE requête à la fois, dans l'ordre d'arrivée (file FIFO), en
// `services[i]` millisecondes. Une requête arrive toutes les `intervalle` ms sur chaque
// répartiteur. Temps simulé (aucune horloge réelle, aucun réseau) : même entrée → même sortie.
//
// Un vrai serveur Node traite beaucoup de requêtes en parallèle ; ce modèle garde seulement
// l'effet qui compte ici : si un serveur reçoit plus vite qu'il ne traite, sa file grossit.

import { pathToFileURL } from 'node:url';

const NOMS = 'ABCDEFGHIJ';

// Temps de réponse = attente dans la file + traitement (ms), en rang le plus proche.
function centile(tries, p) {
  return tries[Math.max(0, Math.ceil(p * tries.length) - 1)];
}

/**
 * @param {object} o
 * @param {number[]} o.services      durée de traitement de chaque serveur (ms), ex. [100, 300, 100]
 * @param {Function|Function[]} o.choisir  fonction de choix (srv, n) → serveur, une par répartiteur
 * @param {number} [o.intervalle=50] ms entre deux requêtes, sur chaque répartiteur
 * @param {number} [o.requetes=300]  requêtes reçues par chaque répartiteur
 * @param {boolean} [o.compteursPartages=false] avec plusieurs répartiteurs : true = chacun voit
 *   toutes les requêtes en cours ; false = chacun ne voit que les siennes (comme des workers nginx
 *   sans `zone`, ou plusieurs répartiteurs indépendants)
 */
export function simuler({ services, choisir, intervalle = 50, requetes = 300, compteursPartages = false }) {
  const choix = Array.isArray(choisir) ? choisir : [choisir];
  const R = choix.length;
  const serveurs = services.map((ms, i) => ({ nom: NOMS[i], ms, libreA: 0, recues: 0, pire: 0 }));
  const envois = []; // { srv, rep, fin }
  const reponses = [];
  let collisions = 0;

  for (let k = 0; k < requetes; k++) {
    const t = k * intervalle;
    const cibles = [];
    for (let r = 0; r < R; r++) {
      // Ce que voit le répartiteur r à l'instant t : les requêtes pas encore terminées.
      const vue = serveurs.map((s, i) => ({
        nom: s.nom,
        i,
        actifs: envois.filter((e) => e.srv === i && e.fin > t && (compteursPartages || e.rep === r)).length,
      }));
      const { i } = choix[r](vue, k);
      const s = serveurs[i];
      const debut = Math.max(t, s.libreA);
      const fin = debut + s.ms;
      s.libreA = fin;
      s.recues++;
      s.pire = Math.max(s.pire, fin - t);
      envois.push({ srv: i, rep: r, fin });
      reponses.push(fin - t);
      cibles.push(i);
    }
    if (R > 1 && cibles.every((i) => i === cibles[0])) collisions++;
  }

  const tries = reponses.toSorted((a, b) => a - b);
  return {
    recues: serveurs.map((s) => s.recues),
    pireParServeur: Object.fromEntries(serveurs.map((s) => [s.nom, s.pire])),
    mediane: centile(tries, 0.5),
    p99: centile(tries, 0.99),
    max: tries.at(-1),
    collisions,
    duree: requetes * intervalle,
  };
}

// Lancer `node simulation.js` affiche les chiffres EXEMPLE de la vidéo.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { roundRobin, moinsDeConnexions, deuxAuHasard, graine } = await import('./choix.js');
  const cas = [
    ['ferme homogène, round-robin', { services: [100, 100, 100], choisir: roundRobin }],
    ['B ralenti, round-robin', { services: [100, 300, 100], choisir: roundRobin }],
    ['B ralenti, moins de connexions', { services: [100, 300, 100], choisir: moinsDeConnexions }],
    ['B ralenti, 4 serveurs, round-robin', { services: [100, 300, 100, 100], choisir: roundRobin }],
    ['B ralenti, deux au hasard', { services: [100, 300, 100], choisir: deuxAuHasard(graine(1)) }],
  ];
  for (const [nom, o] of cas) console.log(nom.padEnd(38), JSON.stringify(simuler(o)));
}
