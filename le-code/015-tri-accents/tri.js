// Le Code #015 — Ta liste met « Émilie » après « Zoé » (JavaScript).
// Deux façons de trier des chaînes. Aucune ne modifie la liste reçue (toSorted, Node 20+).

// Naïf : sort() sans fonction de comparaison convertit en chaînes et compare
// les unités de code UTF-16 une par une (B = 66, Z = 90, a = 97, É = 201).
export function trierNaif(liste) {
  return liste.toSorted();
}

// Règles du français + nombres lus comme des nombres (« Facture 9 » avant « Facture 10 »).
// Le Collator est créé UNE fois (recommandation MDN pour les gros tableaux), puis réutilisé.
export const collatorFr = new Intl.Collator('fr', { numeric: true });

export function trierFr(liste) {
  return liste.toSorted(collatorFr.compare);
}
