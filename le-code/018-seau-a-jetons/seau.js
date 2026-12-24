// Le Code #018 — Ton API répond 429 : le seau à jetons (JavaScript).
// Deux limiteurs de débit pour la même promesse, « 100 requêtes par minute » (EXEMPLE) :
//   - la fenêtre fixe : un compteur remis à zéro à chaque minute pile ;
//   - le seau à jetons : une capacité (la rafale tolérée) et une recharge régulière.
// Chacun renvoie le nombre de secondes à attendre : 0 = la requête passe, sinon on répond
// 429 avec l'en-tête Retry-After (RFC 9110 : un nombre entier de secondes, d'où Math.ceil).
// Le temps t est passé en secondes à chaque appel (pas d'horloge réelle : tests déterministes).
// En production, prendre une horloge monotone (performance.now() / 1000), jamais Date.now() :
// l'heure système peut reculer, et un t qui recule retirerait des jetons.

/** Seau plein au départ : `capacite` jetons, recharge de `parMinute` jetons par minute. */
export function creerSeau({ capacite, parMinute, t = 0 }) {
  return { cap: capacite, r: parMinute / 60, jetons: capacite, t };
}

// --- extrait à l'écran (extrait-video.txt, identique mot pour mot) ---
function attente(s, t) {
  s.jetons = Math.min(s.cap,
    s.jetons + (t - s.t) * s.r);
  s.t = t;
  if (s.jetons >= 1) {
    s.jetons -= 1; return 0;
  }
  return Math.ceil(
    (1 - s.jetons) / s.r);
}
// --- fin de l'extrait ---

export { attente };

/** Fenêtre fixe : `limite` requêtes par tranche de `dureeS` secondes, calée sur l'horloge (minute pile). */
export function creerFenetre({ limite, dureeS = 60 }) {
  return { limite, duree: dureeS, n: null, compte: 0 };
}

/** Même contrat que `attente` : 0 = passe ; sinon secondes jusqu'à la remise à zéro du compteur. */
export function attenteFenetre(f, t) {
  const n = Math.floor(t / f.duree);
  if (n !== f.n) {
    f.n = n;
    f.compte = 0;
  }
  if (f.compte < f.limite) {
    f.compte += 1;
    return 0;
  }
  return Math.ceil((n + 1) * f.duree - t);
}

/** Rejoue une liste d'instants (secondes, croissants) contre un limiteur ; renvoie [{ t, attente }]. */
export function rejouer(limiteur, decider, instants) {
  return instants.map((t) => ({ t, attente: decider(limiteur, t) }));
}

/** Instants acceptés (attente = 0) d'un résultat de `rejouer`. */
export const acceptes = (resultats) => resultats.filter((r) => r.attente === 0).map((r) => r.t);

/** Plus grand nombre d'instants dans un intervalle glissant [x, x + largeur[ (liste triée). */
export function maxSurDuree(instants, largeur) {
  let max = 0;
  let debut = 0;
  for (let fin = 0; fin < instants.length; fin++) {
    while (instants[fin] - instants[debut] >= largeur - 1e-9) debut++;
    max = Math.max(max, fin - debut + 1);
  }
  return max;
}

/** `nombre` instants régulièrement espacés de `pasS` secondes à partir de `depuis` (arrondis au µs). */
export function rafale(depuis, nombre, pasS) {
  return Array.from({ length: nombre }, (_, i) => Math.round((depuis + i * pasS) * 1e6) / 1e6);
}
