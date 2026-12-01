// Le Code #011 — Ta page ralentit au fil des minutes : l'écouteur jamais retiré.
//
// Un « panneau » d'appli monopage : on le monte (il s'affiche), on le démonte (il disparaît).
// `win` = la fenêtre (window dans le navigateur, un EventTarget dans les tests sous Node).
// `etat` = les données du panneau (dont `etat.donnees`, un gros tableau) : les écouteurs
// les capturent dans leur fermeture.
// Chaque fonction monte le panneau et renvoie `demonter`.

// Compteurs globaux : combien de fois les écouteurs ont été déclenchés.
export const appels = { resize: 0, scroll: 0 };

// Au redimensionnement, le panneau recalcule sa mise en page à partir de ses données.
function redessiner(etat) {
  appels.resize++;
  etat.hauteur = etat.donnees.length;
}

// Au défilement, il suit la position (et lit encore ses données).
function suivre(etat) {
  appels.scroll++;
  etat.vus = Math.min(etat.donnees.length, 20);
}

// 1. Naïf : on ajoute au montage, on ne retire rien au démontage.
//    Le panneau disparaît de l'écran, mais win garde les deux écouteurs,
//    et chaque écouteur garde `etat` (et ses données) en vie.
export function monterNaif(win, etat) {
  win.addEventListener('resize', () => redessiner(etat));
  win.addEventListener('scroll', () => suivre(etat));
  return () => {};
}

// 2. Faux correctif : removeEventListener avec une NOUVELLE fonction fléchée.
//    Ce n'est pas la même référence que celle ajoutée au montage : rien n'est retiré.
export function monterFauxCorrectif(win, etat) {
  win.addEventListener('resize', () => redessiner(etat));
  win.addEventListener('scroll', () => suivre(etat));
  return () => {
    win.removeEventListener('resize', () => redessiner(etat));
    win.removeEventListener('scroll', () => suivre(etat));
  };
}

// 3. Correction : un AbortController par montage, son signal sur chaque écouteur.
//    abort() au démontage retire tous les écouteurs d'un coup.
export function monterAvecSignal(win, etat) {
  const ctrl =
    new AbortController();
  const { signal } = ctrl;
  win.addEventListener('resize',
    () => redessiner(etat),
    { signal });
  win.addEventListener('scroll',
    () => suivre(etat),
    { signal });
  return () => ctrl.abort();
}
