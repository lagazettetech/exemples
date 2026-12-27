// Démo du Code #019 (npm run demo) — tous les chiffres sont des EXEMPLES.
import { creerCacheNaif, creerCachePartage, probaAnticipee } from './cache.js';
import { creerBase, simulerFlux, hasardGraine } from './simulation.js';

const v = (x) => String(x).replace('.', ',');
const TTL = 60;

// 1. Midi pile : l'entrée expire, 1 000 requêtes arrivent au même instant.
console.log('1. Entrée expirée, 1 000 appels simultanés sur la même clé');
for (const [nom, creer] of [['cache naïf         ', creerCacheNaif], ['une promesse en vol', creerCachePartage]]) {
  let t = 0;
  const cache = creer({ ttl: TTL, horloge: () => t });
  const base = creerBase();
  await cache.lire('accueil', () => base.requete());
  t = TTL + 1;
  const avant = base.appels;
  await Promise.all(Array.from({ length: 1000 }, () => cache.lire('accueil', () => base.requete())));
  const n = base.appels - avant;
  console.log(`   ${nom} : ${n} ${n > 1 ? 'requêtes' : 'requête'} en base`);
}

// 2. Un flux régulier : 10 lectures par seconde, recalcul de 3 s (l'exemple de Vattani et al., VLDB 2015).
console.log('\n2. 10 lectures/s, chaque requête en base dure 3 s');
for (const ttl of [60, 3600]) {
  const flux = { parSeconde: 10, calculS: 3, depuis: ttl - 10, jusqua: ttl + 10 };
  const naif = await simulerFlux({ ...flux, creer: (h) => creerCacheNaif({ ttl, horloge: h }) });
  const partage = await simulerFlux({ ...flux, creer: (h) => creerCachePartage({ ttl, horloge: h }) });
  console.log(`   TTL ${String(ttl).padStart(4)} s : naïf ${naif.requetes} requêtes (de ${v(naif.departs[0])} s à ${v(naif.departs.at(-1))} s) · une promesse en vol : ${partage.requetes} requête, ${partage.attentes} lectures attendent`);
}
console.log('   → allonger le TTL ne réduit pas la ruée : elle revient, aussi grosse, à l\'expiration suivante');

// 3. Le recalcul échoue.
console.log('\n3. La base échoue pendant le recalcul');
{
  const cache = creerCachePartage({ ttl: TTL, horloge: () => 0 });
  const panne = creerBase({ echouer: true });
  const r = await Promise.allSettled(Array.from({ length: 1000 }, () => cache.lire('accueil', () => panne.requete())));
  const rejets = r.filter((x) => x.status === 'rejected');
  console.log(`   ${panne.appels} requête, ${rejets.length} appelants reçoivent « ${rejets[0].reason.message} » ; en cache : ${cache.entrees.size} entrée ; l'appel suivant réessaie`);
}

// 4. Expiration anticipée probabiliste (XFetch) : Δ = 3 s de recalcul, β = 1.
console.log('\n4. Expiration anticipée (XFetch, β = 1, recalcul Δ = 3 s) : probabilité qu\'UNE lecture recalcule en avance');
for (const avance of [20, 10, 5, 3, 1]) {
  console.log(`   ${String(avance).padStart(2)} s avant l'échéance : ${v((100 * probaAnticipee({ avance, delta: 3 })).toFixed(1))} %`);
}
console.log('   10 lectures/s de 30 s à 70 s, échéance à 60 s (4 graines) :');
for (const graine of [1, 2, 3, 42]) {
  const r = await simulerFlux({
    parSeconde: 10, calculS: 3, depuis: 30, jusqua: 70,
    creer: (h) => creerCachePartage({ ttl: TTL, horloge: h, beta: 1, hasard: hasardGraine(graine) }),
  });
  console.log(`   graine ${String(graine).padStart(2)} : ${r.requetes} requête, lancée à ${v(r.departs[0])} s (${v((TTL - r.departs[0]).toFixed(1))} s avant), ${r.attentes} lectures attendent (30 sans anticipation)`);
}

// 5. La limite : la promesse vit dans la mémoire d'UN processus.
console.log('\n5. 10 serveurs derrière un répartiteur, chacun sa mémoire');
{
  const base = creerBase();
  const serveurs = Array.from({ length: 10 }, () => creerCachePartage({ ttl: TTL, horloge: () => TTL + 1 }));
  await Promise.all(Array.from({ length: 1000 }, (_, i) => serveurs[i % 10].lire('accueil', () => base.requete())));
  console.log(`   1 000 appels simultanés : ${base.appels} requêtes en base (une par serveur)`);
}
