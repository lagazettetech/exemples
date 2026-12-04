# Le Code #012 — Deux lectures, deux soldes, dans la même transaction (JavaScript, PostgreSQL)

Un relevé de compte affiche « solde : 100 € » et, juste en dessous, « opérations : 130 € ». Une fois sur mille,
impossible à reproduire en local. Pourtant, le calcul est fait dans **une** transaction.

**Le problème : BEGIN ne fige rien.** Le relevé fait deux lectures : le solde du compte, puis la somme de ses
opérations. Dans ce modèle, les deux sont toujours égaux (un virement modifie le solde et ajoute l'opération dans la
même transaction). Mais au niveau par défaut de PostgreSQL, **Read Committed**, chaque **requête** voit les données
validées au moment où **elle** démarre. Si un virement de 30 € est validé (COMMIT) par une autre connexion entre les
deux lectures, la première a vu 100 €, la seconde 130 € (test 1). La base, elle, est cohérente (130 € / 130 €) :
c'est la lecture qui ne l'est pas. On n'écrit rien, on lit deux fois, et le relevé est faux.

**La solution : une seule photo pour toute la transaction.** `BEGIN ISOLATION LEVEL REPEATABLE READ` : la première
requête prend un instantané (« snapshot ») de la base, et **toutes** les lectures de la transaction le voient. Même
entrelacement : 100 € / 100 €, le relevé tombe juste, avec les valeurs d'avant le virement ; la transaction suivante
voit 130 € / 130 € (test 2).

```js
await db.query(`BEGIN ISOLATION
  LEVEL REPEATABLE READ`);
const solde = await db.query(`
  SELECT solde FROM comptes
  WHERE id = $1`, [id]);
const somme = await db.query(`
  SELECT sum(montant)
  FROM operations
  WHERE compte_id = $1`, [id]);
await db.query('COMMIT');
```

Un détail (test 3) : la photo est prise à la **première requête**, pas au `BEGIN`. Un virement validé entre le
`BEGIN` et le premier `SELECT` est donc visible (130 € / 130 €). Autre solution, quand c'est possible : **une seule
requête** qui lit le solde et la somme d'un coup (une requête voit toujours une seule photo, même en Read Committed).

**Le compromis : savoir réessayer.** En Repeatable Read, si la transaction **écrit** une ligne qu'une autre a modifiée
et validée après son instantané, PostgreSQL refuse : erreur **40001**, « could not serialize access due to concurrent
update » (test 4 : A lit le compte, B y fait arriver le virement, A veut débiter 10 € → refusé, rien n'est écrit). Ce
n'est pas un bug : la transaction doit être **rejouée en entier**, relecture comprise. `avecReessai(fn, essais)`
rejoue sur le code `40001`, et seulement lui (test 5 : essai 1 → 40001, essai 2 → réussi, 100 + 30 − 10 = 120 €).
Et Repeatable Read n'empêche pas toutes les anomalies (le « write skew », deux transactions qui lisent puis écrivent
des lignes différentes) : pour ça, il y a `SERIALIZABLE`, avec le même réflexe de réessai.

Les montants sont un **exemple** (100 €, 500 €, virement de 30 €). L'entrelacement est forcé dans le test, sans
`sleep` : `glisserApres(db, motif, action)` enveloppe la connexion A et valide le virement de B juste après une
requête précise de A (le 1er `SELECT`, ou le `BEGIN`). Même résultat à chaque exécution. Une transaction doit rester
sur **une** connexion : avec un `pg.Pool`, prends un client (`pool.connect()`), puis `release()`.

```
npm install && npm test   # Node 18+ ; PostgreSQL réel via embedded-postgres (binaires téléchargés par npm)
```

Fichiers : `schema.sql` (comptes, opérations), `releve.js` (relevé naïf, relevé Repeatable Read, virement, retrait,
`avecReessai`, crochet de test `glisserApres`), `test.mjs` (6 tests, deux connexions `pg` réelles : A = relevé,
B = virement), `extrait-video.txt` (l'extrait de la vidéo, présent à l'identique dans `releve.js`, vérifié par le test 6).

Sources (consultées le 04/12/2026, documentation PostgreSQL courante) :
- « Transaction Isolation » (13.2.1 Read Committed, 13.2.2 Repeatable Read : instantané pris au début de la première
  instruction hors contrôle de transaction) — https://www.postgresql.org/docs/current/transaction-iso.html
- « Serialization Failure Handling » (réessayer toute la transaction) — https://www.postgresql.org/docs/current/mvcc-serialization-failure-handling.html
- « PostgreSQL Error Codes » (40001 serialization_failure) — https://www.postgresql.org/docs/current/errcodes-appendix.html
- node-postgres, « Transactions » (une transaction sur un seul client) — https://node-postgres.com/features/transactions

Licence MIT — La Gazette Tech.
