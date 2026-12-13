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
  body: { dataset: {}, append: noop, classList: { toggle: noop, add: noop, remove: noop } },
  visibilityState: 'visible',
  addEventListener: noop,
  removeEventListener: noop,
  querySelectorAll: () => [],
  querySelector: () => null,
};
globalThis.navigator ??= { userAgent: 'node', onLine: true };

const { ENTREES_DOCK_CHAUFFEUR } = await import('../public/assets/js/chauffeur-lg.js');
const { getState, SCREENS } = await import('../public/assets/js/state.js');
const {
  calculerResumeHistorique,
  construireRequeteHistorique,
  ouvrirDetailTourneeHistorique,
} = await import('../public/assets/js/screens/historique-chauffeur.js');

describe('Historique chauffeur — Dock, périodes, résumé et détail', () => {
  it('Dock à 5 icônes principales dans l’ordre Tournée · Calendrier · Historique · Envois · Réglages + Installer en 6e', () => {
    assert.deepEqual(
      ENTREES_DOCK_CHAUFFEUR.map(([, label]) => label),
      ['Tournée', 'Calendrier', 'Historique', 'Envois', 'Réglages', 'Installer'],
    );
    const installe = ENTREES_DOCK_CHAUFFEUR.filter(([cle]) => cle !== 'installer').map(([, label]) => label);
    assert.deepEqual(installe, ['Tournée', 'Calendrier', 'Historique', 'Envois', 'Réglages']);
  });

  it('envoie la période choisie à history.list (ou sans période pour Tout avec limite 200)', () => {
    assert.deepEqual(construireRequeteHistorique('semaine'), { periode: 'semaine', limite: 200 });
    assert.deepEqual(construireRequeteHistorique('mois'), { periode: 'mois', limite: 200 });
    assert.deepEqual(construireRequeteHistorique('mois_dernier'), { periode: 'mois_dernier', limite: 200 });
    assert.deepEqual(construireRequeteHistorique('tout'), { limite: 200 });
  });

  it('calcule correctement le résumé (tournées, km, temps total, % réussite) sur 3 tournées', () => {
    const tours = [
      {
        id: 't1',
        depart_reel: '2026-12-01 06:00:00',
        fin_reelle: '2026-12-01 08:00:00', // 7200 s
        distance_m: 40000,
        stops: [{ status: 'done' }, { status: 'done' }, { status: 'failed' }],
      },
      {
        id: 't2',
        depart_reel: '2026-12-02 07:00:00',
        fin_reelle: '2026-12-02 08:30:00', // 5400 s
        distance_m: 25500,
        stops: [{ status: 'done' }, { status: 'done' }],
      },
      {
        id: 't3',
        depart_reel: '2026-12-03 05:30:00',
        fin_reelle: '2026-12-03 06:30:00', // 3600 s
        distance_m: 14500,
        stops: [{ status: 'done' }, { status: 'done' }, { status: 'done' }], // total: 7 livrees, 1 echec -> 87.5 -> 88 %
      },
    ];
    const r = calculerResumeHistorique(tours);
    assert.equal(r.tournees, 3);
    assert.equal(r.distanceM, 80000); // 80 km
    assert.equal(r.dureeS, 16200); // 4 h 30
    assert.equal(r.livrees, 7);
    assert.equal(r.echecs, 1);
    assert.equal(r.tauxReussite, 88);
  });

  it('toucher une ligne ouvre le détail de la tournée avec retour vers Historique', () => {
    ouvrirDetailTourneeHistorique({
      id: 'tour-99',
      date: '2026-12-05',
      tournee_type_nom: 'Tournée Nord',
      depart_reel: '2026-12-05 05:31:00',
      fin_reelle: '2026-12-05 12:48:00',
      distance_m: 86000,
      pauses_s: 900,
      stops: [
        { id: 's1', order: 1, nom: 'Franprix Rivoli', label: '10 Rue de Rivoli', status: 'done', arrivedAt: '2026-12-05 06:10:00', doneAt: '2026-12-05 06:25:00' },
      ],
    });
    const st = getState();
    assert.equal(st.screen, SCREENS.HISTORY);
    assert.equal(st.historyDetail?.id, 'tour-99');
    assert.equal(st.historyDetail?.endedAt, '2026-12-05T12:48:00');
    assert.equal(st.historyReturnScreen, SCREENS.HISTORIQUE_CHAUFFEUR);
  });
});
