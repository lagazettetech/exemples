// Aides de simulation pour les tests et la démo du Code #019 (pas de vraie base de données).
// Tous les chiffres sont des EXEMPLES.

/** Base simulée : compte ses requêtes ; chaque requête répond après `ms` millisecondes réelles. */
export function creerBase({ ms = 5, echouer = false } = {}) {
  let appels = 0;
  return {
    get appels() {
      return appels;
    },
    async requete() {
      appels += 1;
      const n = appels;
      await new Promise((ok) => setTimeout(ok, ms));
      if (echouer) throw new Error('base indisponible');
      return `page d'accueil n° ${n}`;
    },
  };
}

/** Générateur pseudo-aléatoire à graine (mulberry32) : même graine = mêmes tirages, dans ]0, 1]. */
export function hasardGraine(graine) {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return (((x ^ (x >>> 14)) >>> 0) + 1) / 4294967296;
  };
}

const laisserTourner = () => new Promise((ok) => setImmediate(ok));

/**
 * Flux régulier de lectures sur UNE clé, en temps simulé (aucune attente réelle).
 * `parSeconde` lectures par seconde de `depuis` à `jusqua` (secondes) ; chaque requête en base
 * dure `calculS` secondes simulées. Le cache est rempli à t = 0 (il expire donc à t = ttl).
 * `creer(horloge)` fabrique le cache à tester. Renvoie le nombre de requêtes en base, leurs
 * instants, et le nombre de lectures qui ont dû attendre (pas servies dans le même instant).
 */
export async function simulerFlux({ creer, parSeconde, calculS, depuis, jusqua }) {
  let tic = 0; // le temps avance par tics de 1 / parSeconde seconde (entiers : pas d'erreur d'arrondi)
  const horloge = () => tic / parSeconde;
  const cache = creer(horloge);
  const enCours = [];
  const departs = [];
  const base = () => {
    departs.push(horloge());
    return new Promise((ok) => enCours.push({ fin: tic + calculS * parSeconde, ok }));
  };
  // Remplissage : un premier calcul lancé à t = −calculS, fini à t = 0 → l'entrée expire à t = ttl.
  tic = -calculS * parSeconde;
  const remplissage = cache.lire('accueil', base);
  tic = 0;
  enCours.shift().ok('version 0');
  await remplissage;
  departs.length = 0;

  let attentes = 0;
  const lectures = [];
  for (tic = Math.round(depuis * parSeconde); tic <= jusqua * parSeconde; tic++) {
    for (const r of enCours.filter((x) => x.fin <= tic)) {
      enCours.splice(enCours.indexOf(r), 1);
      r.ok(`version calculée à ${horloge()} s`);
    }
    await laisserTourner(); // les calculs terminés écrivent dans le cache avant la lecture suivante
    let servie = false;
    lectures.push(cache.lire('accueil', base).then(() => (servie = true)));
    await laisserTourner();
    if (!servie) attentes += 1;
  }
  for (tic += calculS * parSeconde; enCours.length; ) enCours.shift().ok('fin');
  await Promise.all(lectures);
  return { requetes: departs.length, departs, attentes, lectures: lectures.length };
}
