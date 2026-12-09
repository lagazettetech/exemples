-- Le Code #014 — Deux virements croisés : l'interblocage (SQL, PostgreSQL)
-- Schéma de l'exemple : des comptes. Les montants des tests sont un EXEMPLE.
CREATE TABLE comptes (
  id    integer PRIMARY KEY,
  solde integer NOT NULL   -- en euros, entier pour rester simple
);
