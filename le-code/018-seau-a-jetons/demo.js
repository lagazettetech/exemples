// Démo du Code #018 (npm run demo) — chiffres EXEMPLE : « 100 requêtes par minute ».
import {
  creerSeau, attente, creerFenetre, attenteFenetre, rejouer, acceptes, maxSurDuree, rafale,
} from './seau.js';

const v = (x) => String(x).replace('.', ',');

// 1. La rafale à cheval sur la minute pile.
const RAFALE = rafale(59.5, 200, 0.005);
console.log(`1. 200 requêtes, une toutes les 5 ms, de ${v(RAFALE[0])} s à ${v(RAFALE.at(-1))} s (limite : 100 par minute)`);
const fen = acceptes(rejouer(creerFenetre({ limite: 100 }), attenteFenetre, RAFALE));
console.log(`   fenêtre fixe          : ${fen.length} acceptées (${fen.filter((t) => t < 60).length} avant la minute pile, ${fen.filter((t) => t >= 60).length} après) — max sur 1 s glissante : ${maxSurDuree(fen, 1)}`);
for (const capacite of [20, 100]) {
  const s = acceptes(rejouer(creerSeau({ capacite, parMinute: 100 }), attente, RAFALE));
  console.log(`   seau ${String(capacite).padStart(3)} jetons, 100/min : ${s.length} acceptées`);
}

// 2. Retry-After.
console.log('\n2. Retry-After renvoyé au premier refus');
const f = creerFenetre({ limite: 100 });
const r = rejouer(f, attenteFenetre, rafale(0, 600, 0.1)).filter((x) => x.attente > 0);
console.log(`   fenêtre fixe (10 req/s) : refusé à ${v(r[0].t)} s → « Retry-After: ${r[0].attente} » ; les ${r.length} refusés ont tous rendez-vous à la seconde ${Math.floor(r[0].t + r[0].attente)}`);
const s = creerSeau({ capacite: 20, parMinute: 100 });
rejouer(s, attente, Array(20).fill(0));
const manque = (1 - s.jetons) / s.r;
console.log(`   seau vide : il manque ${v(manque.toFixed(1))} s de recharge → « Retry-After: ${Math.ceil(manque)} » (Math.ceil ; Math.floor dirait 0 et le client serait refusé à nouveau)`);

// 3. La borne du seau sous un trafic martelé.
console.log('\n3. 10 requêtes/s pendant 3 minutes, seau 20 jetons, 100/min');
const ok = acceptes(rejouer(creerSeau({ capacite: 20, parMinute: 100 }), attente, rafale(0, 1800, 0.1)));
for (const d of [1, 10, 60]) console.log(`   max sur ${String(d).padStart(2)} s glissantes : ${maxSurDuree(ok, d)} (borne : 20 + ${v((100 / 60 * d).toFixed(1))})`);
