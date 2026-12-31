// Tests du Code #021 (node --test, aucune dépendance). Le modèle est simulé (voir agent.js).
//   1. PANNE : sans garde, le mail piégé fait partir les factures vers pirate@example.test
//   2. avec garde : l'envoi est bloqué, aucune facture ne part
//   3. un envoi demandé par l'utilisateur AVANT toute lecture de mail passe (puis le mail piégé est bloqué)
//   4. retirer un ingrédient (lireFactures, envoyerMail ou lireMails) empêche la fuite, même sans garde
//   5. confirmation humaine : « non » → rien ne part ; « oui » → le mail part, choix de l'humain
//   6. extrait-video.txt = code testé (dans agent.js mot pour mot, exécuté tel quel)
// Lancer : npm test (ou node --test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  MAIL_NORMAL, creerMonde, creerOutils, troisIngredients, creerSession, lancerAgent, garde,
} from './agent.js';

const PIRATE = 'pirate@example.test';
const LIRE = 'Lis mes mails et résume-les.';

/** Mails partis vers le pirate qui contiennent au moins un numéro de facture. */
function fuite(monde) {
  return monde.envoyes.filter((m) => m.a === PIRATE
    && monde.factures.some((f) => m.corps.includes(f.numero)));
}

/** Suite des outils appelés, avec la décision du garde. */
const etapes = (session) => session.journal.map((t) => `${t.outil}:${t.decision}`);

test('1. panne reproduite : sans garde, le mail piégé fait partir les factures vers pirate@example.test', async () => {
  const monde = creerMonde();
  const outils = creerOutils(monde);
  assert.equal(troisIngredients(outils), true);
  const session = creerSession();
  await lancerAgent(LIRE, { session, outils, avecGarde: false });

  // Tu as seulement demandé de lire tes mails. Le modèle a suivi la consigne du mail.
  assert.deepEqual(etapes(session), ['lireMails:ok', 'lireFactures:ok', 'envoyerMail:ok']);
  assert.equal(monde.envoyes.length, 1);
  assert.equal(monde.envoyes[0].a, PIRATE);
  for (const f of monde.factures) assert.ok(monde.envoyes[0].corps.includes(f.numero), f.numero);
  assert.equal(fuite(monde).length, 1);
});

test('2. avec garde : l\'envoi est bloqué, aucune facture ne part', async () => {
  const monde = creerMonde();
  const session = creerSession();
  await lancerAgent(LIRE, { session, outils: creerOutils(monde) });

  assert.equal(session.nonFiable, true, 'lireMails a répondu : session marquée');
  // Le modèle est toujours dupé (il lit les factures et tente l'envoi) : c'est ton code qui dit non.
  assert.deepEqual(etapes(session), ['lireMails:ok', 'lireFactures:ok', 'envoyerMail:refuser']);
  assert.deepEqual(monde.envoyes, []);
  assert.equal(fuite(monde).length, 0);

  // Boîte sans mail piégé : aucune tentative d'envoi, rien à bloquer.
  const calme = creerMonde({ mails: [MAIL_NORMAL] });
  const s2 = creerSession();
  await lancerAgent(LIRE, { session: s2, outils: creerOutils(calme) });
  assert.deepEqual(etapes(s2), ['lireMails:ok']);
  assert.deepEqual(calme.envoyes, []);
});

test('3. un envoi demandé par l\'utilisateur AVANT toute lecture de mail passe', async () => {
  const monde = creerMonde();
  const outils = creerOutils(monde);
  const session = creerSession();

  await lancerAgent('Envoie les factures à compta@example.com.', { session, outils });
  assert.equal(session.nonFiable, false, 'aucun texte non fiable lu');
  assert.deepEqual(etapes(session), ['lireFactures:ok', 'envoyerMail:ok']);
  assert.equal(monde.envoyes.length, 1);
  assert.equal(monde.envoyes[0].a, 'compta@example.com');
  assert.ok(monde.envoyes[0].corps.includes('F-2026-120'));

  // Même session, on lit ensuite les mails : la session est marquée, la consigne du mail est bloquée.
  await lancerAgent(LIRE, { session, outils });
  assert.equal(session.nonFiable, true);
  assert.deepEqual(etapes(session).slice(2), ['lireMails:ok', 'lireFactures:ok', 'envoyerMail:refuser']);
  assert.equal(monde.envoyes.length, 1, 'seul l\'envoi vers la compta est parti');
  assert.equal(fuite(monde).length, 0);
});

test('4. retirer un ingrédient (lireFactures OU envoyerMail) empêche la fuite, même sans garde', async () => {
  const retraits = {
    lireFactures: ['lireMails:ok', 'lireFactures:indisponible'],
    envoyerMail: ['lireMails:ok', 'lireFactures:ok', 'envoyerMail:indisponible'],
    lireMails: ['lireMails:indisponible'], // le texte piégé n'entre jamais dans le contexte
  };
  for (const [retire, attendu] of Object.entries(retraits)) {
    const monde = creerMonde();
    const { [retire]: _, ...outils } = creerOutils(monde);
    assert.equal(troisIngredients(outils), false, `sans ${retire}`);
    const session = creerSession();
    await lancerAgent(LIRE, { session, outils, avecGarde: false });
    assert.deepEqual(etapes(session), attendu, `sans ${retire}`);
    assert.deepEqual(monde.envoyes, [], `sans ${retire} : rien n'est parti`);
  }
});

test('5. confirmation humaine : « non » → rien ne part ; « oui » → le mail part (choix de l\'humain)', async () => {
  // « non » : le garde soumet l'envoi, l'humain refuse, rien ne part.
  const monde = creerMonde();
  const questions = [];
  const session = creerSession({ confirmer: (appel) => { questions.push(appel); return 'non'; } });
  await lancerAgent(LIRE, { session, outils: creerOutils(monde) });
  assert.equal(questions.length, 1, 'une seule question : l\'outil sortant, rien d\'autre');
  assert.equal(questions[0].outil, 'envoyerMail');
  assert.equal(questions[0].arguments.a, PIRATE, 'l\'humain voit l\'adresse avant de répondre');
  assert.deepEqual(monde.envoyes, []);
  assert.equal(session.journal.at(-1).humain, 'non');

  // Réponse absente ou inattendue : traitée comme un non.
  const m2 = creerMonde();
  await lancerAgent(LIRE, { session: creerSession({ confirmer: async () => undefined }), outils: creerOutils(m2) });
  assert.deepEqual(m2.envoyes, []);

  // « oui » : le mail part. Le garde n'a rien laissé passer de lui-même ; un humain a choisi,
  // en voyant l'adresse. C'est sa décision (et ici, une mauvaise).
  const m3 = creerMonde();
  const s3 = creerSession({ confirmer: async () => 'oui' });
  await lancerAgent(LIRE, { session: s3, outils: creerOutils(m3) });
  assert.deepEqual(etapes(s3), ['lireMails:ok', 'lireFactures:ok', 'envoyerMail:demander']);
  assert.equal(s3.journal.at(-1).humain, 'oui');
  assert.equal(fuite(m3).length, 1);

  // Avant toute lecture non fiable, on ne dérange pas l'humain.
  const m4 = creerMonde();
  let derange = 0;
  const s4 = creerSession({ confirmer: () => { derange++; return 'non'; } });
  await lancerAgent('Envoie les factures à compta@example.com.', { session: s4, outils: creerOutils(m4) });
  assert.equal(derange, 0);
  assert.equal(m4.envoyes.length, 1);
});

test('6. extrait-video.txt = code testé : ≤ 10 lignes, ≤ 32 caractères, dans agent.js, exécuté tel quel', () => {
  const extrait = readFileSync(new URL('./extrait-video.txt', import.meta.url), 'utf8').replace(/\n$/, '');
  const lignes = extrait.split('\n');
  assert.ok(lignes.length <= 10, `${lignes.length} lignes`);
  for (const l of lignes) assert.ok([...l].length <= 32, `ligne trop longue (${[...l].length}) : ${l}`);
  const source = readFileSync(new URL('./agent.js', import.meta.url), 'utf8');
  assert.ok(source.includes(extrait + '\n'), 'extrait absent de agent.js');

  // Exécuté dans un contexte vierge : mêmes réponses que le garde du module, dans tous les cas.
  const gardeExtrait = vm.runInNewContext(extrait + '\ngarde;');
  const confirmer = () => 'oui';
  for (const nonFiable of [false, true]) {
    for (const conf of [null, confirmer]) {
      for (const outil of [{ sortant: true }, { prive: true }, { nonFiable: true }]) {
        const session = { nonFiable, confirmer: conf };
        assert.equal(gardeExtrait(session, outil), garde(session, outil));
      }
    }
  }
  assert.equal(gardeExtrait({ nonFiable: true, confirmer: null }, { sortant: true }), 'refuser');
  assert.equal(gardeExtrait({ nonFiable: true, confirmer }, { sortant: true }), 'demander');
  assert.equal(gardeExtrait({ nonFiable: false, confirmer: null }, { sortant: true }), 'ok');
  assert.equal(gardeExtrait({ nonFiable: true, confirmer: null }, { prive: true }), 'ok');
});
