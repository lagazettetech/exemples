// Le Code #022 — une copie en retard, simulée en mémoire (aucune dépendance).
// Principale : écrit, numérote chaque écriture (= version) et tient le journal.
// Copie : rejoue ce journal, mais avec `retard` ms de décalage.
// Horloge contrôlée : le temps n'avance que quand on le demande (tests sans attente).

export function creerHorloge() {
  return {
    maintenant: 0,
    avancer(ms) { this.maintenant += ms; },
  };
}

export class Principale {
  constructor(horloge) {
    this.horloge = horloge;
    this.journal = []; // { version, id, texte, t }
    this.lectures = 0; // charge : combien de lectures elle a servies
  }

  /** Écrit un post. Renvoie la version de l'écriture (1, 2, 3…). */
  ecrire(id, texte) {
    const version = this.journal.length + 1;
    this.journal.push({ version, id, texte, t: this.horloge.maintenant });
    return version;
  }

  lire(id) {
    this.lectures += 1;
    return this.journal.findLast((e) => e.id === id)?.texte ?? null;
  }
}

export class Copie {
  constructor(principale, horloge, retard) {
    this.principale = principale;
    this.horloge = horloge;
    this.retard = retard; // ms
    this.lectures = 0;
  }

  /** Dernière version rejouée : les écritures d'il y a au moins `retard` ms. */
  get version() {
    const mures = this.principale.journal
      .filter((e) => e.t + this.retard <= this.horloge.maintenant);
    return mures.length ? mures[mures.length - 1].version : 0;
  }

  lire(id) {
    this.lectures += 1;
    const v = this.version;
    return this.principale.journal
      .findLast((e) => e.id === id && e.version <= v)?.texte ?? null;
  }
}

/** Une session d'utilisateur : `version` = version de sa dernière écriture (0 = aucune). */
export function creerSession() {
  return { version: 0 };
}

/** Écrit sur la principale et note le repère dans la session. */
export function publier(principale, session, id, texte) {
  session.version = principale.ecrire(id, texte);
  return session.version;
}

export function creerRouteur(principale, copie) {
  // --- extrait-video.txt : ces 8 lignes, à l'identique ---
  // repère de session
  function lire(id, session) {
    if (copie.version
        >= session.version) {
      return copie.lire(id);
    }
    return principale.lire(id);
  }
  // --- fin de l'extrait ---
  return { lire };
}

/** Le routeur naïf : toujours la copie (c'est lui qui provoque la panne). */
export function creerRouteurNaif(copie) {
  return { lire: (id) => copie.lire(id) };
}

/** « Attendre N ms » avant de lire la copie : marche seulement si le retard reste ≤ N. */
export function lireApresAttente(copie, horloge, id, attenteMs) {
  horloge.avancer(attenteMs);
  return copie.lire(id);
}
