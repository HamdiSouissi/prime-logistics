import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (fn, ms, ...args) => {
  const timer = realSetInterval(fn, ms, ...args);
  timer?.unref?.();
  return timer;
};
const noop = () => {};
globalThis.window ??= {
  location: { href: 'http://localhost/' },
  addEventListener: noop,
  removeEventListener: noop,
  dispatchEvent: noop,
  matchMedia: () => ({ matches: false }),
};
globalThis.document ??= {
  body: { dataset: {} },
  visibilityState: 'visible',
  addEventListener: noop,
  removeEventListener: noop,
  querySelectorAll: () => [],
};
globalThis.navigator ??= { userAgent: 'node', onLine: true };

const {
  estFormulaireValide,
  construirePayload,
  _test,
} = await import('../public/assets/js/screens/tournee-libre.js');
const {
  filtrerPoints,
  fusionnerSelectionPoints,
} = await import('../public/assets/js/screens/tournee-libre-points.js');

describe('Tournée libre — validation et payloads', () => {
  const aujourdhui = '2026-12-07';

  it('bouton Affecter désactivé tant qu’un des 4 champs manque', () => {
    const complet = {
      mode: 'creer',
      date: '2026-12-08',
      heureDepart: '05:30',
      chauffeurId: 'ch-1',
      points: [{ id: 'p-1', nom: 'Magasin A' }],
    };
    assert.equal(estFormulaireValide(complet, aujourdhui), true);
    assert.equal(estFormulaireValide({ ...complet, date: '' }, aujourdhui), false);
    assert.equal(estFormulaireValide({ ...complet, date: '2026-12-06' }, aujourdhui), false);
    assert.equal(estFormulaireValide({ ...complet, heureDepart: '' }, aujourdhui), false);
    assert.equal(estFormulaireValide({ ...complet, chauffeurId: '' }, aujourdhui), false);
    assert.equal(estFormulaireValide({ ...complet, points: [] }, aujourdhui), false);
  });

  it('payload de création contient exactement date, heure_depart, chauffeur_id et point_ids', () => {
    const req = construirePayload({
      mode: 'creer',
      date: '2026-12-08',
      heureDepart: '06:15',
      chauffeurId: 'ch-2',
      points: [{ id: 'p-1' }, { id: 'p-2' }],
    });
    assert.equal(req.action, 'tourneelibre.creer');
    assert.deepEqual(req.payload, {
      date: '2026-12-08',
      heure_depart: '06:15',
      chauffeur_id: 'ch-2',
      point_ids: ['p-1', 'p-2'],
    });
  });

  it('mode Réutiliser préremplit les points et n’envoie que tournee_id, date, heure_depart, chauffeur_id', () => {
    _test.reset();
    _test.setEtat({
      mode: 'reutiliser',
      tourneeId: 'tour-42',
      date: '2026-12-09',
      heureDepart: '07:00',
      chauffeurId: 'ch-3',
      points: [
        { id: 'reutil-0', nom: 'Point A', adresse: '1 Rue A' },
        { id: 'reutil-1', nom: 'Point B', adresse: '2 Rue B' },
      ],
    });
    const etat = _test.getEtat();
    assert.equal(etat.points.length, 2);
    assert.equal(estFormulaireValide(etat, aujourdhui), true);

    const req = construirePayload(etat);
    assert.equal(req.action, 'tourneelibre.reutiliser');
    assert.deepEqual(req.payload, {
      tournee_id: 'tour-42',
      date: '2026-12-09',
      heure_depart: '07:00',
      chauffeur_id: 'ch-3',
    });
  });

  it('cocher 3 points puis valider produit 3 points dans POINTS (Lot D)', () => {
    const catalogue = [
      { id: 'p-1', nom: 'Franprix Rivoli', adresse: '10 Rue de Rivoli, Paris', type: 'magasin', enseigne: 'franprix' },
      { id: 'p-2', nom: 'Monoprix Opéra', adresse: '22 Avenue de l’Opéra, Paris', type: 'magasin', enseigne: 'monoprix' },
      { id: 'p-3', nom: 'Boutique Marais', adresse: '5 Rue des Francs-Bourgeois, Paris', type: 'boutique' },
      { id: 'p-4', nom: 'Carrefour City Bastille', adresse: '12 Rue de la Roquette, Paris', type: 'magasin', enseigne: 'carrefour-city' },
    ];
    const parId = new Map(catalogue.map((p) => [p.id, p]));
    const resultat = fusionnerSelectionPoints([], ['p-3', 'p-1', 'p-4'], parId);
    assert.deepEqual(resultat.map((p) => p.id), ['p-3', 'p-1', 'p-4']);
  });

  it('décocher un point déjà présent puis valider le retire (Lot D)', () => {
    const init = [
      { id: 'p-1', nom: 'Point 1' },
      { id: 'p-2', nom: 'Point 2' },
    ];
    const parId = new Map(init.map((p) => [p.id, p]));
    const resultat = fusionnerSelectionPoints(init, ['p-2'], parId);
    assert.deepEqual(resultat.map((p) => p.id), ['p-2']);
  });

  it('recherche « franprix rivoli » trouve « Franprix Rue de Rivoli » sans accents ni ordre imposé (Lot D)', () => {
    const places = [
      { id: '1', nom: 'Franprix Rue de Rivoli', adresse: '75004 Paris', type: 'magasin', enseigne: 'franprix', archive: false },
      { id: '2', nom: 'Monoprix Belleville', adresse: '75020 Paris', type: 'magasin', enseigne: 'monoprix', archive: false },
      { id: '3', nom: 'Franprix Archivé', adresse: 'Rue de Rivoli', type: 'magasin', enseigne: 'franprix', archive: true },
    ];
    const matches = filtrerPoints(places, 'franprix rivoli', 'tous');
    assert.deepEqual(matches.map((p) => p.id), ['1']);
    const inverses = filtrerPoints(places, 'RIVOLI Franpríx', 'magasin');
    assert.deepEqual(inverses.map((p) => p.id), ['1']);
  });
});
