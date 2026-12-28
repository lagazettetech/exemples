// Le Code #020 — La regex qui fige le serveur (JavaScript).
// Le moteur de regex de JavaScript (Irregexp dans V8, donc Node et Chrome) avance par essais :
// quand un chemin échoue, il revient en arrière et essaie le découpage suivant.
// Un quantificateur dans un quantificateur, comme (a+)+, donne à une suite de n « a » 2^(n-1)
// façons d'être découpée. Si la chaîne finit par « ! », AUCUNE ne marche : le moteur les essaie
// toutes avant de répondre « non ». Chaque caractère en plus double le travail.
// Le correctif : un motif où chaque caractère n'a qu'un seul chemin possible, et une longueur
// maximale vérifiée AVANT de lancer la regex.

// --- extrait à l'écran (extrait-video.txt, identique mot pour mot) ---
// ambigu : 2^(n-1) découpages
const lent = /^(a+)+$/;
// un seul chemin par caractère
const sur = /^a+$/;

const MAX = 254;
const valide = (texte, re) =>
  texte.length <= MAX &&
  re.test(texte);
// --- fin de l'extrait ---

// Un cas plus réaliste : la validation naïve d'une adresse e-mail.
// Partie locale écrite « des morceaux, chacun suivi peut-être d'un séparateur, puis un dernier
// morceau » : ([a-z0-9]+[._-]?)*[a-z0-9]+. Le séparateur est FACULTATIF, donc « jeanmartin »
// peut être découpé en « jean » + « martin », « j » + « eanmartin », etc. : on retrouve (a+)+.
// Le domaine, lui, est sans danger : le point y est obligatoire entre deux morceaux.
const emailLent = /^([a-z0-9]+[._-]?)*[a-z0-9]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

// Même langage, sans ambiguïté : un premier morceau, puis des groupes qui COMMENCENT par un
// séparateur obligatoire. Un caractère alphanumérique ne peut appartenir qu'au morceau en
// cours ; un séparateur ouvre forcément le groupe suivant. Un seul découpage possible.
// Acceptés par les deux : jean.martin@exemple.fr, j_m-2@a.b.c
// Refusés par les deux : .jean@x.fr, jean..m@x.fr, jean.@x.fr, jean@x
const emailSur = /^[a-z0-9]+([._-][a-z0-9]+)*@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

// MAX = 254 : une adresse e-mail utilisable ne dépasse pas 254 caractères (RFC 5321, § 4.5.3.1.3 :
// 256 caractères au plus pour le chemin, chevrons < > compris). Au-delà, inutile de lancer la regex.
const valideEmail = (texte) => valide(texte, emailSur);

export { lent, sur, MAX, valide, emailLent, emailSur, valideEmail };
