// V1.2 M4c : planning de la semaine (dispatcher, admin) et feuille « Affectation ».
// Toutes les données viennent du serveur (`planning.week`, `planning.assign`,
// `planning.unassign`, `planning.copy_previous_week`) ; échec réseau : message
// gris + « Réessayer », jamais de donnée inventée.

import { SCREENS, getState, setState } from './state.js';
import { apiRequest } from './api.js';
import { getUtilisateur, getEntreprise } from './auth.js';
import { show } from './ui/island.js';

/** Lundi de la semaine affichée : date ISO du jour affiché (toute la semaine). */
export function dateSemaineAffichee() {
  return getState().planningDate ?? new Date().toISOString().slice(0, 10);
}

/** Décale la semaine affichée de `delta` semaines et recharge. */
export function changerSemaine(delta) {
  const date = new Date(`${dateSemaineAffichee()}T12:00:00`);
  date.setDate(date.getDate() + delta * 7);
  const iso = date.toISOString().slice(0, 10);
  setState({ planningDate: iso });
  void chargerPlanning(true);
}

/** Ouvre l'écran Planning (barre de l'accueil, encadrement). */
export function openPlanning() {
  const state = getState();
  setState({
    screen: SCREENS.PLANNING,
    planningDate: state.planningDate ?? new Date().toISOString().slice(0, 10),
    planningError: null,
  });
  void chargerPlanning(Boolean(state.planningWeek));
}

/** Charge `planning.week` pour la semaine affichée. */
export async function chargerPlanning(force = false) {
  const state = getState();
  if (state.planningLoading) return;
  if (!force && state.planningWeek) return;
  setState({ planningLoading: true, planningError: null });
  try {
    const data = await apiRequest('planning.week', { date: dateSemaineAffichee() });
    setState({ planningWeek: data, planningLoading: false });
  } catch {
    setState({ planningLoading: false, planningError: true });
  }
}

/** Recharge silencieux après une écriture (assign / unassign / copie). */
async function rechargerSemaine() {
  try {
    const data = await apiRequest('planning.week', { date: dateSemaineAffichee() });
    setState({ planningWeek: data });
  } catch {
    setState({ planningError: true });
  }
}

/**
 * Ouvre la feuille « Affectation » pour `date` (création) ou pour une
 * affectation existante (modification, pré-remplie). Les puces viennent de
 * `tourtypes.list` et `users.list` (comptes actifs, chauffeurs et dispatchers).
 */
export async function ouvrirAffectation(date, affectation = null) {
  const entreprise = getEntreprise();
  const departDefaut = typeof entreprise?.reglages?.heureDepartHabituelle === 'string'
    && entreprise.reglages.heureDepartHabituelle !== ''
    ? entreprise.reglages.heureDepartHabituelle
    : '05:00';
  setState({
    screen: SCREENS.AFFECTATION,
    affectationSheet: {
      date,
      affectationId: affectation?.id ?? null,
      tourtypeId: affectation?.tourtype_id ?? null,
      chauffeurId: affectation?.chauffeur_id ?? null,
      depart: affectation?.depart_prevu ?? departDefaut,
      departDefaut,
      saving: false,
      error: null,
    },
    affectationOptions: null,
    affectationLoading: true,
  });
  await rechargerOptions();
}

/** Charge les puces de la feuille (`tourtypes.list` + `users.list` actifs). */
export async function rechargerOptions() {
  try {
    const [tourtypesData, usersData] = await Promise.all([
      apiRequest('tourtypes.list', {}),
      apiRequest('users.list', {}),
    ]);
    setState({
      affectationOptions: {
        tourtypes: (Array.isArray(tourtypesData?.tourtypes) ? tourtypesData.tourtypes : [])
          .map((tourtype) => ({ id: String(tourtype.id), nom: String(tourtype.nom) })),
        comptes: (Array.isArray(usersData?.users) ? usersData.users : [])
          .filter((user) => user.actif && (user.role === 'chauffeur' || user.role === 'dispatcher'))
          .map((user) => ({ id: String(user.id), nom: String(user.nom), role: String(user.role) })),
      },
      affectationLoading: false,
    });
  } catch {
    setState({ affectationLoading: false, affectationOptions: null });
  }
}

export function patchAffectation(patch) {
  const courant = getState().affectationSheet;
  if (!courant) return;
  // setState (pas updateQuietly) : les puces et le bandeau de conflit sont
  // redessinés à chaque sélection.
  setState({ affectationSheet: { ...courant, ...patch } });
}

export function fermerAffectation() {
  setState({ screen: SCREENS.PLANNING, affectationSheet: null, affectationOptions: null });
}

/** Le chauffeur choisi a-t-il déjà une autre affectation ce jour-là ? */
export function conflitDuJour() {
  const sheet = getState().affectationSheet;
  if (!sheet?.chauffeurId) return null;
  const jours = getState().planningWeek?.days ?? [];
  const jour = jours.find((day) => day.date === sheet.date);
  const autre = (jour?.affectations ?? []).find((affectation) => affectation.chauffeur_id === sheet.chauffeurId
    && affectation.id !== sheet.affectationId);
  if (!autre) return null;
  return `${autre.chauffeur_nom} a déjà ${autre.tourtype_nom} ce jour-là.`;
}

/** « Enregistrer » : `planning.assign`, puis retour au planning rechargé. */
export async function enregistrerAffectation() {
  const sheet = getState().affectationSheet;
  if (!sheet || !sheet.tourtypeId || !sheet.chauffeurId || sheet.saving) return;
  patchAffectation({ saving: true, error: null });
  try {
    await apiRequest('planning.assign', {
      date: sheet.date,
      tourtype_id: sheet.tourtypeId,
      chauffeur_id: sheet.chauffeurId,
      depart_prevu: sheet.depart || null,
    });
    fermerAffectation();
    await rechargerSemaine();
  } catch (error) {
    patchAffectation({ saving: false, error: error?.message ?? 'Enregistrement impossible. Réessayez.' });
  }
}

/** « Retirer » : `planning.unassign`, puis retour au planning rechargé. */
export async function retirerAffectation() {
  const sheet = getState().affectationSheet;
  if (!sheet?.affectationId || sheet.saving) return;
  patchAffectation({ saving: true, error: null });
  try {
    await apiRequest('planning.unassign', { id: sheet.affectationId });
    fermerAffectation();
    await rechargerSemaine();
  } catch (error) {
    patchAffectation({ saving: false, error: error?.message ?? 'Retrait impossible. Réessayez.' });
  }
}

/**
 * « Copier la semaine précédente » : ajoute seulement les affectations absentes
 * (le serveur n'écrase rien) ; notification « N affectations copiées ».
 */
export async function copierSemainePrecedente() {
  if (getState().planningCopyLoading) return;
  setState({ planningCopyLoading: true });
  try {
    const data = await apiRequest('planning.copy_previous_week', { date: dateSemaineAffichee() });
    const nombre = Number(data?.copied) || 0;
    void show({ icon: 'check', title: `${nombre} affectation${nombre > 1 ? 's' : ''} copiée${nombre > 1 ? 's' : ''}` });
    await rechargerSemaine();
  } catch (error) {
    void show({ icon: 'warning', title: error?.message ?? 'Copie impossible. Réessayez.' });
  } finally {
    setState({ planningCopyLoading: false });
  }
}

/** Garde-fou : l'écran Planning est réservé à l'encadrement (admin, dispatcher). */
export function planningAutorise() {
  const role = getUtilisateur()?.role;
  return role === 'admin' || role === 'dispatcher';
}
