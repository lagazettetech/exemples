# Le Code #013 — Ta date affiche la veille (JavaScript)

Un formulaire renvoie « 2026-12-17 ». Le code fait `new Date("2026-12-17")` puis l'affiche avec
`toLocaleDateString()` ou `getDate()`. À Paris : 17 décembre. À Montréal ou à Toronto : **16 décembre**.

Pourquoi — la spécification ECMAScript (section `Date.parse`) : quand la chaîne n'indique aucun fuseau,
« date-only forms are interpreted as a UTC time », alors que les formes date-heure sont lues en heure locale.

- `"2026-12-17"` (date seule) = **minuit UTC** = 19 h **la veille** à Montréal (UTC−5 en décembre) ;
- `"2026-12-17T00:00"` (date-heure sans fuseau) = minuit **heure locale** : un autre instant (test 4).

`getDate()` et `toLocaleDateString()` affichent ensuite cet instant dans le fuseau de la machine : le 16.
Le même code donne même le **31/12/2026** pour `"2027-01-01"` à Montréal (test 3). MDN appelle cette lecture en UTC
une erreur historique de la spécification, gardée pour ne pas casser le Web.

La correction (`lireDate` dans `date.js`) : une date de calendrier n'est pas un instant. On la construit en
**heure locale** à partir de ses morceaux, `new Date(a, m - 1, j)` (le mois commence à 0), et elle affiche 17
partout (test 6).

Variantes :
- garder simplement la chaîne `"2026-12-17"` tant qu'on n'a pas besoin de calculer ;
- si l'on a **déjà** un minuit UTC (une API renvoie `"2026-12-17"`), l'afficher avec
  `toLocaleDateString('fr-FR', { timeZone: 'UTC' })` (test 7) ;
- `Temporal.PlainDate.from("2026-12-17")` : une date sans heure ni fuseau. Disponible dans Chrome/Edge 144+,
  Firefox 139+ et Node 26+, **pas encore dans Safari** (MDN, décembre 2026) (test 8, ignoré si absent).

Piège miroir, côté Europe (test 5) : à Paris, une date construite en local puis passée à
`toISOString().slice(0, 10)` donne « 2026-12-16 » — `toISOString()` écrit toujours en UTC.

Limite : un rendez-vous à 14 h à Paris est un **instant**, pas une date de calendrier : on le stocke en UTC
(ou avec son décalage) plus son fuseau, et on ne le reconstruit pas en local.

```
npm test   # Node 18+, aucune dépendance ; lance test.mjs 3 fois :
           # TZ=America/Toronto, TZ=America/Montreal, TZ=Europe/Paris (macOS/Linux)
```

`extrait-video.txt` = le corps de `lireDate`, à l'identique, indentation comprise (vérifié par le test 9).

Licence MIT — La Gazette Tech.
