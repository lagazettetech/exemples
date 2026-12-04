// Le Code #012 — Deux lectures, deux soldes, dans la même transaction (JavaScript + PostgreSQL)
// Un relevé de compte fait deux lectures : le solde du compte, puis la somme de ses opérations. Elles devraient
// toujours tomber juste (le solde EST la somme des opérations). Mais si un virement est validé ENTRE les deux
// lectures, par une autre connexion, la version naïve affiche « solde 100 € », « opérations 130 € ».
// Pourtant, elle est « dans une transaction » : en Read Committed (niveau par défaut de PostgreSQL), chaque
// REQUÊTE voit les données validées au moment où ELLE démarre. BEGIN ne fige rien.

// `db` = n'importe quel objet avec `query(texte, valeurs)` : pg.Client (une connexion), ou l'enveloppe de test
// `glisserApres` ci-dessous. Pas de pg.Pool : une transaction doit rester sur UNE connexion.

const resultat = (solde, somme) => ({ solde: solde.rows[0].solde, operations: Number(somme.rows[0].sum) });

// ── Naïf : BEGIN au niveau par défaut (Read Committed). Chaque requête prend sa propre photo de la base.
export async function releveNaif(db, id) {
  await db.query('BEGIN');
  try {
    const solde = await db.query('SELECT solde FROM comptes WHERE id = $1', [id]);
    const somme = await db.query('SELECT sum(montant) FROM operations WHERE compte_id = $1', [id]);
    await db.query('COMMIT');
    return resultat(solde, somme);
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

// ── Correction : REPEATABLE READ. Une seule photo (instantané) pour toute la transaction, prise à la PREMIÈRE
// requête (pas au BEGIN) : les deux lectures voient la même base, le relevé tombe juste.
// (Autre solution : une seule requête qui lit le solde et la somme d'un coup.)
export async function releve(db, id) {
  try {
    // ↓ l'extrait de la vidéo (extrait-video.txt), à l'identique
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
    return resultat(solde, somme);
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

// ── Le virement (connexion B) : débit, crédit et les deux opérations, validés ensemble (niveau par défaut).
export async function virement(db, de, vers, montant) {
  await db.query('BEGIN');
  try {
    await db.query('UPDATE comptes SET solde = solde - $2 WHERE id = $1', [de, montant]);
    await db.query('UPDATE comptes SET solde = solde + $2 WHERE id = $1', [vers, montant]);
    await db.query('INSERT INTO operations (compte_id, montant) VALUES ($1, $2), ($3, $4)', [de, -montant, vers, montant]);
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

// ── Le compromis : en REPEATABLE READ, si la transaction ÉCRIT une ligne qu'une autre transaction a modifiée
// (et validée) après l'instantané, PostgreSQL refuse : erreur de sérialisation, SQLSTATE 40001
// « could not serialize access due to concurrent update ». La transaction est annulée ; il faut la REJOUER.
export async function retrait(db, id, montant) {
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  try {
    const { rows: [compte] } = await db.query('SELECT solde FROM comptes WHERE id = $1', [id]);
    if (compte.solde < montant) throw new Error('solde insuffisant');
    await db.query('UPDATE comptes SET solde = solde - $2 WHERE id = $1', [id, montant]);
    await db.query('INSERT INTO operations (compte_id, montant) VALUES ($1, $2)', [id, -montant]);
    await db.query('COMMIT');
    return compte.solde - montant;
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

// ── Réessayer : rejoue TOUTE la transaction (relecture comprise) si PostgreSQL répond 40001 ; toute autre
// erreur remonte telle quelle. `fn(essai)` reçoit le numéro de l'essai (1, 2, …).
export async function avecReessai(fn, essais = 3) {
  for (let essai = 1; ; essai++) {
    try {
      return await fn(essai);
    } catch (e) {
      if (e.code !== '40001' || essai >= essais) throw e;
    }
  }
}

// ── Crochet de test : enveloppe une connexion et exécute `action()` UNE fois, juste après la première requête
// dont le texte correspond à `motif`. Le test s'en sert pour valider le virement de B au moment précis voulu
// (entre les deux SELECT, ou entre BEGIN et le premier SELECT), sans `sleep` : l'entrelacement est déterministe.
export function glisserApres(db, motif, action) {
  let fait = false;
  return {
    async query(texte, valeurs) {
      const r = await db.query(texte, valeurs);
      if (!fait && motif.test(texte)) { fait = true; await action(); }
      return r;
    },
  };
}
