# Le Code #011 — Ta page ralentit au fil des minutes : l'écouteur jamais retiré (JavaScript)

Une appli monopage : tu ouvres un panneau, tu le fermes, tu le rouvres… À chaque ouverture, le panneau fait
`window.addEventListener('resize', …)` (et `'scroll'`). À la fermeture, rien. Le panneau disparaît de l'écran,
mais `window`, elle, ne disparaît jamais.

Le mécanisme — une chaîne de références :

```
window → écouteur (une fonction fléchée) → sa fermeture → etat du panneau → ses données
```

Le ramasse-miettes ne libère que ce qui n'est plus atteignable. Ici, tout reste atteignable depuis `window`.
Après 50 ouvertures, un seul redimensionnement déclenche **50** écouteurs (test 1), et les données de chaque
panneau fermé restent en mémoire (test 7). Avec 1 Mo de données par panneau, 200 ouvertures/fermetures laissent
**+200 Mo** sur le tas en naïf, contre **+1 Mo** avec la correction (test 8, « Exemple »).

Le faux correctif (`monterFauxCorrectif`) : au démontage,
`win.removeEventListener('resize', () => redessiner(etat))`. Cette fonction fléchée est **nouvelle** : ce n'est pas
la même référence que celle ajoutée au montage, donc `removeEventListener` ne trouve rien et ne retire rien
(toujours 50 écouteurs, test 2).

La correction (`monterAvecSignal` dans `ecouteur.js`) :
- un `AbortController` **par montage** ;
- `{ signal }` passé à **chaque** `addEventListener` ;
- au démontage, `ctrl.abort()` retire tous les écouteurs de ce montage d'un coup (tests 3, 5 et 6).

Équivalent sans signal : garder la référence de chaque fonction (`const f = () => …`) et appeler
`removeEventListener(type, f)` avec **la même** `f`. Le signal évite d'oublier un écouteur quand il y en a plusieurs.

Quand l'utiliser : dès qu'un composant écoute une cible qui **vit plus longtemps que lui** — `window`, `document`,
un bus d'événements, un store. Un écouteur posé sur l'élément du composant lui-même n'est pas le problème : il part
avec l'élément.

Limites :
- les timers (`setInterval`, `setTimeout` récurrent) et les abonnements (store, WebSocket, `observer.observe`) se
  nettoient aussi au démontage — `abort()` ne les arrête pas tout seul (sauf si tu leur passes le même signal, quand
  l'API l'accepte, comme `fetch`) ;
- un même `AbortController` ne sert qu'une fois : une fois annulé, ses `addEventListener` sont ignorés (test 6).
  Il en faut un **nouveau à chaque montage** ;
- pour repérer la fuite : DevTools, onglet Elements → Event Listeners sur `window` (le nombre grimpe à chaque
  ouverture), ou un instantané de la mémoire (nœuds « Detached »). Node prévient aussi tout seul au-delà de
  10 écouteurs du même type : `MaxListenersExceededWarning: Possible EventTarget memory leak detected`.

Notes sur les tests (sous Node, `win` = un `EventTarget` natif qui joue `window`) :
- le nombre d'écouteurs est compté avec `getEventListeners` de `node:events` ;
- le test du ramasse-miettes (WeakRef + `node --expose-gc`) est déterministe : 10 exécutions sur 10 identiques avant
  publication. Particularité de Node : la cible garde une référence vers le **dernier** écouteur ajouté avec un
  signal, jusqu'au prochain ajout (d'où le +1 Mo de l'Exemple, et un panneau laissé ouvert dans le test 7).
  C'est borné à un seul écouteur : pas une fuite ;
- les mesures de mémoire de l'Exemple sont affichées, et vérifiées avec une marge large (naïf > 150 Mo,
  signal < 20 Mo).

```
npm test   # Node 18+, aucune dépendance (lance node --expose-gc test.mjs)
```

`extrait-video.txt` = le corps de `monterAvecSignal`, à l'identique, indentation comprise (vérifié par le test 9).

Licence MIT — La Gazette Tech.
