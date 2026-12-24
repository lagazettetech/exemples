# Le Code #018 — Ton API répond 429 : le seau à jetons (JavaScript)

Vidéo : à venir.

Ta limite dit **100 requêtes par minute**. Ton serveur vient d'en accepter **200 en une seconde**. Personne n'a
contourné quoi que ce soit : c'est la **fenêtre fixe** qui le permet. Le compteur est remis à zéro à chaque minute
pile ; 100 requêtes juste avant, 100 juste après, et les deux paquets passent (test 3).

Le **seau à jetons** sépare deux réglages que la fenêtre fixe mélange :
- la **capacité** : la rafale que tu acceptes d'un coup (ici 20 jetons) ;
- la **recharge** : le débit moyen (100 par minute, soit un jeton toutes les 0,6 s).

Chaque requête prend un jeton. Seau vide : **429 Too Many Requests**, avec un en-tête `Retry-After` qui dit dans
combien de secondes un jeton sera revenu.

```js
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
```

- Pas de minuterie qui ajoute des jetons : on **rattrape** la recharge à chaque requête, d'après le temps écoulé,
  sans dépasser la capacité. Un seau = deux nombres (jetons, dernier instant).
- `0` = la requête passe. Sinon, le nombre renvoyé va dans `Retry-After`.
- `Math.ceil`, pas `Math.round` ni `Math.floor` : `Retry-After` est un **nombre entier de secondes** (RFC 9110
  §10.2.3). S'il manque 0,6 s de recharge, `Math.floor` dirait « 0 » et le client qui obéit serait refusé de
  nouveau (test 6).
- `t` en secondes, d'une **horloge monotone** (`performance.now() / 1000`), pas `Date.now()` : l'heure système
  peut reculer (synchronisation NTP), et un `t` qui recule retirerait des jetons.

## Sortie de la démo (EXEMPLE : 100 requêtes par minute)

`npm run demo` :

```
1. 200 requêtes, une toutes les 5 ms, de 59,5 s à 60,495 s (limite : 100 par minute)
   fenêtre fixe          : 200 acceptées (100 avant la minute pile, 100 après) — max sur 1 s glissante : 200
   seau  20 jetons, 100/min : 21 acceptées
   seau 100 jetons, 100/min : 101 acceptées

2. Retry-After renvoyé au premier refus
   fenêtre fixe (10 req/s) : refusé à 10 s → « Retry-After: 50 » ; les 500 refusés ont tous rendez-vous à la seconde 60
   seau vide : il manque 0,6 s de recharge → « Retry-After: 1 » (Math.ceil ; Math.floor dirait 0 et le client serait refusé à nouveau)

3. 10 requêtes/s pendant 3 minutes, seau 20 jetons, 100/min
   max sur  1 s glissantes : 10 (borne : 20 + 1,7)
   max sur 10 s glissantes : 36 (borne : 20 + 16,7)
   max sur 60 s glissantes : 119 (borne : 20 + 100,0)
```

## Ce que le seau ne règle pas

- **Il ne promet pas « jamais plus de 100 sur une minute glissante »**. Sa vraie garantie : sur toute durée *d*,
  au plus `capacité + recharge × d` (test 5). Avec 20 jetons et 100/min, c'est 120 sur une minute. Il faut le
  savoir quand on règle la capacité : trop petite, une page qui charge 30 ressources d'un coup prend des 429 ;
  trop grande, on retrouve la rafale de la fenêtre fixe (seau de 100 : 101 requêtes en une seconde, test 4).
- **Un seau par processus ne suffit pas à plusieurs**. `serveur.js` garde ses seaux dans une `Map` en mémoire :
  avec 3 instances derrière un répartiteur, chacune a son seau, et le client obtient 3 fois la capacité (test 9).
  Il faut un compteur partagé (Redis, par exemple) avec une mise à jour atomique.
- La `Map` grossit avec le nombre de clients : en vrai, purger les seaux pleins et inactifs (un seau plein et un
  seau absent, c'est pareil).
- La fenêtre fixe a deux défauts liés : le pic à la minute pile, et un `Retry-After` qui donne **le même
  rendez-vous** à tous les refusés, la minute pile (test 7). Côté client, ajoute du hasard à l'attente (voir
  [le Code #004](../004-retry-after-jitter/)).

## Fichiers

- `seau.js` — `creerSeau`, `attente` (le seau, l'extrait de la vidéo), `creerFenetre`, `attenteFenetre` (la
  fenêtre fixe), et des aides pour rejouer des instants et mesurer le pic sur une durée glissante.
- `serveur.js` — un serveur `node:http` qui applique un seau par client et répond `429` + `Retry-After`.
- `test.mjs` — 10 tests (`npm test`), dont le symptôme (test 3), la borne du seau (test 5), l'arrondi de
  `Retry-After` (test 6), un vrai aller-retour HTTP (test 8) et l'extrait de la vidéo exécuté tel quel (test 10).
- `demo.js` — la sortie ci-dessus.
- `extrait-video.txt` — les 10 lignes montrées à l'écran, identiques à `seau.js`.

Node 22 ou plus, aucune dépendance : `npm test`, `npm run demo`.

## Sources

- RFC 6585 §4 (avril 2012) — code 429 Too Many Requests, `Retry-After` facultatif.
- RFC 9110 §10.2.3 (juin 2022) — `Retry-After` : une date HTTP ou un nombre entier de secondes.
- AWS, « Throttle requests to your REST APIs » et « Amazon API Gateway quotas » — algorithme du seau à jetons,
  « throttling rate » = recharge, « throttling burst » = capacité.
- Stripe, « Scaling your API with rate limiters » (30/03/2017) — seau à jetons par utilisateur, dans Redis.
- nginx, module `ngx_http_limit_req_module` — méthode du « leaky bucket », refus par défaut en `503`
  (`limit_req_status`).
- Cloudflare, « How we built rate limiting capable of scaling to millions of domains » (07/06/2017) — le compteur
  remis à zéro à chaque période laisse passer des pics.

Code écrit et testé par La Gazette Tech, licence MIT.
