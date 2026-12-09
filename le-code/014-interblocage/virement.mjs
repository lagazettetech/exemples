// Le Code #014 — Deux virements croisés : l'interblocage (JavaScript + PostgreSQL)
// A → B et B → A au même instant. Chaque virement débite, puis crédite : il verrouille donc d'abord SA ligne
// de départ, puis celle d'arrivée. Pour A → B : A puis B. Pour B → A : B puis A. Chacun tient une ligne
// (verrou gardé jusqu'au COMMIT) et attend celle de l'autre : attente circulaire. Après `deadlock_timeout`
// (1 s par défaut, c'est le délai avant de CHERCHER un cycle, pas un délai d'expiration), PostgreSQL annule
// une des deux transactions (laquelle ? difficile à prévoir) : erreur SQLSTATE 40P01, « deadlock detected ».
//
// `db` = un pg.Client (une connexion, jamais pg.Pool.query : une transaction reste sur UNE connexion).

// ── Naïf : débit puis crédit, dans l'ordre du virement. L'ordre des verrous dépend du SENS du virement.
export async function virementNaif(db, de, vers, montant) {
  await db.query('BEGIN');
  try {
    await db.query('UPDATE comptes SET solde = solde - $2 WHERE id = $1', [de, montant]);
    await db.query('UPDATE comptes SET solde = solde + $2 WHERE id = $1', [vers, montant]);
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

// ── Correction : verrouiller les deux comptes TOUJOURS dans le même ordre (id croissant), avant d'écrire.
// En SQL, `ORDER BY` est appliqué avant le verrouillage de `FOR UPDATE` (doc PostgreSQL, SELECT › The Locking
// Clause), puis le débit et le crédit se font sur des lignes déjà verrouillées. Trier sur la clé primaire,
// jamais modifiée. L'extrait de la vidéo est le bloc entre les deux repères ci-dessous (à l'identique,
// au retrait près). BEGIN et le verrouillage sont DANS le `try` : si le 40P01 tombe sur le SELECT … FOR UPDATE,
// le ROLLBACK remet la connexion en état (sinon le réessai suivant serait refusé : 25P02).
export async function virement(db, de, vers, montant) {
  try {
    // <extrait-video>
    await db.query('BEGIN');
    await db.query(`
      SELECT id FROM comptes
      WHERE id IN ($1, $2)
      ORDER BY id FOR UPDATE`,
      [de, vers]);
    // </extrait-video>
    await db.query('UPDATE comptes SET solde = solde - $2 WHERE id = $1', [de, montant]);
    await db.query('UPDATE comptes SET solde = solde + $2 WHERE id = $1', [vers, montant]);
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

// ── Garder un réessai : l'ordre fixe évite CE cycle, pas tous les interblocages (un autre chemin de code qui
// verrouille dans un autre ordre, d'autres tables, des clés étrangères…). `fn(essai)` rejoue TOUTE la
// transaction (qui fait son ROLLBACK) si PostgreSQL répond 40P01, au plus `essais` fois ; toute autre
// erreur remonte telle quelle, sans réessai.
export async function avecReessai(fn, essais = 3) {
  // <extrait-reessai>
  for (let n = 1; ; n++) {
    try { return await fn(n); }
    catch (e) {
      if (e.code !== '40P01'
        || n >= essais) throw e;
    }
  }
  // </extrait-reessai>
}
