// Le Code #016 — trois façons de choisir un serveur (JavaScript, aucune dépendance).
// Chaque fonction reçoit la liste des serveurs vus par le répartiteur ({ nom, actifs }, où
// `actifs` = requêtes envoyées à ce serveur et pas encore terminées) et le numéro n de la
// requête (0, 1, 2, …) ; elle renvoie le serveur choisi.
//
// Les lignes entre « extrait vidéo » sont celles affichées dans la vidéo, à l'identique
// (test 7 : extrait-video.txt doit s'y retrouver mot pour mot).

// --- extrait vidéo : début ---
const rr = (srv, n) =>
  srv[n % srv.length];

const least = (srv, n) => {
  let choix = rr(srv, n);
  for (const s of srv)
    if (s.actifs < choix.actifs)
      choix = s;
  return choix;
};
// --- extrait vidéo : fin ---

// rr : round-robin, chacun son tour, sans regarder la charge.
// least : « moins de requêtes en cours » (least_conn chez nginx, least outstanding requests
// chez AWS). On part du candidat du tour à tour ; on ne le remplace que par un serveur qui a
// STRICTEMENT moins de requêtes en cours. À égalité, le tour à tour départage : sans ça, le
// premier serveur de la liste gagnerait toutes les égalités (test 5).

// Mulberry32 : générateur pseudo-aléatoire à graine fixe, pour des tests reproductibles.
export function graine(g) {
  let a = g >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// « Deux au hasard » (power of two choices, P2C) : tirer deux serveurs distincts au hasard et
// prendre celui qui a le moins de requêtes en cours (à égalité : le premier tiré). C'est l'idée
// du défaut d'HAProxy depuis la 3.3 (`balance random`) et du « least request » d'Envoy.
export function deuxAuHasard(rng = Math.random) {
  return (srv) => {
    const i = Math.floor(rng() * srv.length);
    let j = Math.floor(rng() * (srv.length - 1));
    if (j >= i) j++;
    return srv[j].actifs < srv[i].actifs ? srv[j] : srv[i];
  };
}

export { rr as roundRobin, least as moinsDeConnexions };
