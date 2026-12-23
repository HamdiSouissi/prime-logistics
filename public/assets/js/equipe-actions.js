// V1.2 M4d — Actions de l'écran « Équipe » (admin) : liste des comptes et
// feuille d'un compte (création, modification, mot de passe temporaire,
// désactivation). Le serveur fait les contrôles (users.create, users.update,
// users.reset_password, users.deactivate) ; le mot de passe temporaire est
// affiché une seule fois, jamais persisté.

import { apiRequest, formaterErreurApi } from './api.js';
import { confirmDialog } from './ui/dialog.js';
import { show } from './ui/island.js';
import { showToast } from './ui/toast.js';
import { notifierBureau } from './liquid-glass.js';
import { getState, setState, SCREENS } from './state.js';
import { arreterRebondDock, demarrerRebondDock } from './lg-animations.js';

/** Étiquettes des rôles (ordre du segmenté : chauffeur, dispatcher, admin). */
export const ROLE_LABELS = {
  chauffeur: 'Chauffeur',
  preparateur: 'Préparateur',
  dispatcher: 'Dispatcher',
  admin: 'Administrateur',
};

/** Ouvre l'écran Équipe (admin) : conserve les données si déjà chargées et rafraîchit. */
export function ouvrirEquipe() {
  setState({ screen: SCREENS.EQUIPE, compteSheet: null, equipeError: null });
  chargerEquipe();
}

/** Recharge la liste des comptes (users.list). */
export function chargerEquipe() {
  const dejaCharge = Array.isArray(getState().equipeUsers);
  setState({ equipeLoading: true, equipeError: null });
  if (!dejaCharge) demarrerRebondDock('equipe');
  // V1.3 : la semaine (planning.week) et les tournées types (tourtypes.stats) enrichissent
  // les lignes et la fiche ; leur échec ne bloque jamais la liste des comptes.
  const semaine = apiRequest('planning.week', {}).catch(() => null);
  const stats = apiRequest('tourtypes.stats', {}).catch(() => null);
  Promise.all([apiRequest('users.list'), semaine, stats])
    .then(([data, week, tt]) => {
      setState({
        equipeUsers: Array.isArray(data?.users) ? data.users : [],
        equipeSemaine: Array.isArray(week?.days) ? week.days : null,
        equipeTourStats: Array.isArray(tt?.stats) ? tt.stats : null,
        equipeLoading: false,
        equipeError: null,
      });
    })
    .catch((error) => {
      const motif = formaterErreurApi(error);
      if (Array.isArray(getState().equipeUsers)) {
        setState({ equipeLoading: false, equipeError: null });
        notifierBureau(motif, { ton: 'warning', duree: 3500 });
      } else {
        setState({ equipeLoading: false, equipeError: motif });
      }
    })
    .finally(() => {
      if (!dejaCharge) arreterRebondDock('equipe');
    });
}

/** Ouvre la feuille d'un compte (création ou modification). */
export function ouvrirCompte(mode, compte = null) {
  setState({
    compteSheet: mode === 'create'
      ? { mode: 'create', nom: '', email: '', telephone: '', role: 'chauffeur', tempPassword: null, saving: false }
      : {
        mode: 'edit', id: compte.id, nom: compte.nom, email: compte.email,
        telephone: compte.telephone ?? '', role: compte.role,
        actif: compte.actif !== false, tempPassword: null, saving: false,
        // Valeurs d'origine : le bouton « Enregistrer » n'apparaît qu'après une modification.
        origine: { nom: compte.nom, email: compte.email, telephone: compte.telephone ?? '', role: compte.role },
      },
  });
}

/** Ferme la feuille d'un compte, retour à la liste (rechargée si périmée). */
export function fermerCompte() {
  setState({ compteSheet: null });
  // Après une création, la liste a été mise de côté : la recharger.
  if (getState().equipeUsers === null) chargerEquipe();
}

/** Met à jour un champ de la feuille (nom, e-mail, rôle) et re-rend la feuille. */
export function majCompte(champ, valeur) {
  const sheet = getState().compteSheet;
  if (!sheet) return;
  setState({ compteSheet: { ...sheet, [champ]: valeur } });
}

/** Valeur du formulaire prête pour le serveur, ou null si incomplet. */
function payloadCompte(sheet) {
  const nom = typeof sheet.nom === 'string' ? sheet.nom.trim() : '';
  const email = typeof sheet.email === 'string' ? sheet.email.trim() : '';
  if (nom === '' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  // V1.3 : téléphone facultatif (40 caractères max, selon l'API).
  const telephone = typeof sheet.telephone === 'string' ? sheet.telephone.trim().slice(0, 40) : '';
  return { nom, email, telephone, role: sheet.role };
}

/**
 * « Enregistrer » : création (users.create → mot de passe temporaire affiché
 * une seule fois dans la feuille) ou modification (users.update).
 */
export function enregistrerCompte() {
  const sheet = getState().compteSheet;
  if (!sheet || sheet.saving) return;
  const payload = payloadCompte(sheet);
  if (payload === null) return;
  setState({ compteSheet: { ...sheet, saving: true } });
  const action = sheet.mode === 'create' ? 'users.create' : 'users.update';
  const corps = sheet.mode === 'create' ? payload : { id: sheet.id, ...payload };
  apiRequest(action, corps)
    .then((data) => {
      if (sheet.mode === 'create' && data?.invitation === true) {
        showToast('Compte créé. L’e-mail est parti.');
        setState({ compteSheet: null, equipeUsers: null });
        chargerEquipe();
      } else if (sheet.mode === 'create') {
        // Sans e-mail (messagerie absente ou en échec) : le mot de passe temporaire s'affiche dans la feuille, une seule fois.
        setState({
          compteSheet: { ...sheet, saving: false, tempPassword: String(data?.temporary_password ?? ''), id: data?.id != null ? String(data.id) : sheet.id },
          equipeUsers: null, // la liste sera rechargée à la fermeture
        });
      } else {
        setState({ compteSheet: null, equipeUsers: null });
        chargerEquipe();
      }
    })
    .catch((error) => {
      setState({ compteSheet: { ...sheet, saving: false, erreur: error?.message ?? 'Une erreur est survenue. Réessayez.' } });
    });
}

/** « Réinitialiser le mot de passe » : users.reset_password, mot de passe affiché une seule fois. */
export function reinitialiserMotDePasse() {
  const sheet = getState().compteSheet;
  if (!sheet || sheet.mode !== 'edit' || sheet.saving) return;
  setState({ compteSheet: { ...sheet, saving: true } });
  apiRequest('users.reset_password', { id: sheet.id })
    .then((data) => {
      setState({ compteSheet: { ...sheet, saving: false, tempPassword: String(data?.temporary_password ?? '') } });
    })
    .catch((error) => {
      setState({ compteSheet: { ...sheet, saving: false, erreur: error?.message ?? 'Une erreur est survenue. Réessayez.' } });
    });
}

/** « Désactiver le compte » : confirmation puis users.deactivate, retour à la liste. */
export function desactiverCompte() {
  const sheet = getState().compteSheet;
  if (!sheet || sheet.mode !== 'edit' || sheet.saving) return;
  void confirmDialog({
    title: 'Désactiver ce compte ?',
    message: `${sheet.nom} ne pourra plus se connecter. Ses tournées passées sont conservées.`,
    confirmLabel: 'Désactiver',
    danger: true,
  }).then((ok) => {
    if (!ok) return;
    setState({ compteSheet: { ...sheet, saving: true } });
    apiRequest('users.deactivate', { id: sheet.id })
      .then(() => {
        setState({ compteSheet: null, equipeUsers: null });
        chargerEquipe();
      })
      .catch((error) => {
        setState({ compteSheet: { ...sheet, saving: false, erreur: error?.message ?? 'Une erreur est survenue. Réessayez.' } });
      });
  });
}

/** « Copier » du groupe mot de passe temporaire. */
export function copierMotDePasseTemporaire() {
  const mot = getState().compteSheet?.tempPassword;
  if (typeof mot !== 'string' || mot === '') return;
  navigator.clipboard?.writeText(mot).then(
    () => showToast('Mot de passe copié.'),
    () => showToast('Impossible de copier.'),
  );
}

/** « Renvoyer » (invitation en attente) : nouveau mot de passe temporaire, à transmettre. */
export function renvoyerInvitation(compte) {
  // L'e-mail d'abord ; sans messagerie, un mot de passe temporaire (chaîne vide = e-mail parti).
  return apiRequest('users.invitation.renvoyer', { id: compte.id })
    .then((data) => (data?.invitation === true
      ? ''
      : apiRequest('users.reset_password', { id: compte.id }).then((r) => String(r?.temporary_password ?? ''))));
}

/** Retour des écrans Équipe / Données et géolocalisation vers Réglages. */
export function fermerEquipe() {
  setState({ screen: SCREENS.SETTINGS, compteSheet: null });
}
