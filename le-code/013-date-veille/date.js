// Le Code #013 — Ta date affiche la veille (JavaScript).
// Un formulaire renvoie une date de calendrier « AAAA-MM-JJ » (anniversaire, échéance, jour de livraison).

// Naïf : new Date("2026-12-17") lit une DATE SEULE comme minuit UTC (règle de la spécification ECMAScript).
// À Montréal/Toronto (UTC−5 en décembre), minuit UTC = 19 h la veille → getDate() = 16.
export function lireDateNaif(valeur) {
  return new Date(valeur);
}

// Correction : construire la date en heure LOCALE à partir des morceaux.
export function lireDate(valeur) {
  // « 2026-12-17 » : un jour du
  // calendrier, pas un instant.
  const [a, m, j] = valeur
    .split('-').map(Number);
  // minuit LOCAL ; mois dès 0
  return new Date(a, m - 1, j);
}

// Affichage commun (format français JJ/MM/AAAA, dans le fuseau de la machine).
export const afficher = (d) => d.toLocaleDateString('fr-FR');

// Si l'on a DÉJÀ un minuit UTC (ex. une API renvoie "2026-12-17" ou "2026-12-17T00:00:00Z") :
// l'afficher dans le fuseau UTC, pas dans le fuseau local.
export const afficherMinuitUTC = (d) =>
  d.toLocaleDateString('fr-FR', { timeZone: 'UTC' });
