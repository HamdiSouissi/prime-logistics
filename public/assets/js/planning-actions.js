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

/**
 * Bandeaux d'avertissement de la feuille, calculés côté téléphone depuis
 * `planning.week` (validé Hamdi) :
 * 1. le chauffeur choisi a déjà une autre affectation ce jour-là —
 * l'enregistrement la REMPLACERA (une affectation par chauffeur et par jour) ;
 * 2. la tournée type choisie est déjà affectée à un autre chauffeur ce jour-là —
 * information (le serveur l'accepte, deux chauffeurs peuvent faire la même
 * tournée type le même jour).
 */
export function bandeauxDuJour() {
  const sheet = getState().affectationSheet;
  if (!sheet?.chauffeurId && !sheet?.tourtypeId) return [];
  const jours = getState().planningWeek?.days ?? [];
  const jour = jours.find((day) => day.date === sheet.date);
  const affectations = jour?.affectations ?? [];
  const bandeaux = [];
  const autreDuChauffeur = sheet.chauffeurId
    ? affectations.find((affectation) => affectation.chauffeur_id === sheet.chauffeurId
      && affectation.id !== sheet.affectationId)
    : null;
  if (autreDuChauffeur) {
    bandeaux.push(`${autreDuChauffeur.chauffeur_nom} a déjà ${autreDuChauffeur.tourtype_nom} ce jour-là. Enregistrer la remplacera.`);
  }
  const autreTourtype = sheet.tourtypeId
    ? affectations.find((affectation) => affectation.tourtype_id === sheet.tourtypeId
      && affectation.chauffeur_id !== sheet.chauffeurId
      && affectation.id !== sheet.affectationId)
    : null;
  if (autreTourtype) {
    bandeaux.push(`${autreTourtype.tourtype_nom} est déjà affectée à ${autreTourtype.chauffeur_nom} ce jour-là.`);
  }
  return bandeaux;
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

/** « Retirer » : `planning.unassign`, notification, retour au planning rechargé. */
export async function retirerAffectation() {
  const sheet = getState().affectationSheet;
  if (!sheet?.affectationId || sheet.saving) return;
  patchAffectation({ saving: true, error: null });
  try {
    await apiRequest('planning.unassign', { id: sheet.affectationId });
    fermerAffectation();
    void show({ icon: 'check', title: 'Affectation retirée' });
    await rechargerSemaine();
  } catch (error) {
    patchAffectation({ saving: false, error: error?.message ?? 'Retrait impossible. Réessayez.' });
  }
}

/**
 * « Copier la semaine précédente » : ajoute seulement les affectations absentes
 * (le serveur n'écrase rien et ignore les journées passées) ; notification
 * « N affectations copiées » + « · M déjà affectées » si M > 0.
 */
export async function copierSemainePrecedente() {
  if (getState().planningCopyLoading) return;
  setState({ planningCopyLoading: true });
  try {
    const data = await apiRequest('planning.copy_previous_week', { date: dateSemaineAffichee() });
    const nombre = Number(data?.copied) || 0;
    const deja = Number(data?.deja_affectees) || 0;
    const pluriel = (n) => (n > 1 ? 's' : '');
    let titre = `${nombre} affectation${pluriel(nombre)} copiée${pluriel(nombre)}`;
    if (deja > 0) titre += ` · ${deja} déjà affectée${pluriel(deja)}`;
    void show({ icon: 'check', title: titre });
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
