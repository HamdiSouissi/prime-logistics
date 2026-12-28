// V1.2 M4c : planning de la semaine (dispatcher, admin) et feuille « Affectation ».
// Toutes les données viennent du serveur (`planning.week`, `planning.assign`,
// `planning.unassign`, `planning.copy_previous_week`) ; échec réseau : message
// gris + « Réessayer », jamais de donnée inventée.

import { SCREENS, getState, setState, updateQuietly } from './state.js';
import { apiRequest, formaterErreurApi, invaliderCacheApi } from './api.js';
import { getUtilisateur, getEntreprise } from './auth.js';
import { show } from './ui/island.js';
import { appliquerCompteursDock, notifierBureau } from './liquid-glass.js';
import { arreterRebondDock, demarrerRebondDock } from './lg-animations.js';
import { prenomDe } from './bureau-format.js';
import { ouvrirAlerteConflitHoraire, pulserElement } from './ui/conflit-horaire.js';
import { ouvrirAlerte } from './ui/lg-alert.js';
import { dateLocaleIso } from './ui/format.js';

function formaterJourDateCourtActions(dateIso) {
  const dt = new Date(`${dateIso}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dateIso;
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(dt);
}

const planningWeekCache = new Map(); // lundi ISO -> réponse planning.week
let planningGeneration = 0;
let problemesEnVol = null;

function ajouterJoursIso(dateIso, jours) {
  const date = new Date(`${dateIso}T12:00:00`);
  date.setDate(date.getDate() + jours);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function lundiDeIso(dateIso) {
  const date = new Date(`${dateIso}T12:00:00`);
  const ecart = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - ecart);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Vide le cache des semaines (à appeler lors d'une déconnexion ou d'un changement de compte). */
export function viderCachePlanning() {
  planningWeekCache.clear();
  planningGeneration += 1;
}
if (typeof window !== 'undefined') window.addEventListener('pl:vider-cache-planning', viderCachePlanning);

/** Lundi de la semaine affichée : date ISO du jour affiché (toute la semaine). */
export function dateSemaineAffichee() {
  return getState().planningDate ?? dateLocaleIso();
}

function prechargerSemaineSilencieuse(lundi) {
  if (planningWeekCache.has(lundi)) return;
  void apiRequest('planning.week', { date: lundi })
    .then((data) => {
      if (data && Array.isArray(data.days)) {
        planningWeekCache.set(data.lundi || lundi, data);
      }
    })
    .catch(() => {
      // Préchargement silencieux : aucun message en cas d'échec.
    });
}

function prechargerVoisines(lundi) {
  prechargerSemaineSilencieuse(ajouterJoursIso(lundi, -7));
  prechargerSemaineSilencieuse(ajouterJoursIso(lundi, 7));
}

/** Décale la semaine affichée de `delta` semaines : affichage immédiat si en cache, puis rafraîchissement. */
export function changerSemaine(delta) {
  const iso = ajouterJoursIso(dateSemaineAffichee(), delta * 7);
  const lundi = lundiDeIso(iso);
  const enCache = planningWeekCache.get(lundi) ?? null;
  if (enCache) {
    setState({ planningDate: iso, planningWeek: enCache, planningLoading: false, planningError: null });
    prechargerVoisines(enCache.lundi || lundi);
    void chargerPlanning(true, { silencieux: true });
    return;
  }
  setState({ planningDate: iso, planningError: null });
  void chargerPlanning(true);
}

/** Ouvre l'écran Planning (barre de l'accueil, encadrement). */
export function openPlanning() {
  const state = getState();
  const iso = state.planningDate ?? dateLocaleIso();
  const lundi = lundiDeIso(iso);
  const enCache = planningWeekCache.get(lundi) ?? state.planningWeek ?? null;
  setState({
    screen: SCREENS.PLANNING,
    planningDate: iso,
    planningWeek: enCache,
    planningError: null,
  });
  void chargerPlanning(true, { silencieux: Boolean(enCache) });
}

/** Charge les statistiques des tournées types, avec repli sur tourtypes.list. */
async function chargerTourTypesStats() {
  try {
    const data = await apiRequest('tourtypes.stats', {});
    if (Array.isArray(data?.stats)) {
      import('./bureau-format.js').then((m) => m.enregistrerCouleursTournees?.(data.stats)).catch(() => {});
      return data.stats;
    }
  } catch {
    // Repli si l'action stats est indisponible (ex. mock partiel).
  }
  const data = await apiRequest('tourtypes.list', {});
  const liste = Array.isArray(data?.tourtypes) ? data.tourtypes : [];
  import('./bureau-format.js').then((m) => m.enregistrerCouleursTournees?.(liste)).catch(() => {});
  return liste.map((tt) => ({
    id: String(tt.id),
    nom: String(tt.nom),
    couleur: tt.couleur ?? null,
    points_actifs: Array.isArray(tt.places) ? tt.places.length : 0,
    points_sautes: 0,
    jours_habituels: [],
    jours_habituels_texte: '',
    chauffeurs_habituels: [],
    duree_estimee_s: 0,
    source: 'calcul',
  }));
}

/** Charge `planning.week` (et les stats de tournées types) pour la semaine affichée. */
export async function chargerPlanning(force = false, { silencieux = false } = {}) {
  const state = getState();
  const iso = dateSemaineAffichee();
  const lundi = lundiDeIso(iso);
  const enCache = planningWeekCache.get(lundi) ?? null;

  if (!force && state.planningWeek && !silencieux) return;
  const gen = ++planningGeneration;

  const dejaAffiche = Boolean(state.planningWeek || enCache);
  if (!dejaAffiche && !silencieux) {
    setState({ planningLoading: true, planningError: null });
    demarrerRebondDock('planning');
  }

  try {
    const [weekData, stats, problemes] = await Promise.all([
      apiRequest('planning.week', { date: iso }),
      chargerTourTypesStats().catch(() => getState().planningStats),
      chargerProblemes().catch(() => getState().planningProblemes),
    ]);
    if (weekData && Array.isArray(weekData.days)) {
      planningWeekCache.set(weekData.lundi || lundi, weekData);
      prechargerVoisines(weekData.lundi || lundi);
    }
    if (gen !== planningGeneration) return;
    const patch = { planningWeek: weekData, planningLoading: false, planningError: null };
    if (problemes && Array.isArray(problemes.problemes)) {
      patch.planningProblemes = problemes;
    }
    if (Array.isArray(stats)) {
      patch.planningStats = stats;
      const points = {};
      for (const tt of stats) points[String(tt.id)] = Number(tt.points_actifs) || 0;
      patch.planningPoints = points;
    }
    setState(patch);
  } catch (error) {
    if (gen !== planningGeneration) return;
    const motif = formaterErreurApi(error);
    if (getState().planningWeek) {
      setState({ planningLoading: false, planningError: null });
      notifierBureau(motif, { ton: 'warning', duree: 3500 });
    } else {
      setState({ planningLoading: false, planningError: motif });
    }
  } finally {
    if (!dejaAffiche && !silencieux) {
      arreterRebondDock('planning');
    }
  }
}

/** Recharge silencieux après une écriture (assign / unassign / copie). */
async function rechargerSemaine() {
  const iso = dateSemaineAffichee();
  const lundi = lundiDeIso(iso);
  try {
    const [data, stats, problemes] = await Promise.all([
      apiRequest('planning.week', { date: iso }),
      chargerTourTypesStats().catch(() => null),
      chargerProblemes().catch(() => null),
    ]);
    if (data && Array.isArray(data.days)) {
      planningWeekCache.set(data.lundi || lundi, data);
    }
    const patch = { planningWeek: data, planningError: null };
    if (Array.isArray(stats)) patch.planningStats = stats;
    if (problemes && Array.isArray(problemes.problemes)) patch.planningProblemes = problemes;
    setState(patch);
  } catch (error) {
    const motif = formaterErreurApi(error);
    if (getState().planningWeek) {
      notifierBureau(motif, { ton: 'warning', duree: 3500 });
    } else {
      setState({ planningError: motif });
    }
  }
}

/** Recharge la liste « Problèmes à régler » (un seul appel partagé si déjà en vol). */
export function chargerProblemes() {
  if (problemesEnVol) return problemesEnVol;
  problemesEnVol = apiRequest('planning.problemes', {})
    .then((res) => {
      if (res && Array.isArray(res.problemes)) {
        setState({ planningProblemes: res });
        appliquerCompteursDock({
          problemes: Number(res.total ?? res.problemes.length ?? 0),
        });
      }
      return res;
    })
    .finally(() => {
      problemesEnVol = null;
    });
  return problemesEnVol;
}

/**
 * Ouvre la feuille « Affecter » pour `date` (création) ou pour une
 * affectation existante (modification, pré-remplie).
 */
export async function ouvrirAffectation(date, affectation = null, tourtypeIdPreselection = null) {
  const entreprise = getEntreprise();
  const departDefaut = typeof entreprise?.reglages?.heureDepartHabituelle === 'string'
    && entreprise.reglages.heureDepartHabituelle !== ''
    ? entreprise.reglages.heureDepartHabituelle.slice(0, 5)
    : '05:00';
  const tourtypeId = affectation?.tourtype_id ? String(affectation.tourtype_id) : (tourtypeIdPreselection ? String(tourtypeIdPreselection) : null);
  const departInitial = affectation?.depart_prevu ? String(affectation.depart_prevu).slice(0, 5) : departDefaut;
  setState({
    screen: SCREENS.AFFECTATION,
    affectationSheet: {
      date,
      affectationId: affectation?.id ? String(affectation.id) : null,
      tourtypeId,
      tourtypeNom: affectation?.tourtype_nom ? String(affectation.tourtype_nom) : '',
      ponctuelle: Boolean(affectation?.ponctuelle),
      statut: affectation?.statut ? String(affectation.statut) : 'prevue',
      chauffeurId: affectation?.chauffeur_id ? String(affectation.chauffeur_id) : null,
      chauffeurNom: affectation?.chauffeur_nom ? String(affectation.chauffeur_nom) : '',
      depart: departInitial,
      departDefaut,
      initialDate: date,
      initialChauffeurId: affectation?.chauffeur_id ? String(affectation.chauffeur_id) : null,
      initialDepart: departInitial,
      chauffeurPickerOpen: false,
      creneauConflit: null,
      trierLibresSurCreneau: false,
      saving: false,
      error: null,
    },
    affectationOptions: null,
    affectationLoading: true,
  });
  await rechargerOptions();
}

/** Charge en silence la semaine contenant `dateIso` si absente du cache local. */
export async function assurerSemaineEnCache(dateIso) {
  const lundi = lundiDeIso(dateIso);
  if (planningWeekCache.has(lundi)) return planningWeekCache.get(lundi);
  try {
    const data = await apiRequest('planning.week', { date: lundi });
    if (data && Array.isArray(data.days)) {
      planningWeekCache.set(data.lundi || lundi, data);
      const courant = getState().affectationSheet;
      if (courant && courant.date === dateIso) {
        setState({ affectationSheet: { ...courant } });
      }
      return data;
    }
  } catch {
    // Silencieux : la liste des chauffeurs reste utilisable sans mention d'occupation.
  }
  return null;
}

/** Retourne les affectations connues pour `dateIso` (semaine courante ou cache). */
export function affectationsPourDate(dateIso) {
  const semaineActive = getState().planningWeek;
  const jourActif = semaineActive?.days?.find((d) => d.date === dateIso);
  if (jourActif) return jourActif.affectations ?? [];
  const enCache = planningWeekCache.get(lundiDeIso(dateIso));
  const jourCache = enCache?.days?.find((d) => d.date === dateIso);
  return jourCache?.affectations ?? [];
}

/** Charge les options de la feuille (`tourtypes.stats` + `users.list` actifs). */
export async function rechargerOptions() {
  try {
    const [stats, usersData] = await Promise.all([
      chargerTourTypesStats(),
      apiRequest('users.list', {}),
    ]);
    const moi = getUtilisateur();
    const tourtypes = stats.map((tt) => ({
      id: String(tt.id),
      nom: String(tt.nom),
      points_actifs: Number(tt.points_actifs) || 0,
      duree_estimee_s: Number(tt.duree_estimee_s) || 0,
      chauffeurs_habituels: Array.isArray(tt.chauffeurs_habituels) ? tt.chauffeurs_habituels : [],
    }));
    const comptes = (Array.isArray(usersData?.users) ? usersData.users : [])
      .filter((user) => user.actif && (user.role === 'chauffeur' || user.role === 'dispatcher' || (moi && String(user.id) === String(moi.id))))
      .map((user) => ({ id: String(user.id), nom: String(user.nom), role: String(user.role) }));

    const state = getState();
    const sheet = state.affectationSheet;
    let chauffeurPreselectionne = sheet?.chauffeurId ?? null;
    if (sheet && !sheet.affectationId && !chauffeurPreselectionne && sheet.tourtypeId) {
      const jour = (state.planningWeek?.days ?? []).find((d) => d.date === sheet.date);
      const occupes = new Set((jour?.affectations ?? []).map((a) => String(a.chauffeur_id)));
      const tt = tourtypes.find((t) => t.id === String(sheet.tourtypeId));
      const habituelsIds = new Set((tt?.chauffeurs_habituels ?? []).map((c) => String(c.id)));
      const candidatHabituel = comptes.find((c) => !occupes.has(c.id) && habituelsIds.has(c.id));
      const candidatLibre = comptes.find((c) => !occupes.has(c.id) && (!moi || c.id !== String(moi.id)));
      chauffeurPreselectionne = (candidatHabituel ?? candidatLibre)?.id ?? null;
    }

    setState({
      planningStats: stats,
      affectationOptions: { tourtypes, comptes },
      affectationSheet: sheet && chauffeurPreselectionne && !sheet.chauffeurId
        ? { ...sheet, chauffeurId: chauffeurPreselectionne }
        : sheet,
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

export function patchAffectationSilencieux(patch) {
  const courant = getState().affectationSheet;
  if (!courant) return;
  updateQuietly({ affectationSheet: { ...courant, ...patch } });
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

function clonerSemaine(week) {
  if (!week || !Array.isArray(week.days)) return week;
  return {
    ...week,
    days: week.days.map((d) => ({
      ...d,
      affectations: Array.isArray(d.affectations) ? d.affectations.map((a) => ({ ...a })) : [],
    })),
  };
}

function appliquerAffectationOptimiste(week, sheet, options) {
  if (!week || !Array.isArray(week.days)) return week;
  const tourtype = (options?.tourtypes ?? []).find((t) => String(t.id) === String(sheet.tourtypeId));
  const chauffeur = (options?.comptes ?? []).find((c) => String(c.id) === String(sheet.chauffeurId));
  const suivante = clonerSemaine(week);
  const jour = suivante.days.find((d) => d.date === sheet.date);
  if (!jour) return suivante;

  const existante = jour.affectations.find((a) =>
    (sheet.affectationId && String(a.id) === String(sheet.affectationId))
    || (String(a.chauffeur_id) === String(sheet.chauffeurId) && String(a.tourtype_id) === String(sheet.tourtypeId))
  );
  jour.affectations = jour.affectations.filter((a) =>
    !(sheet.affectationId && String(a.id) === String(sheet.affectationId))
    && !(String(a.chauffeur_id) === String(sheet.chauffeurId) && String(a.tourtype_id) === String(sheet.tourtypeId))
  );
  jour.affectations.push({
    id: sheet.affectationId ?? existante?.id ?? `tmp-${Date.now()}`,
    tourtype_id: String(sheet.tourtypeId),
    tourtype_nom: tourtype?.nom ?? existante?.tourtype_nom ?? 'Tournée',
    chauffeur_id: String(sheet.chauffeurId),
    chauffeur_nom: chauffeur?.nom ?? existante?.chauffeur_nom ?? '',
    depart_prevu: sheet.depart ? sheet.depart.slice(0, 5) : null,
    statut: existante?.statut ?? 'prevue',
    ordre_modifie_par_chauffeur: Boolean(existante?.ordre_modifie_par_chauffeur),
  });
  return suivante;
}

function appliquerRetraitOptimiste(week, affectationId) {
  if (!week || !Array.isArray(week.days)) return week;
  const suivante = clonerSemaine(week);
  for (const jour of suivante.days) {
    jour.affectations = jour.affectations.filter((a) => String(a.id) !== String(affectationId));
  }
  return suivante;
}

function appliquerModificationOptimiste(week, sheet, options, serveurAffectation = null) {
  if (!week || !Array.isArray(week.days)) return week;
  const suivante = clonerSemaine(week);
  let existante = null;
  for (const jour of suivante.days) {
    const trouve = jour.affectations.find((a) => String(a.id) === String(sheet.affectationId));
    if (trouve) existante = trouve;
    jour.affectations = jour.affectations.filter((a) => String(a.id) !== String(sheet.affectationId));
  }
  const jourCible = suivante.days.find((d) => d.date === sheet.date);
  if (!jourCible) return suivante;

  const chauffeur = (options?.comptes ?? []).find((c) => String(c.id) === String(sheet.chauffeurId));
  const item = serveurAffectation
    ? { ...serveurAffectation }
    : {
      id: String(sheet.affectationId),
      tourtype_id: String(sheet.tourtypeId ?? existante?.tourtype_id ?? ''),
      tourtype_nom: sheet.tourtypeNom || existante?.tourtype_nom || 'Tournée',
      ponctuelle: Boolean(existante?.ponctuelle),
      chauffeur_id: String(sheet.chauffeurId),
      chauffeur_nom: chauffeur?.nom ?? existante?.chauffeur_nom ?? '',
      depart_prevu: sheet.depart ? sheet.depart.slice(0, 5) : null,
      statut: existante?.statut ?? 'prevue',
      ordre_modifie_par_chauffeur: Boolean(existante?.ordre_modifie_par_chauffeur)
        && sheet.date === sheet.initialDate
        && String(sheet.chauffeurId) === String(sheet.initialChauffeurId),
    };
  jourCible.affectations.push(item);
  jourCible.affectations.sort((a, b) => String(a.depart_prevu ?? '').localeCompare(String(b.depart_prevu ?? '')));
  return suivante;
}

/** « Enregistrer » : modification (`planning.modifier`) ou création (`planning.assign`), avec contrôle conflit Lot B. */
export async function enregistrerAffectation({ confirmerConflit = false, alerteConflit = null } = {}) {
  const state = getState();
  const sheet = state.affectationSheet;
  if (!sheet || !sheet.chauffeurId || sheet.saving) return;

  const tourtypeTrouve = state.affectationOptions?.tourtypes?.find((t) => String(t.id) === String(sheet.tourtypeId));
  const nomTournee = sheet.tourtypeNom || tourtypeTrouve?.nom || 'Tournée';
  const nomsTries = (state.affectationOptions?.tourtypes ?? []).map((t) => String(t.nom ?? '')).filter(Boolean);

  const ouvrirConflitDepuisFeuille = (verif, prenom) => {
    ouvrirAlerteConflitHoraire({
      prenom,
      date: sheet.date,
      nomNouvelle: nomTournee,
      resultat: verif,
      nomsTries,
      onChangerChauffeur: () => {
        patchAffectation({
          chauffeurPickerOpen: true,
          creneauConflit: verif?.nouvelle ?? null,
          trierLibresSurCreneau: true,
          saving: false,
        });
        window.requestAnimationFrame(() => {
          const liste = document.querySelector('#affectation-screen .affecter-drivers');
          pulserElement(liste);
        });
      },
      onChangerDateHeure: () => {
        patchAffectation({ saving: false });
        window.requestAnimationFrame(() => {
          const zone = document.querySelector('#affectation-screen .affecter-mod-gc, #affectation-screen .affecter-depart-gc');
          pulserElement(zone, { focusTarget: document.getElementById('affectation-depart') });
        });
      },
      onConfirmer: (alerte) => {
        void enregistrerAffectation({ confirmerConflit: true, alerteConflit: alerte });
      },
    });
  };

  if (!confirmerConflit) {
    patchAffectation({ saving: true, error: null });
    const ch = state.affectationOptions?.comptes?.find((c) => String(c.id) === String(sheet.chauffeurId));
    const prenom = prenomDe(ch?.nom) || 'Ce chauffeur';
    let verif = null;
    try {
      verif = await apiRequest('planning.verifier', {
        date: sheet.date,
        chauffeur_id: sheet.chauffeurId,
        depart_prevu: sheet.depart || '05:00',
        ...(sheet.tourtypeId ? { tourtype_id: sheet.tourtypeId } : {}),
        ...(sheet.affectationId ? { affectation_id: sheet.affectationId } : {}),
      });
    } catch {
      verif = null;
    }
    if (verif && (verif.niveau === 'chevauchement' || verif.niveau === 'meme_jour')) {
      patchAffectation({ saving: false });
      ouvrirConflitDepuisFeuille(verif, prenom);
      return;
    }
  }

  if (alerteConflit) {
    alerteConflit.setErreur(null);
    alerteConflit.setEnvoi(true);
  }

  if (sheet.affectationId) {
    const snapshot = state.planningWeek ? clonerSemaine(state.planningWeek) : null;
    const optimiste = snapshot ? appliquerModificationOptimiste(snapshot, sheet, state.affectationOptions) : null;
    const lundiSnapshot = snapshot?.lundi ?? lundiDeIso(sheet.initialDate || sheet.date);
    if (!alerteConflit && optimiste) {
      planningWeekCache.set(lundiSnapshot, optimiste);
      setState({ planningWeek: optimiste });
    }
    const optionsSnapshot = state.affectationOptions;
    if (!alerteConflit) fermerAffectation();

    try {
      const res = await apiRequest('planning.modifier', {
        affectation_id: sheet.affectationId,
        date: sheet.date,
        depart_prevu: sheet.depart,
        chauffeur_id: sheet.chauffeurId,
        ...(confirmerConflit ? { confirmer_conflit: true } : {}),
      });
      if (alerteConflit) {
        alerteConflit.fermer();
        fermerAffectation();
      }
      const affServeur = res?.affectation ?? null;
      if (snapshot && affServeur) {
        const miseAJour = appliquerModificationOptimiste(snapshot, sheet, optionsSnapshot, affServeur);
        planningWeekCache.set(lundiSnapshot, miseAJour);
        setState({ planningWeek: miseAJour });
      }
      const lundiCible = lundiDeIso(sheet.date);
      if (lundiCible !== lundiSnapshot) {
        planningWeekCache.delete(lundiCible);
      }

      const ancienCh = optionsSnapshot?.comptes?.find((c) => String(c.id) === String(sheet.initialChauffeurId));
      const nouveauCh = optionsSnapshot?.comptes?.find((c) => String(c.id) === String(sheet.chauffeurId));
      const prenomAncien = prenomDe(ancienCh?.nom) || 'Ancien chauffeur';
      const prenomNouveau = prenomDe(nouveauCh?.nom || affServeur?.chauffeur_nom) || 'Chauffeur';
      const chauffeurChange = String(sheet.chauffeurId) !== String(sheet.initialChauffeurId);
      const message = chauffeurChange
        ? `Tournée modifiée · ${prenomAncien} et ${prenomNouveau} prévenus`
        : `Tournée modifiée · ${prenomNouveau} prévenu`;
      notifierBureau(message, res?.conflit ? { detail: res.conflit, duree: 3500 } : undefined);

      invaliderCacheApi('tourtypes.stats');
      await rechargerSemaine();
    } catch (error) {
      if (snapshot) {
        planningWeekCache.set(lundiSnapshot, snapshot);
        setState({ planningWeek: snapshot });
      }
      const msg = formaterErreurApi(error, 'Impossible de modifier la tournée.');
      if (alerteConflit) {
        alerteConflit.setEnvoi(false);
        alerteConflit.setErreur(msg);
      } else {
        notifierBureau(msg, { ton: 'warning', duree: 4000 });
      }
    }
    return;
  }

  if (!sheet.tourtypeId) return;
  const snapshot = state.planningWeek ? clonerSemaine(state.planningWeek) : null;
  const optimiste = snapshot ? appliquerAffectationOptimiste(snapshot, sheet, state.affectationOptions) : null;
  const lundiSnapshot = snapshot?.lundi ?? lundiDeIso(sheet.date);
  if (!alerteConflit && optimiste) {
    planningWeekCache.set(lundiSnapshot, optimiste);
    setState({ planningWeek: optimiste });
  }
  if (!alerteConflit) fermerAffectation();

  try {
    await apiRequest('planning.assign', {
      affectation_id: null,
      date: sheet.date,
      tourtype_id: sheet.tourtypeId,
      chauffeur_id: sheet.chauffeurId,
      depart_prevu: sheet.depart || null,
      ...(confirmerConflit ? { confirmer_conflit: true } : {}),
    });
    if (alerteConflit) {
      alerteConflit.fermer();
      fermerAffectation();
    }
    invaliderCacheApi('tourtypes.stats');
    await rechargerSemaine();
  } catch (error) {
    if (snapshot) {
      planningWeekCache.set(lundiSnapshot, snapshot);
      setState({ planningWeek: snapshot });
    }
    const msg = formaterErreurApi(error, 'Impossible d’affecter la tournée.');
    if (alerteConflit) {
      alerteConflit.setEnvoi(false);
      alerteConflit.setErreur(msg);
    } else {
      notifierBureau(msg, { ton: 'warning', duree: 4000 });
    }
  }
}

/** Confirmation Apple avant retrait ou suppression d'une affectation depuis le Planning ou la feuille d'affectation. */
export function ouvrirConfirmationSuppressionPlanning(tourtype, affectation, dateIso, { onConfirme } = {}) {
  const estLibre = Boolean(affectation?.ponctuelle || tourtype?.ponctuelle);
  const prenom = prenomDe(affectation?.chauffeur_nom) || 'Le chauffeur';
  const jourDate = formaterJourDateCourtActions(dateIso);
  const nomTournee = tourtype?.nom || 'cette tournée';

  ouvrirAlerte({
    icone: 'trash',
    variante: 'apple',
    actionsAlign: 'split',
    titre: estLibre ? `Supprimer ${nomTournee} ?` : `Retirer ${nomTournee} du ${jourDate} ?`,
    message: estLibre
      ? `Cette tournée libre sera supprimée. ${prenom} sera prévenu.`
      : `La tournée type reste disponible. ${prenom} sera prévenu.`,
    boutons: [
      { libelle: 'Annuler', role: 'cancel' },
      {
        libelle: estLibre ? 'Supprimer' : 'Retirer',
        role: 'destructive-text',
        onClick: () => {
          onConfirme?.();
          void retirerAffectation({
            affectationId: affectation.id,
            date: dateIso,
            tourtypeNom: nomTournee,
            ponctuelle: estLibre,
          });
        },
      },
    ],
  });
}

/** « Retirer » : mise à jour optimiste immédiate, `planning.unassign`, notification et rechargement silencieux. */
export async function retirerAffectation(cible = null) {
  const state = getState();
  const depuisFeuille = !cible;
  const sheet = state.affectationSheet;
  const affectationId = cible?.affectationId ?? sheet?.affectationId;
  const dateCible = cible?.date ?? sheet?.date;
  if (!affectationId || (depuisFeuille && sheet?.saving)) return;

  const snapshot = state.planningWeek ? clonerSemaine(state.planningWeek) : null;
  const optimiste = snapshot ? appliquerRetraitOptimiste(snapshot, affectationId) : null;
  const lundiSnapshot = snapshot?.lundi ?? lundiDeIso(dateCible);
  if (optimiste) {
    planningWeekCache.set(lundiSnapshot, optimiste);
    setState({ planningWeek: optimiste });
  }
  if (depuisFeuille) fermerAffectation();

  try {
    await apiRequest('planning.unassign', { id: affectationId });
    invaliderCacheApi('tourtypes.stats');
    const nomTournee = String(cible?.tourtypeNom ?? sheet?.tourtypeNom ?? '').trim();
    const libelleNotif = nomTournee !== ''
      ? (cible?.ponctuelle ? `${nomTournee} supprimée` : `${nomTournee} retirée du planning`)
      : 'Affectation retirée';
    if (depuisFeuille) void show({ icon: 'check', title: libelleNotif });
    notifierBureau(libelleNotif);
    await rechargerSemaine();
  } catch (error) {
    if (snapshot) {
      planningWeekCache.set(lundiSnapshot, snapshot);
      setState({ planningWeek: snapshot });
    }
    notifierBureau(formaterErreurApi(error), { ton: 'warning', duree: 4000 });
  } finally {
    if (typeof window?.dispatchEvent === 'function') {
      window.dispatchEvent(new Event('pl:compteurs-dirty'));
    }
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
    notifierBureau(titre);
    await rechargerSemaine();
  } catch (error) {
    const msg = error?.message ?? 'Copie impossible. Réessayez.';
    void show({ icon: 'warning', title: msg });
    notifierBureau(msg, { ton: 'danger' });
  } finally {
    setState({ planningCopyLoading: false });
  }
}

/** Garde-fou : l'écran Planning est réservé à l'encadrement (admin, dispatcher). */
export function planningAutorise() {
  const role = getUtilisateur()?.role;
  return role === 'admin' || role === 'dispatcher';
}
