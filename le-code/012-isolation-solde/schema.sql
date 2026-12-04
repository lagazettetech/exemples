-- Le Code #012 — Deux lectures, deux soldes, dans la même transaction (SQL, PostgreSQL)
-- Schéma de l'exemple : des comptes, et leurs opérations. Règle du modèle : le solde d'un compte est
-- TOUJOURS égal à la somme de ses opérations (un virement modifie les deux dans la même transaction).

CREATE TABLE comptes (
  id    integer PRIMARY KEY,
  solde integer NOT NULL   -- en euros, entier pour rester simple
);

CREATE TABLE operations (
  id        serial  PRIMARY KEY,
  compte_id integer NOT NULL REFERENCES comptes (id),
  montant   integer NOT NULL,                      -- positif = crédit, négatif = débit
  jour      date    NOT NULL DEFAULT current_date
);

CREATE INDEX operations_compte_id ON operations (compte_id);
