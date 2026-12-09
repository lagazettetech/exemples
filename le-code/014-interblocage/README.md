# Le Code #014 — Deux virements croisés : l'interblocage (JavaScript, PostgreSQL)

Deux virements partent au même instant : A → B et B → A. L'un passe. L'autre échoue avec `deadlock detected`, au bout
d'une seconde environ, et un des deux virements n'a jamais eu lieu. Personne n'a écrit `LOCK` nulle part.

**Le problème : un cycle de verrous.** Un `UPDATE` verrouille la ligne qu'il modifie, et ce verrou est gardé
**jusqu'à la fin de la transaction** (COMMIT ou ROLLBACK). Un virement « débit puis crédit » verrouille donc d'abord son
compte de départ, puis son compte d'arrivée. A → B verrouille A puis B ; B → A verrouille B puis A. Si les deux ont
leur première ligne avant que l'un ait pris la seconde, chacun attend l'autre : **attente circulaire**, un interblocage
(deadlock). Un `UPDATE` suffit, aucun verrouillage explicite n'est nécessaire.

**Le mécanisme : PostgreSQL le détecte et en annule un.** Après `deadlock_timeout` (1 s par défaut), PostgreSQL
**cherche** un cycle (ce n'est pas un délai d'expiration : sans cycle, l'attente continue). S'il en trouve un, il annule
**une** des transactions, **laquelle est difficile à prévoir**, avec le code SQLSTATE **`40P01`** (`deadlock_detected`,
message `deadlock detected`). La transaction annulée est entièrement défaite, son débit compris ; l'autre va au bout (test a :
un virement manque, la somme totale reste juste). Avec `pg`, le code est dans `err.code`. Après l'erreur, la transaction
est en échec : il faut faire `ROLLBACK` avant de rejouer.

**Le correctif : toujours verrouiller dans le même ordre.** Avant d'écrire, on verrouille **les deux comptes par id
croissant** :

```js
await db.query('BEGIN');
await db.query(`
  SELECT id FROM comptes
  WHERE id IN ($1, $2)
  ORDER BY id FOR UPDATE`,
  [de, vers]);
```

Pour `SELECT … ORDER BY … FOR UPDATE`, la documentation précise que le tri est appliqué en premier, puis que la commande
peut bloquer en verrouillant les lignes ; elle ajoute que l'`ORDER BY` peut empêcher l'interblocage avec d'autres
mises à jour **si elles utilisent le même ordre**. Les deux virements croisés demandent donc les verrous dans le même
ordre (1 puis 2) : le second **attend** que le premier ait fini, au lieu de s'entrelacer. Aucune erreur, les deux
passent (test b). Trie sur la clé primaire, jamais modifiée.

**La limite : l'ordre évite ce cycle-là, pas tous les interblocages.** Un autre chemin de code qui verrouille dans un
autre ordre, d'autres tables, des clés étrangères ou des déclencheurs peuvent encore en créer. La documentation
recommande l'ordre cohérent **et** de réessayer les transactions annulées. Le réessai doit être **borné** et rejouer
**toute** la transaction (PostgreSQL ne réessaie pas tout seul) :

```js
for (let n = 1; ; n++) {
  try { return await fn(n); }
  catch (e) {
    if (e.code !== '40P01'
      || n >= essais) throw e;
  }
}
```

Test c : essai 1 → `40P01` (simulé), essai 2 → réussi, le compte n'est débité qu'une fois ; toute autre erreur est
relancée sans réessai. Test c bis : même chose quand le `40P01` tombe sur le `SELECT … FOR UPDATE` lui-même. C'est pour
ce cas que `BEGIN` et le verrouillage sont **dans** le `try` de `virement` : un `40P01` laisse la transaction avortée,
et sans `ROLLBACK` l'essai suivant serait refusé (`25P02`, « current transaction is aborted »).

Entre deux virements, l'ordre fixe n'ajoute pas d'attente : deux virements sur les mêmes comptes se seraient attendus de toute façon. Il
transforme un échec (le cercle) en attente (une file). Les lectures simples ne sont pas bloquées.

Les montants (100 €, 10 €, 25 €) sont un **exemple**. L'entrelacement est forcé sans `sleep` : un point de rendez-vous
retient chaque virement après sa première écriture jusqu'à ce que l'autre ait aussi la sienne. Le cycle se produit à
chaque exécution ; en revanche **quel** virement est annulé n'est pas prévisible, et le test n'en fait pas une règle.

```
npm install && npm test   # Node 18+ ; PostgreSQL réel via embedded-postgres (binaires téléchargés par npm)
```

Fichiers : `schema.sql` (comptes), `virement.mjs` (virement naïf, virement ordonné, `avecReessai`), `test.mjs`
(5 tests, trois connexions `pg` réelles), `extrait-video.txt` et `extrait-reessai.txt` (les extraits de la vidéo,
présents à l'identique dans `virement.mjs`, entre les repères `<extrait-…>`, vérifiés par le test d).

Sources (consultées le 09/12/2026, documentation PostgreSQL courante) :
- « Explicit Locking », 13.3.4 Deadlocks (exemple de virements croisés, ordre cohérent, réessai) — https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-DEADLOCKS
- « SELECT », The Locking Clause (`ORDER BY` appliqué avant le verrouillage) — https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE
- « UPDATE », Notes (l'`ORDER BY` peut empêcher l'interblocage) — https://www.postgresql.org/docs/current/sql-update.html
- « Lock Management », `deadlock_timeout` — https://www.postgresql.org/docs/current/runtime-config-locks.html
- « PostgreSQL Error Codes » (40P01 deadlock_detected) — https://www.postgresql.org/docs/current/errcodes-appendix.html
- « Serialization Failure Handling » (réessayer toute la transaction) — https://www.postgresql.org/docs/current/mvcc-serialization-failure-handling.html
- node-postgres, « Transactions » (une transaction sur un seul client) — https://node-postgres.com/features/transactions

Licence MIT — La Gazette Tech.
