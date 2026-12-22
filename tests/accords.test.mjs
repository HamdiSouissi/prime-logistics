// V1.7 — accords en nombre : 0 et 1 au singulier, à partir de 2 au pluriel.
// Aucun serveur. Exécution : node tests/accords.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { accord } from '../public/assets/js/ui/format.js';
import { texteComptesRestants } from '../public/assets/js/forfait.js';
import { summaryText } from '../public/assets/js/backup.js';
import { texteActivite } from '../public/assets/js/screens/equipe.js';

test('accord : 0 et 1 au singulier, 2 et plus au pluriel', () => {
  assert.equal(accord(0, 'point'), '0 point');
  assert.equal(accord(1, 'point'), '1 point');
  assert.equal(accord(2, 'point'), '2 points');
  assert.equal(accord(1, 'lieu', 'lieux'), '1 lieu');
  assert.equal(accord(3, 'lieu', 'lieux'), '3 lieux');
});

test('accord : affichage du nombre déjà mis en forme', () => {
  assert.equal(accord(1500, 'produit', 'produits', '1 500'), '1 500 produits');
});

test('« Bien démarrer » : places restantes', () => {
  assert.equal(texteComptesRestants(0, 0), 'Encore possible : 0 chauffeur, 0 autre compte bureau');
  assert.equal(texteComptesRestants(1, 1), 'Encore possible : 1 chauffeur, 1 autre compte bureau');
  assert.equal(texteComptesRestants(2, 0), 'Encore possible : 2 chauffeurs, 0 autre compte bureau');
  assert.equal(texteComptesRestants(3, 2), 'Encore possible : 3 chauffeurs, 2 autres comptes bureau');
  assert.equal(texteComptesRestants(0, 2), 'Encore possible : 0 chauffeur, 2 autres comptes bureau');
});

test('Équipe : « jamais connecté » seul, « vu » pour tous les rôles', () => {
  const ilYa = new Date(Date.now() - 3 * 86400000).toISOString();
  assert.equal(texteActivite(null), 'jamais connecté');
  assert.equal(texteActivite(new Date().toISOString()), 'connecté maintenant');
  assert.match(texteActivite(ilYa), /^vu le /);
});

test('résumé de sauvegarde : 0 au singulier', () => {
  const texte = summaryText({ tours: { valid: 0, invalid: 0 }, places: { valid: 1, invalid: 0 }, warnings: [], errors: [] });
  assert.match(texte, /0 tournée importable/);
  assert.match(texte, /1 lieu importable/);
});
