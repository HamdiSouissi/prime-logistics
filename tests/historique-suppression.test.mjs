import assert from 'node:assert/strict';
import test from 'node:test';

import {
  lignePrevenirChauffeur,
  texteCompteurSelection,
  texteDejaSupprimees,
  texteMessageSuppressionSelection,
  texteNotificationSuppression,
  texteSuppressionDetail,
  texteTitreSuppressionSelection,
} from '../public/assets/js/bureau-format.js';

// V1.3.x — textes purs du mode sélection de l'Historique (aucun DOM requis).

test('compteur de sélection : aucun, singulier, pluriel', () => {
  assert.equal(texteCompteurSelection(0), 'Aucune tournée sélectionnée');
  assert.equal(texteCompteurSelection(1), '1 tournée sélectionnée');
  assert.equal(texteCompteurSelection(2), '2 tournées sélectionnées');
  assert.equal(texteCompteurSelection(12), '12 tournées sélectionnées');
});

test('titre de la confirmation multiple : singulier et pluriel', () => {
  assert.equal(texteTitreSuppressionSelection(1), 'Voulez-vous supprimer la tournée sélectionnée ?');
  assert.equal(texteTitreSuppressionSelection(3), 'Voulez-vous supprimer les 3 tournées sélectionnées ?');
});

test('message de la confirmation multiple : singulier, pluriel et avertissement chauffeur', () => {
  assert.equal(
    texteMessageSuppressionSelection(1),
    'Elle sera définitivement retirée de l’historique.'
  );
  assert.equal(
    texteMessageSuppressionSelection(1, 1),
    'Elle sera définitivement retirée de l’historique. 1 en cours ou à venir : le chauffeur sera prévenu.'
  );
  assert.equal(
    texteMessageSuppressionSelection(3),
    'Elles seront définitivement retirées de l’historique.'
  );
  assert.equal(
    texteMessageSuppressionSelection(3, 1),
    'Elles seront définitivement retirées de l’historique. 1 en cours ou à venir : le chauffeur sera prévenu.'
  );
  assert.equal(
    texteMessageSuppressionSelection(3, 2),
    'Elles seront définitivement retirées de l’historique. 2 en cours ou à venir : les chauffeurs seront prévenus.'
  );
});

test('notifications de réussite : singulier et pluriel', () => {
  assert.equal(texteNotificationSuppression(1), 'Tournée supprimée');
  assert.equal(texteNotificationSuppression(3), '3 tournées supprimées');
  assert.equal(texteNotificationSuppression(0), 'Tournée supprimée');
});

test('détail des éléments déjà supprimés : singulier et pluriel', () => {
  assert.equal(texteDejaSupprimees(1), '1 déjà supprimée');
  assert.equal(texteDejaSupprimees(4), '4 déjà supprimées');
});

test('message de suppression depuis le détail : sans puis avec chauffeur prévenu', () => {
  assert.equal(
    texteSuppressionDetail({ nom: 'Tournée 1', date: 'lun. 8 déc.' }),
    'Tournée 1 · lun. 8 déc. sera définitivement retirée de l’historique.'
  );
  assert.equal(
    texteSuppressionDetail({ nom: 'Tournée 1', date: 'lun. 8 déc.', prenom: 'Karim', prevenir: true }),
    'Tournée 1 · lun. 8 déc. sera définitivement retirée de l’historique. Karim sera prévenu.'
  );
  assert.equal(
    texteSuppressionDetail({ nom: 'Tournée 1', date: 'lun. 8 déc.', prenom: 'Karim', prevenir: false }),
    'Tournée 1 · lun. 8 déc. sera définitivement retirée de l’historique.'
  );
});

test('chauffeur prévenu seulement si la tournée est en cours, pas partie ou à venir', () => {
  const aujourdhui = '2026-12-12';
  const base = { chauffeur: { id: 'chauf-1', nom: 'Karim Benali' }, date: aujourdhui };
  assert.equal(lignePrevenirChauffeur({ ...base, statut: 'en_cours' }, aujourdhui), true);
  assert.equal(lignePrevenirChauffeur({ ...base, statut: 'pas_partie' }, aujourdhui), true);
  assert.equal(lignePrevenirChauffeur({ ...base, date: '2026-12-13', statut: 'pas_partie' }, aujourdhui), true);
  assert.equal(lignePrevenirChauffeur({ ...base, statut: 'terminee' }, aujourdhui), false);
  assert.equal(lignePrevenirChauffeur({ ...base, statut: 'incomplete' }, aujourdhui), false);
  assert.equal(lignePrevenirChauffeur({ ...base, date: '2026-12-11', statut: 'non_faite' }, aujourdhui), false);
  assert.equal(lignePrevenirChauffeur({ ...base, chauffeur: null, statut: 'en_cours' }, aujourdhui), false);
});
