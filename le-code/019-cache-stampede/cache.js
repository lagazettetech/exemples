// Le Code #019 — Le cache expire à midi pile, la base tombe (JavaScript).
// Deux caches « clé → valeur » avec une durée de vie (TTL, en secondes) :
//   - le cache naïf : entrée absente ou expirée → chaque requête recalcule elle-même ;
//   - le cache partagé : une seule promesse en vol par clé, les autres requêtes l'attendent,
//     avec en option l'expiration anticipée probabiliste (XFetch, Vattani, Chierichetti,
//     Lowenstein, VLDB 2015) : recalculer un peu avant l'échéance, au hasard.
// L'horloge et le hasard sont injectables : les tests rejouent des instants précis.
// En production, prendre une horloge monotone (performance.now() / 1000), pas Date.now() :
// l'heure système peut reculer.

const horlogeSysteme = () => performance.now() / 1000;
// Dans ]0, 1] : Math.log(0) vaudrait -Infinity (recalcul forcé à chaque lecture).
const hasardSysteme = () => 1 - Math.random();

/** Cache naïf : à l'expiration, toutes les requêtes en cours ratent le cache et recalculent. */
export function creerCacheNaif({ ttl, horloge = horlogeSysteme }) {
  const entrees = new Map();
  async function lire(cle, calculer) {
    const e = entrees.get(cle);
    if (e && horloge() < e.expire) return e.valeur;
    const valeur = await calculer(); // 1 000 requêtes ici = 1 000 fois la même requête lourde
    entrees.set(cle, { valeur, expire: horloge() + ttl });
    return valeur;
  }
  return { lire, entrees };
}

// --- extrait à l'écran (extrait-video.txt, identique mot pour mot) ---
function unSeul(enVol, cle, f) {
  let p = enVol.get(cle);
  if (!p) {
    p = f().finally(() =>
      enVol.delete(cle));
    enVol.set(cle, p);
  }
  return p;
}
// --- fin de l'extrait ---

export { unSeul };

/**
 * Cache partagé : une seule promesse en vol par clé (« single-flight »).
 * - Le premier qui rate le cache lance `calculer` ; les suivants reçoivent la même promesse.
 * - Une erreur du calcul est rejetée à tous les appelants en attente et n'est pas mise en cache :
 *   la promesse quitte `enVol` dès qu'elle est réglée, l'appel suivant réessaie.
 * - `beta` > 0 active l'expiration anticipée probabiliste (XFetch, VLDB 2015) : chaque lecture
 *   recalcule en avance si  t − Δ·β·ln(u) ≥ expire,  avec Δ la durée du dernier calcul et u
 *   tiré dans ]0, 1]. Plus on approche de l'échéance, plus c'est probable. `beta` = 0 : désactivée.
 * - Limite : `enVol` vit dans la mémoire de CE processus. 10 serveurs = jusqu'à 10 calculs.
 */
export function creerCachePartage({ ttl, horloge = horlogeSysteme, beta = 0, hasard = hasardSysteme }) {
  const entrees = new Map();
  const enVol = new Map();

  function aRecalculer(e, t) {
    if (t >= e.expire) return true; // expirée
    if (beta <= 0) return false;
    return t - e.delta * beta * Math.log(hasard()) >= e.expire; // anticipée, au hasard
  }

  async function lire(cle, calculer) {
    const e = entrees.get(cle);
    if (e && !aRecalculer(e, horloge())) return e.valeur;
    return unSeul(enVol, cle, async () => {
      const debut = horloge();
      const valeur = await calculer();
      const fin = horloge();
      entrees.set(cle, { valeur, delta: fin - debut, expire: fin + ttl });
      return valeur;
    });
  }

  return { lire, entrees, enVol };
}

/** Probabilité qu'une lecture faite `avance` secondes avant l'échéance recalcule en avance (XFetch). */
export const probaAnticipee = ({ avance, delta, beta = 1 }) =>
  avance <= 0 ? 1 : Math.exp(-avance / (delta * beta));
