# Le Code #015 — Ta liste met « Émilie » après « Zoé » (JavaScript)

La liste des invités du réveillon (exemple) : `["Zoé", "Émilie", "alice", "Bruno"]`. On appelle `invites.sort()` et on
obtient **`Bruno, Zoé, alice, Émilie`** : les minuscules après les majuscules, la lettre accentuée tout au bout.

Le mécanisme : sans fonction de comparaison, `sort()` convertit chaque élément en **chaîne**, puis compare les chaînes
**unité de code UTF-16 par unité de code** (spécification ECMAScript : `CompareArrayElements` puis `IsLessThan`).
Ce n'est pas un ordre alphabétique, c'est l'ordre des numéros :

| caractère | B | Z | a | z | É |
|---|---|---|---|---|---|
| numéro (UTF-16) | 66 | 90 | 97 | 122 | 201 |

Même cause, autres symptômes : `[10, 9, 1].sort()` donne `[1, 10, 9]` (« 10 » commence par « 1 »), et « Facture 10 »
passe avant « Facture 9 ».

La correction (`trierFr` dans `tri.js`) : comparer avec les règles d'une langue.

```js
const collatorFr = new Intl.Collator('fr', { numeric: true }); // créé une fois
liste.toSorted(collatorFr.compare); // alice, Bruno, Émilie, Facture 9, Facture 10, Zoé
```

- `numeric: true` lit les suites de chiffres comme des nombres (« 9 » avant « 10 ») ;
- pour une comparaison ponctuelle, `a.localeCompare(b, 'fr', { numeric: true })` donne le même résultat (il délègue à
  `Intl.Collator`) ; pour trier beaucoup de chaînes, MDN recommande de créer **un** `Intl.Collator` et de réutiliser
  sa fonction `compare` ;
- pour des **nombres**, pas besoin de langue : `(a, b) => a - b`.

## Lancer

```
npm test   # Node 20+ (toSorted), aucune dépendance — lance node --test (test.mjs)
```

## Ce que montrent les tests

1-2. le tri naïf de la liste d'exemple, et les numéros qui l'expliquent ;
3. le Collator `fr` (`numeric: true`) remet la liste dans l'ordre ;
4-5. `[10, 9, 1].sort()` → `[1, 10, 9]` ; « Facture 10 » / « Facture 9 » ;
6. `localeCompare(b, 'fr', { numeric: true })` donne le même ordre que le Collator ;
7. la limite : en suédois (`sv`), « ä » se range **après « z »** ; en français, avec « a » ;
8. `sort()` trie **sur place** (et renvoie le même tableau) ; `toSorted()` renvoie une copie ;
9. sans comparateur, les `undefined` vont à la fin ;
10. un « É » **décomposé** (forme NFD : « E » + accent combinant) vaut 69, pas 201, en tri naïf : le Collator, lui,
    range les deux formes au même endroit ;
11. `extrait-video.txt` est **lu et exécuté tel quel** (contexte `vm` vierge) : chaque commentaire `// …` doit être
    exactement le contenu de `invites` à cet endroit ; ≤ 10 lignes, ≤ 32 caractères par ligne.

## Limites

- **La langue décide de l'ordre** : fixez-la (`'fr'`) si tout le monde doit voir le même ordre. Sans locale
  (`new Intl.Collator()`), c'est celle du navigateur ou du système qui s'applique.
- Pour des **clés techniques** (identifiants, tri reproductible côté serveur), gardez une comparaison qui ne dépend pas
  de la langue ni de la version d'ICU : le tri par défaut (ordre des unités de code) fait ça.
- L'ordre exact d'un Collator vient des données ICU embarquées (Node : ICU complet par défaut). Une build de Node
  compilée sans ICU complet ne connaîtrait peut-être pas `fr` / `sv` (les tests 3 et 7 le vérifient).

Licence MIT — La Gazette Tech.
