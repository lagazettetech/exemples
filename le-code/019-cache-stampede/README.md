# Le Code #019 — Le cache expire à midi pile, la base tombe (JavaScript)

Vidéo : à venir.

La page d'accueil est en cache pour 60 secondes. À midi pile, l'entrée expire. Au même instant, **1 000 requêtes**
la demandent : toutes ratent le cache, et toutes lancent **la même requête lourde** en base. La base, que le cache
devait protéger, reçoit 1 000 fois le même travail (test 2). On appelle ça une **ruée sur le cache** (*cache
stampede*, *dog-piling*, *thundering herd*).

La parade : **une seule requête recalcule, les autres attendent son résultat**. En JavaScript, ce résultat est une
promesse ; il suffit de la garder, par clé, tant qu'elle est en vol.

```js
function unSeul(enVol, cle, f) {
  let p = enVol.get(cle);
  if (!p) {
    p = f().finally(() =>
      enVol.delete(cle));
    enVol.set(cle, p);
  }
  return p;
}
```

- Le premier qui rate le cache lance le calcul et range la **promesse** dans `enVol`. Les 999 suivants trouvent
  cette promesse et l'attendent : **1 requête en base au lieu de 1 000** (test 3).
- `finally` retire la promesse dès qu'elle est réglée, **succès ou échec**. Si la base échoue, les 1 000
  appelants reçoivent la même erreur, rien n'est mis en cache, et l'appel suivant réessaie (test 4).
- La clé compte : deux pages différentes = deux calculs, jamais mélangés (test 5).
- Pas de `await` entre la lecture de `enVol` et son écriture : JavaScript n'exécute qu'un fil à la fois, personne ne
  peut se glisser entre les deux. C'est ce qui rend ces 9 lignes sûres dans **un** processus Node.

## Allonger la durée du cache ?

Passer de 60 secondes à une heure rend la ruée **plus rare**, pas **plus petite**. Avec 10 lectures par seconde et
une requête en base qui dure 3 secondes, le cache naïf envoie **30 requêtes** à l'expiration, que le TTL soit de
60 s ou de 3 600 s (test 6) : toutes celles qui arrivent avant la fin du premier calcul. C'est l'exemple chiffré
de l'article de Vattani, Chierichetti et Lowenstein (VLDB 2015) : la taille de la ruée dépend du **débit** et de la
**durée du recalcul**. Et une heure de cache, c'est aussi une heure de données périmées.

## Mieux : recalculer un peu avant l'échéance, au hasard

Avec la promesse partagée, il reste un défaut : pendant les 3 secondes du recalcul, **30 lectures attendent**
(test 6). L'**expiration anticipée probabiliste** (XFetch, VLDB 2015) recalcule *avant* l'échéance : chaque lecture
tire au sort, et recalcule si

```
t − Δ · β · ln(u) ≥ expire        (u tiré dans ]0, 1], Δ = durée du dernier calcul, β = 1 par défaut)
```

Loin de l'échéance, c'est presque impossible ; tout près, presque sûr. Une lecture recalcule en avance avec une
probabilité `e^(−avance / (Δ·β))`. Le hasard est **injecté** dans les tests : ils sont déterministes (tests 7 et 8).

## Sortie de la démo (EXEMPLES)

`npm run demo` :

```
1. Entrée expirée, 1 000 appels simultanés sur la même clé
   cache naïf          : 1000 requêtes en base
   une promesse en vol : 1 requête en base

2. 10 lectures/s, chaque requête en base dure 3 s
   TTL   60 s : naïf 30 requêtes (de 60 s à 62,9 s) · une promesse en vol : 1 requête, 30 lectures attendent
   TTL 3600 s : naïf 30 requêtes (de 3600 s à 3602,9 s) · une promesse en vol : 1 requête, 30 lectures attendent
   → allonger le TTL ne réduit pas la ruée : elle revient, aussi grosse, à l'expiration suivante

3. La base échoue pendant le recalcul
   1 requête, 1000 appelants reçoivent « base indisponible » ; en cache : 0 entrée ; l'appel suivant réessaie

4. Expiration anticipée (XFetch, β = 1, recalcul Δ = 3 s) : probabilité qu'UNE lecture recalcule en avance
   20 s avant l'échéance : 0,1 %
   10 s avant l'échéance : 3,6 %
    5 s avant l'échéance : 18,9 %
    3 s avant l'échéance : 36,8 %
    1 s avant l'échéance : 71,7 %
   10 lectures/s de 30 s à 70 s, échéance à 60 s (4 graines) :
   graine  1 : 1 requête, lancée à 47,2 s (12,8 s avant), 2 lectures attendent (30 sans anticipation)
   graine  2 : 1 requête, lancée à 48,4 s (11,6 s avant), 3 lectures attendent (30 sans anticipation)
   graine  3 : 1 requête, lancée à 47,4 s (12,6 s avant), 2 lectures attendent (30 sans anticipation)
   graine 42 : 1 requête, lancée à 51,6 s (8,4 s avant), 3 lectures attendent (30 sans anticipation)

5. 10 serveurs derrière un répartiteur, chacun sa mémoire
   1 000 appels simultanés : 10 requêtes en base (une par serveur)
```

## Ce que ces 9 lignes ne règlent pas

- **Plusieurs serveurs.** `enVol` vit dans la mémoire d'**un** processus. Derrière un répartiteur, 10 serveurs =
  jusqu'à **10 requêtes** pour la même clé (test 9). Souvent acceptable (10, pas 1 000). Sinon : un **verrou
  partagé** (par exemple Redis `SET cle valeur NX EX secondes`, avec une durée maximale et le cas « le détenteur
  meurt pendant le calcul » à prévoir), ou un **recalcul en arrière-plan** qui rafraîchit l'entrée avant qu'elle
  n'expire.
- **Servir l'ancienne valeur pendant le recalcul** (« stale-while-revalidate », la *grace* de Varnish,
  `proxy_cache_use_stale updating` de nginx) évite même l'attente des 30 lectures, au prix de quelques secondes
  de données périmées.
- La `Map` `entrees` grossit avec le nombre de clés : en vrai, borner la taille du cache (LRU).
- Un calcul qui ne finit jamais bloque tous ses appelants : mettre un délai maximal (`AbortSignal.timeout`) dans
  `calculer`.

## Fichiers

- `cache.js` — `creerCacheNaif`, `creerCachePartage` (une promesse en vol par clé, option `beta` pour l'expiration
  anticipée), `unSeul` (l'extrait de la vidéo), `probaAnticipee`.
- `simulation.js` — une base simulée qui compte ses requêtes, un flux de lectures en temps simulé, un hasard à graine.
- `test.mjs` — 10 tests (`npm test`), dont le symptôme (test 2), la parade (test 3), l'erreur partagée (test 4),
  le TTL allongé (test 6), l'expiration anticipée déterministe (tests 7 et 8), la limite à plusieurs serveurs
  (test 9) et l'extrait de la vidéo exécuté tel quel (test 10).
- `demo.js` — la sortie ci-dessus.
- `extrait-video.txt` — les 9 lignes montrées à l'écran, identiques à `cache.js`.

Node 22 ou plus, aucune dépendance : `npm test`, `npm run demo`.

## Sources (consultées le 26/12/2026)

- A. Vattani, F. Chierichetti, K. Lowenstein, « Optimal Probabilistic Cache Stampede Prevention », *Proceedings of
  the VLDB Endowment* 8(8), 2015 — définition de la ruée, exemple « 10 accès/s × 3 s = 30 recalculs », verrou,
  recalcul externe, algorithme XFetch.
- nginx, module `ngx_http_proxy_module` — `proxy_cache_lock` (désactivé par défaut), `proxy_cache_use_stale
  updating`, `proxy_cache_background_update`.
- Varnish Cache, « Grace mode and keep » (users guide) — *request coalescing* : une requête vers le serveur
  d'origine, les autres en attente.
- Go, `golang.org/x/sync/singleflight` (v0.25.0) — une seule exécution en vol par clé, les doublons attendent et
  reçoivent le même résultat.
- R. Nishtala et al., « Scaling Memcache at Facebook », USENIX NSDI 2013 — les *leases* contre les *thundering herds*.
- Redis, commande `SET` (options `NX`, `EX`, motif de verrou simple).

Code écrit et testé par La Gazette Tech, licence MIT.
