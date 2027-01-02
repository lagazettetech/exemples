# Le Code #022 — Tu publies, tu recharges : ton post a disparu (JavaScript)

Vidéo : à venir.

Tu publies un post, la page se recharge… et il n'y est pas. Rien n'est perdu : ta lecture est partie sur une
**copie** de la base qui n'avait pas encore reçu l'écriture. La copie rejoue ce que fait la principale, avec un
peu de **retard**.

**Tout est simulé en mémoire** : une `Principale` (un journal d'écritures numérotées, le numéro = la *version*),
une `Copie` qui rejoue ce journal avec un retard réglable, et un routeur de lectures. L'horloge est contrôlée
(`creerHorloge`) : le temps n'avance que quand le test le demande, donc aucun test n'attend pour de vrai.
Les durées (800 ms, 3 000 ms…) sont des valeurs d'exemple, pas une mesure.

## Le repère de session

À chaque écriture, la principale renvoie sa version. On la garde dans la session de l'utilisateur
(`session.version`). À la lecture, le routeur compare :

```js
// repère de session
function lire(id, session) {
  if (copie.version
      >= session.version) {
    return copie.lire(id);
  }
  return principale.lire(id);
}
```

- la copie a rejoué au moins ma dernière écriture : elle peut répondre ;
- sinon, la principale répond.

Un utilisateur qui n'a rien écrit a `session.version = 0` : la copie est toujours assez à jour pour lui.

## Ce que montrent les tests

`npm test` (ou `node --test`), Node 22+, aucune dépendance, 5 tests :

1. **la panne** : écrire sur la principale puis lire sur la copie → introuvable ; quand le retard est écoulé →
   trouvé ;
2. **« attendre N ms » échoue** quand le retard dépasse N (et il faut connaître le retard d'avance) ;
3. **avec repère** : la lecture juste après l'écriture est servie par la principale et trouve le post ; une fois
   la copie à jour, elle est servie par la copie ;
4. **un autre utilisateur sans repère** lit la copie : 100 lectures, 0 sur la principale ;
5. `extrait-video.txt` se retrouve à l'identique dans `replica.js` et est exécuté tel quel ; ≤ 10 lignes,
   ≤ 32 caractères par ligne.

## Lancer

```sh
npm test        # les 5 tests
node demo.mjs   # les lignes de l'exemple
```

## Limites

- **Ça ne garantit que tes propres écritures.** Tu retrouves ton post ; un autre utilisateur, lui, peut ne pas
  le voir encore pendant le retard (test 4). Ce n'est pas une cohérence globale.
- **La principale prend de la charge.** Juste après chaque écriture, les lectures de cet utilisateur vont sur la
  principale, tant que la copie n'a pas rattrapé. Beaucoup d'écritures = beaucoup de lectures sur la principale.
- **Le repère est à faire suivre.** Il doit voyager avec l'utilisateur (cookie, jeton, en-tête) jusqu'au routeur,
  sur tous ses appareils et tous ses serveurs. S'il se perd en route, on retombe sur la panne.
- **Ici, une seule copie et un seul retard.** Avec plusieurs copies, il faut connaître la version de chacune.
- La simulation n'est pas une vraie base : la réplication réelle a ses propres réglages et ses propres
  mesures.

## Fichiers

- `replica.js` — `Principale`, `Copie`, `creerHorloge`, `creerSession`, `publier`, `creerRouteur` (l'extrait de la
  vidéo), `creerRouteurNaif` (toujours la copie), `lireApresAttente`.
- `test.mjs` — 5 tests (`node --test`).
- `demo.mjs` — les lignes montrées à l'écran comme « Exemple ».
- `extrait-video.txt` — les 8 lignes montrées à l'écran, identiques à `replica.js`.

Code écrit et testé par La Gazette Tech, licence MIT.
