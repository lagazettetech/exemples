# La Gazette Tech — exemples du Code

Un dossier par vidéo, code écrit et testé par nous (licence MIT). `npm install && npm test` dans chaque dossier.

- [001 — Pagination par curseur (SQL)](le-code/001-pagination-curseur/)
- [002 — Recherche instantanée : debounce + AbortController (JavaScript)](le-code/002-recherche-debounce-abort/)
- [003 — Clé d'idempotence : un paiement réessayé ne débite qu'une fois (JavaScript)](le-code/003-cle-idempotence/)
- [004 — Erreur 429 : Retry-After + backoff exponentiel avec hasard (JavaScript)](le-code/004-retry-after-jitter/)
- [005 — Deux clics, un seul article en stock : requête atomique, SELECT … FOR UPDATE (SQL, PostgreSQL)](le-code/005-stock-concurrence/)
- [006 — Promise.all : une API tombe, toute la page tombe → Promise.allSettled (JavaScript)](le-code/006-promise-allsettled/)
- [007 — Pourquoi ton setTimeout(0) passe après la Promise : microtâches, tâches et interface gelée (JavaScript)](le-code/007-settimeout-microtaches/)
- [008 — Commande enregistrée, mail jamais parti : table outbox dans la même transaction + relais, consommateur idempotent (SQL, PostgreSQL)](le-code/008-outbox-transactionnel/)
- [009 — Le like s'affiche avant la réponse du serveur : UI optimiste, numéro de clic et relecture du serveur (JavaScript)](le-code/009-ui-optimiste/)
- [010 — 1 page, 101 requêtes : le problème N+1 → une requête groupée (WHERE id = ANY) ou une jointure (JavaScript, PostgreSQL)](le-code/010-n-plus-un/)
- [011 — Ta page ralentit au fil des minutes : l'écouteur jamais retiré → un AbortController par montage, { signal } sur chaque écouteur (JavaScript)](le-code/011-ecouteur-fuite/)
