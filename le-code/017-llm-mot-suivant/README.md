# Le Code #017 — Toujours le mot le plus probable ? L'IA se met à radoter (JavaScript)

Vidéo : à venir.

Un modèle de langage ne choisit pas un mot : il donne une **note** (un « logit ») à chaque jeton possible, `softmax`
transforme ces notes en **probabilités** qui somment à 1, puis on **tire au sort** le suivant. Prendre à chaque fois
le plus probable (décodage **glouton**, température 0) semble le choix le plus « juste »… et la phrase se met à
tourner en rond : **« au bord de la maison de la maison de la maison… »**. Tirer dans **toute** la liste ne vaut pas
mieux : la longue traîne de mots improbables finit par sortir.

Les deux réglages qu'on trouve partout :
- la **température** divise les notes avant softmax : T < 1 durcit (le favori écrase tout), T > 1 aplatit (tout
  devient possible) ;
- le **top-p** (nucleus) ne garde que les mots les plus probables jusqu'à atteindre p (ex. 90 %), renormalise, puis
  tire.

```js
function softmax(notes, T) {
  const m = Math.max(...notes);
  const e = notes.map(n =>
    Math.exp((n - m) / T));
  const s = e.reduce((a, b) =>
    a + b);
  return e.map(x => x / s);
}
```

On soustrait la note max avant l'exponentielle : même résultat (le facteur s'annule en divisant par `s`), mais
`Math.exp(1000)` ne déborde plus en `Infinity` (test 1). Le tirage (`tirage` dans `modele.js`) retire chaque
probabilité d'un nombre au hasard dans [0, 1[ jusqu'à passer sous 0.

**Mini-modèle jouet, pas un LLM : le mécanisme de tirage est le même.** Ici, les notes viennent d'un comptage
bigramme (mot → mot suivant) sur `corpus.txt`, un court texte écrit pour l'occasion : note = ln(nombre de fois où
la paire apparaît), et ln(0,001) pour une paire jamais vue — comme un vrai modèle, il note tout le vocabulaire. Un
LLM calcule ses notes avec un réseau de neurones, sur des jetons (un mot peut en faire plusieurs), et regarde tout
le contexte, pas seulement le dernier mot.

## Sortie de la démo (EXEMPLE, mini-modèle, graine fixe)

`npm run demo` :

```
Corpus : 240 mots, vocabulaire : 112 mots. Paire jamais vue : note ln(0,001).

1. Glouton (température 0), départ « au » :
   au bord de la maison de la maison de la maison de la maison de …
   boucle : « de » revient au mot n° 6 (déjà vu au n° 3) → « de la maison » se répète tous les 3 mots, pour toujours.

2. Après « la » : 112 candidats (tout le vocabulaire). Les 5 premiers (compte dans le corpus, note = ln(compte)) :
   mot       compte   note   T = 0,2     T = 1     T = 2
   maison        12   2,48    99,4 %    36,3 %    15,8 %
   mer            4   1,39     0,4 %    12,1 %     9,1 %
   cuisine        3   1,10     0,1 %     9,1 %     7,9 %
   plage          3   1,10     0,1 %     9,1 %     7,9 %
   porte          2   0,69     0,0 %     6,0 %     6,5 %
   (107 autres)                0,0 %    27,5 %    52,7 %
   dont 99 jamais vus          0,0 %     0,3 %    14,3 %

3. T = 0,8 + top-p 0,9 (graine 7), départ « au » :
   au bord de ma grand-mère ressemble elle aussi à un phare quand la plage devient étroite les volets le vent entre dans la maison de

4. T = 2, sans top-p (graine 7), départ « au » :
   au bord de quand toit dort dans chanter de pierre tient il y l'hiver dort sur y blanche rebord blanche aussi la et la maison
```

Un bigramme ne voit que le dernier mot : dès qu'un mot revient en glouton, toute la suite se répète à l'identique.
Un vrai LLM voit tout le contexte, mais la recherche a constaté la même pente vers la répétition et le texte fade en
décodage glouton (Holtzman et al., « The Curious Case of Neural Text Degeneration », ICLR 2020).

## Lancer

```
npm test         # Node 22+, aucune dépendance — node --test (test.mjs)
npm run demo
```

## Ce que montrent les tests

1. `softmax` donne des probabilités qui somment à 1, et ne déborde pas sur des notes de 1000 ;
2. à T = 1, les notes ln(compte) redonnent les fréquences du corpus (« la maison » : 12 fois) ;
3. T très petit (0,01) : le favori dépasse 99,9999 %, le tirage rend toujours le choix glouton ;
4. T grand : distribution presque uniforme, et la part du favori baisse quand T monte ;
5. glouton : la phrase boucle (« de la maison ») en moins de 30 mots, et c'est vrai depuis n'importe quel mot de
   départ ;
6. à T = 1, sur 100 000 tirages à graine fixe, les fréquences collent aux probabilités (à 0,01 près) : « maison »
   sort environ 36 % du temps, pas 100 % ;
7. top-p 0,9 ne garde que le noyau (les plus probables, juste assez pour atteindre 0,9), met le reste à 0 et
   renormalise sans changer les rapports entre les mots gardés ;
8. top-p coupe la traîne : à T = 0,8 + top-p 0,9, aucun enchaînement jamais vu dans le corpus (50 graines) ; à T = 2
   sans top-p, plus d'un sur trois ;
9. même graine = même texte (générateur mulberry32) ;
10. `extrait-video.txt` se retrouve mot pour mot dans `modele.js`, est exécuté tel quel (contexte `vm` vierge) et
    donne les mêmes probabilités ; ≤ 10 lignes, ≤ 32 caractères par ligne.

## Limites

- **La température ne rend pas le modèle plus « intelligent »**, seulement plus ou moins prévisible : les notes ne
  changent pas, seule leur mise en forme change.
- **Température 0 ne garantit pas la même réponse** sur un vrai service : les calculs en parallèle ne donnent pas
  exactement les mêmes notes selon le lot de requêtes. Ici, en JavaScript sur une seule machine, si.
- Les chiffres dépendent du corpus et de la note donnée aux paires jamais vues (ln(0,001)) : ce sont des ordres de
  grandeur pour voir le mécanisme, pas des mesures sur un vrai modèle.

Licence MIT — La Gazette Tech.
