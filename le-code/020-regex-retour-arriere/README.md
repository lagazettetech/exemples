# Le Code #020 — La regex qui fige le serveur (JavaScript)

Vidéo : à venir.

Tu valides un champ avec une regex. Quelqu'un y colle une trentaine de « a » suivis d'un « ! », et ton serveur Node
ne répond plus à **personne** pendant plusieurs secondes. Pas de boucle infinie, pas de bug : la regex cherche.

Le motif `/^(a+)+$/` met un quantificateur dans un quantificateur. Une suite de n « a » peut alors être découpée de
2^(n-1) façons (« aaa » = « aaa », « a|aa », « aa|a », « a|a|a »). Le moteur de JavaScript avance par essais et
revient en arrière quand un chemin échoue (*backtracking*). Si la chaîne finit par « ! », **aucun** découpage ne
marche, et il les essaie tous avant de répondre « non ». Chaque « a » en plus **double** le travail : c'est le
**retour arrière catastrophique**, et l'attaque s'appelle **ReDoS** (*Regular expression Denial of Service*).

Le correctif : un motif où chaque caractère n'a **qu'un seul chemin**, et une **longueur maximale** vérifiée
avant de lancer la regex.

```js
// ambigu : 2^(n-1) découpages
const lent = /^(a+)+$/;
// un seul chemin par caractère
const sur = /^a+$/;

const MAX = 254;
const valide = (texte, re) =>
  texte.length <= MAX &&
  re.test(texte);
```

- `/^a+$/` accepte exactement les mêmes chaînes que `/^(a+)+$/` (test 5), mais sur « aaa…a! » il n'y a qu'une
  façon de lire les « a » : 100 000 caractères en **0,16 ms** (test 1).
- `valide` regarde la longueur **avant** la regex : au-delà de `MAX`, la regex n'est même pas lancée (test 6).

## Un cas plus réaliste : la validation d'e-mail

Personne n'écrit `(a+)+` exprès. Mais on écrit vite ceci, « des morceaux, chacun suivi peut-être d'un séparateur,
puis un dernier morceau » :

```js
const emailLent = /^([a-z0-9]+[._-]?)*[a-z0-9]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
```

Le séparateur est **facultatif** : « jeanmartin » se découpe en « jean » + « martin », « j » + « eanmartin »… On
retrouve `(a+)+`. Le correctif rend le séparateur **obligatoire** au début de chaque groupe :

```js
const emailSur = /^[a-z0-9]+([._-][a-z0-9]+)*@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
```

Un caractère alphanumérique ne peut appartenir qu'au morceau en cours ; un séparateur ouvre forcément le groupe
suivant. Même langage (test 5 : plus de 300 000 chaînes courtes comparées une à une, plus des adresses réalistes),
un seul découpage. Le domaine était déjà sans danger : le point y est obligatoire entre deux morceaux.

Ce motif n'est pas un validateur d'e-mail complet (la norme accepte bien plus de caractères) : il sert à montrer
l'ambiguïté et sa correction. Pour une vraie inscription, le seul test fiable reste un e-mail de confirmation.

## Mesures (EXEMPLE : Node v22.23.5, Mac Apple Silicon, 28/12/2026)

`node mesure.js` — « a » répété n fois puis « ! », une mesure par ligne :

| n | `/^(a+)+$/` | rapport | `emailLent` | rapport |
|---|---|---|---|---|
| 20 | 6,3 ms | | 2,3 ms | |
| 21 | 13 ms | ×2,0 | 4,5 ms | ×2,0 |
| 22 | 25 ms | ×2,0 | 8,9 ms | ×2,0 |
| 23 | 51 ms | ×2,0 | 17 ms | ×2,0 |
| 24 | 101 ms | ×2,0 | 35 ms | ×2,0 |
| 25 | 205 ms | ×2,0 | 75 ms | ×2,2 |
| 26 | 410 ms | ×2,0 | 141 ms | ×1,9 |
| 27 | 815 ms | ×2,0 | 277 ms | ×2,0 |
| 28 | **1 621 ms** | ×2,0 | 559 ms | ×2,0 |

En prolongeant ce doublement (non mesuré) : 30 « a » ≈ 6 s, 35 ≈ 3 min, 40 ≈ 1,8 h.
Mesuré en plus sur `emailLent` : 29 « a » + « ! » = 1 109 ms ; **30 « a » + « ! » = 2 225 ms**.

Motifs corrigés sur 100 001 caractères : `/^a+$/` 0,16 ms ; `emailSur` 0,45 ms (et 0,66 ms sur « a.a.a.…! »).

## Pourquoi tout le monde attend

Node exécute ton JavaScript sur **un seul fil**. Tant que `re.test()` cherche, la boucle d'événements ne tourne
pas : aucune autre requête n'est servie, aucun minuteur ne se déclenche. Dans `mesure.js`, un `setTimeout(…, 0)`
programmé juste avant la regex (25 « a » + « ! ») ne s'exécute qu'après **202 ms**, quand elle a fini (test 3).

Le mauvais réflexe : entourer la vérification d'un délai d'expiration (`Promise.race` avec un `setTimeout` de
10 ms). Le délai ne peut **jamais** se déclencher pendant la regex : le code synchrone ne rend pas la main, et
`async` n'y change rien. La regex va au bout et donne sa réponse bien après les 10 ms (test 4).

## Lancer

```
node --test       # Node 22+, aucune dépendance (test.mjs), environ 1 s
node mesure.js    # le tableau ci-dessus, environ 5 s
```

(ou `npm test` et `npm run mesure`)

## Ce que montrent les tests

1. motifs corrigés : 100 000 caractères en moins de 50 ms (attaque « aaa…! », « a.a.…! », domaine géant) ;
2. le symptôme : motif ambigu, 4 caractères de plus → plus de **5 fois** plus long (en théorie ×16 ; seuil
   prudent pour absorber le bruit de mesure), pour `/^(a+)+$/` comme pour `emailLent` ;
3. boucle d'événements bloquée : un `setTimeout(0)` programmé avant la regex ne passe qu'après elle, avec un
   retard au moins égal à la durée de la regex ;
4. un délai d'expiration de 10 ms autour de la regex ne la coupe pas ;
5. motifs corrigés et ambigus donnent les mêmes réponses : toutes les chaînes de « a »/« b » jusqu'à 12
   caractères, toutes les chaînes sur `aB0.-_@!` jusqu'à 6 caractères, et des adresses réalistes ;
6. garde de longueur : au-delà de `MAX`, la regex n'est jamais appelée ; une adresse de 255 caractères que le
   motif accepterait est refusée ;
7. la limite : la garde ne sauve pas un motif ambigu (23 caractères passent la garde, le doublement reste) ;
8. `extrait-video.txt` se retrouve mot pour mot dans `motifs.js`, est exécuté tel quel (contexte `vm` vierge) et
   donne les mêmes réponses ; ≤ 10 lignes, ≤ 32 caractères par ligne.

## Limites

- **La garde de longueur réduit le pire cas, elle ne le supprime pas.** Avec `MAX = 254`, une adresse de 30
  caractères passe : sur `emailLent`, elle coûte encore environ 2 s (2 225 ms mesurées à 30 « a » + « ! »). La garde protège un motif **sans**
  ambiguïté (dont le coût grandit avec la longueur) ; elle ne répare pas un motif ambigu (test 7).
- **Tous les quantificateurs imbriqués ne sont pas lents** : la doc de Node le dit, V8 en traite certains vite.
  À l'inverse, une alternance qui se chevauche (`(a|a)*`) peut l'être sans imbrication visible. Le bon test :
  « ce caractère peut-il être lu de deux façons ? ».
- **Des moteurs garantissent un temps linéaire**, mais n'acceptent pas tout. RE2 (Google, `node-re2` côté Node)
  refuse les références arrière (`\1`) et les assertions avant/arrière (`(?=…)`, `(?<=…)`). V8 a un moteur
  sans retour arrière, **expérimental**, derrière les options `--enable-experimental-regexp-engine` (drapeau
  `/l`) et `--enable-experimental-regexp-engine-on-excessive-backtracks`, avec les mêmes exclusions.
- Les temps du tableau dépendent de la machine et de la version de Node ; le **doublement**, lui, se retrouve
  partout où le moteur revient en arrière.

## Fichiers

- `motifs.js` — `lent`, `sur`, `MAX`, `valide` (l'extrait de la vidéo), `emailLent`, `emailSur`, `valideEmail`.
- `mesure.js` — le tableau ci-dessus.
- `test.mjs` — 8 tests (`node --test`).
- `extrait-video.txt` — les 9 lignes montrées à l'écran, identiques à `motifs.js`.

## Sources (consultées le 28/12/2026)

- Node.js, « Don't Block the Event Loop (or the Worker Pool) », section « REDOS » —
  https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop
- OWASP, « Regular expression Denial of Service - ReDoS » —
  https://owasp.org/www-community/attacks/Regular_expression_Denial_of_Service_-_ReDoS
- M. Bidlingmaier, « An additional non-backtracking RegExp engine », blog V8, 11/01/2021 —
  https://v8.dev/blog/non-backtracking-regexp
- Google RE2, « Syntax » (constructions non prises en charge) — https://github.com/google/re2/wiki/Syntax
- RFC 5321, « Simple Mail Transfer Protocol », § 4.5.3.1.3 (longueur du chemin) —
  https://www.rfc-editor.org/rfc/rfc5321#section-4.5.3.1.3

Code écrit et testé par La Gazette Tech, licence MIT.
