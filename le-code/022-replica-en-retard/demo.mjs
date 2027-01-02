// Démo du Code #022 : les lignes courtes qui servent d'« Exemple » à l'écran.
// Lancer : node demo.mjs   (horloge simulée : rien n'attend pour de vrai)
import {
  creerHorloge, Principale, Copie, creerSession, publier, creerRouteur, creerRouteurNaif,
} from './replica.js';

const RETARD = 800; // ms, valeur d'exemple choisie pour la démo

const horloge = creerHorloge();
const principale = new Principale(horloge);
const copie = new Copie(principale, horloge, RETARD);
const moi = creerSession();
const sansRepere = creerRouteurNaif(copie);
const avecRepere = creerRouteur(principale, copie);

const etat = (texte) => (texte === null ? 'introuvable' : 'trouvé');

publier(principale, moi, 'post-1', 'Mon premier post');
console.log(`écriture : version ${moi.version}`);
console.log(`copie en retard de ${RETARD} ms`);
console.log(`version de la copie : ${copie.version}`);
console.log(`version demandée : ${moi.version}`);
console.log(`sans repère : ${etat(sansRepere.lire('post-1'))}`);

const avant = principale.lectures;
const texte = avecRepere.lire('post-1', moi);
const par = principale.lectures > avant ? 'la principale' : 'la copie';
console.log(`avec repère : ${etat(texte)}, servi par ${par}`);

horloge.avancer(RETARD);
console.log(`${RETARD} ms plus tard, version de la copie : ${copie.version}`);
const avant2 = principale.lectures;
const texte2 = avecRepere.lire('post-1', moi);
const par2 = principale.lectures > avant2 ? 'la principale' : 'la copie';
console.log(`avec repère : ${etat(texte2)}, servi par ${par2}`);

const autre = creerSession();
for (let i = 0; i < 100; i += 1) avecRepere.lire('post-1', autre);
console.log(`100 lectures d'un autre utilisateur : ${principale.lectures - avant2} sur la principale`);
