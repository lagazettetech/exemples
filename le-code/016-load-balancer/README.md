# Le Code #016 — Load balancer : 100 requêtes chacun, et un serveur coule (JavaScript)

Trois serveurs A, B, C derrière un répartiteur en **round-robin** (chacun son tour : le réglage par défaut de nginx et
d'AWS ALB). Le tableau de bord affiche **100 / 100 / 100** requêtes, une répartition parfaite… mais B est ralenti
(300 ms par requête au lieu de 100, par exemple pendant des pauses du ramasse-miettes) et, au bout de 15 s de trafic,
ses utilisateurs attendent **15 s**. Le round-robin compte les requêtes, pas le travail : B reçoit un tiers du
trafic qu'il ne peut pas absorber, sa file grossit sans fin.

Le correctif : **moins de requêtes en cours** (`least_conn` chez nginx, « least outstanding requests » chez AWS).
Un serveur lent garde ses requêtes plus longtemps, son compteur monte, il en reçoit moins : **101 / 50 / 149**,
réponse max **300 ms**. Le bon répartiteur donne des parts *inégales*.

```js
const rr = (srv, n) =>
  srv[n % srv.length];

const least = (srv, n) => {
  let choix = rr(srv, n);
  for (const s of srv)
    if (s.actifs < choix.actifs)
      choix = s;
  return choix;
};
```

`least` part du candidat du tour à tour et ne le remplace que par un serveur qui a **strictement** moins de requêtes en
cours : à égalité, c'est le tour à tour qui départage (comme nginx). Sans ce départage, le premier serveur de la
liste gagne toutes les égalités et, sur une ferme homogène, le troisième ne sert jamais (test 5).

## Chiffres (EXEMPLE, modèle simplifié)

`npm run simulation` — 3 serveurs à une file (une requête à la fois), une requête toutes les 50 ms, 300 requêtes
(15 s de trafic). Temps de réponse = attente dans la file + traitement.

| Cas | Requêtes A / B / C | Médiane | Pire réponse |
|---|---|---|---|
| Tous à 100 ms, round-robin | 100 / 100 / 100 | 100 ms | 100 ms |
| B à 300 ms, round-robin | 100 / 100 / 100 | 100 ms | **15,15 s** (sur B) |
| B à 300 ms, moins de requêtes en cours | 101 / **50** / 149 | 100 ms | **300 ms** |
| B à 300 ms, round-robin, 4 serveurs | 75 / 75 / 75 / 75 | 100 ms | 7,7 s (sur B) |
| B à 300 ms, deux au hasard (graine 1) | 127 / 48 / 125 | 100 ms | 850 ms |

La pire attente sur B dépend de la durée du trafic (elle grossit linéairement) : d'où « au bout de 15 s ».
Un vrai serveur Node traite beaucoup de requêtes en parallèle ; le modèle garde seulement l'effet qui compte : un
serveur qui reçoit plus vite qu'il ne traite voit sa file grossir.

## Lancer

```
npm test         # Node 22+, aucune dépendance — node --test (test.mjs)
npm run simulation
```

## Ce que montrent les tests

1. ferme homogène : le round-robin est parfait (100 / 100 / 100, 100 ms) ;
2. le symptôme : B ralenti, compteurs toujours égaux, B monte à 15,15 s (et double si le trafic dure deux fois plus) ;
3. le correctif : moins de requêtes en cours → B reçoit 50 requêtes, réponse max 300 ms ;
4. ajouter un 4e serveur en round-robin ne suffit pas : B encore à 7,7 s ;
5. le départage tour à tour : les 3 serveurs servent (sans départage : 150 / 150 / 0) ;
6. la limite : deux répartiteurs qui ne voient que leurs propres compteurs choisissent le même serveur au même
   instant (300 fois sur 300) ; avec des compteurs partagés, 0 ; « deux au hasard », bien moins (graines fixes) ;
7. `extrait-video.txt` se retrouve mot pour mot dans `choix.js`, est exécuté tel quel (contexte `vm` vierge) et
   donne les mêmes choix ; ≤ 10 lignes, ≤ 32 caractères par ligne.

## Limites

- **Sur une ferme homogène, le round-robin est très bien** (et souvent le plus rapide) : il suppose seulement que
  tous les serveurs et toutes les requêtes se valent.
- **Moins de requêtes en cours compte, il ne pèse pas** : une requête lourde et une légère valent 1 chacune.
- HAProxy le juge peu adapté aux protocoles à sessions courtes comme HTTP, et un serveur tout neuf (compteur à 0)
  reçoit tout d'un coup sans démarrage progressif.
- **Plusieurs répartiteurs** qui comptent chacun de leur côté visent le même serveur au même instant. La réponse
  de l'industrie : **deux au hasard** (`deuxAuHasard` dans `choix.js`) — tirer deux serveurs, prendre le moins chargé
  des deux. C'est le défaut d'HAProxy depuis la 3.3 (`balance random`) et le « least request » d'Envoy.

Sources : nginx.org (ngx_http_upstream_module) ; AWS Elastic Load Balancing ; HAProxy (tutoriel Backends, annonce
3.3 du 26/11/2025, discussion GitHub #3042) ; Envoy (Supported load balancers) — consultées le 17/12/2026.

Licence MIT — La Gazette Tech.
