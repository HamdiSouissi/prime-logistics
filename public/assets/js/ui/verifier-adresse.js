// V1.6.1 — Fenêtre « Vérifier l'adresse » d'une ligne d'import : une nouvelle
// recherche part toujours avant de pouvoir ajouter, et rien n'est ajouté sans
// épingle visible sur la carte.
import { el } from './dom.js';
import { apiRequest } from '../api.js';
import { estBureau } from '../liquid-glass.js';
import { getState } from '../state.js';
import { getEntreprise } from '../auth.js';
import { confirmDialog } from './dialog.js';
import { ouvrirAlerte } from './lg-alert.js';
import { primaryButton, secondaryButton } from './clarte.js';
import { trapFocus } from './focus-trap.js';
import { basculerAjustement, creerCarteApercu, creerEpingle, svgDeplacer } from './carte-epingle.js';

const ETIQUETTES = { numero: 'Numéro exact', rue: 'Rue seulement', ville: 'Ville seulement' };

let fenetreOuverte = null;

function positionDepot() {
  const reglages = getEntreprise()?.reglages ?? null;
  const depot = Number.isFinite(Number(reglages?.depotLat))
    ? { lat: reglages.depotLat, lng: reglages.depotLng }
    : (getState().settings?.depot ?? getState().depot);
  const lat = Number(depot?.lat);
  const lng = Number(depot?.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : [46.6, 2.4];
}

/**
 * @param {object} options
 * @param {object} options.row Ligne du fichier (name, address, lat, lng).
 * @param {(choix: {adresse: string, lat: number, lng: number, manuel: boolean}) => void} options.onValider
 */
export function ouvrirVerificationAdresse({ row, onValider }) {
  fenetreOuverte?.fermer();
  const bureau = estBureau();
  const etat = {
    sequence: 0, enCours: true, resultat: 'attente', options: [], choix: -1,
    epingle: null, deplacee: false, recherchee: '', ajustement: false,
  };
  let carte = null;
  let marqueur = null;
  let libererFocus = null;
  let confirmation = false;
  let fermee = false;

  const champ = el('input', {
    className: bureau ? 'lg-edit-input' : 'va-input',
    attrs: { id: 'va-adresse', type: 'text', maxlength: '200', autocomplete: 'off', 'aria-label': 'Adresse du fichier' },
  });
  champ.value = row.address ?? '';
  const boutonRechercher = el('button', {
    type: 'button', className: 'va-search-btn', text: 'Rechercher',
    on: { click: () => void rechercher() },
  });
  const ligneEtat = el('p', { className: 'va-status', attrs: { role: 'status', 'aria-live': 'polite' } });
  const liste = el('div', { className: 'va-results', attrs: { role: 'radiogroup', 'aria-label': 'Résultats' } });
  const aide = el('p', { className: 'va-help', attrs: { hidden: '' } });

  const boiteCarte = el('div', { className: 'lg-edit-map', attrs: { 'aria-label': 'Position sur la carte' } });
  const attribution = el('span', { className: 'lg-edit-map-attr' });
  const icone = el('span', { className: 'lg-edit-map-btn-ico', attrs: { 'aria-hidden': 'true' } }, [svgDeplacer()]);
  const libelle = el('span', { text: 'Ajuster l’épingle' });
  const boutonAjuster = el('button', { type: 'button', className: 'lg-edit-map-btn' }, [icone, libelle]);

  const bouton = (texte, classeBureau, action, fabrique) => (bureau
    ? el('button', { type: 'button', className: classeBureau, text: texte, on: { click: action } })
    : fabrique(texte, { onClick: action }));
  const boutonAnnuler = bouton('Annuler', 'lg-edit-cancel', () => fermer(), secondaryButton);
  const boutonQuandMeme = bouton('Ajouter quand même', 'lg-edit-cancel va-anyway', () => void ajouterQuandMeme(), secondaryButton);
  const boutonUtiliser = bouton('Utiliser cette adresse', 'lg-edit-save', () => utiliser(), primaryButton);

  const croix = el('button', {
    type: 'button', className: 'va-close', text: '✕', attrs: { 'aria-label': 'Fermer' },
    on: { click: () => fermer() },
  });
  const tete = el('header', { className: 'va-head' }, [
    el('div', { className: 'va-head__txt' }, [
      el('h2', { className: 'va-title', attrs: { id: 'va-title' }, text: 'Vérifier l’adresse' }),
      el('p', { className: 'va-sub', text: row.name || row.proposedName || 'Point sans nom' }),
    ]),
    croix,
  ]);
  const corps = el('div', { className: 'va-body' }, [
    el('label', { className: 'va-label', attrs: { for: 'va-adresse' }, text: 'ADRESSE DU FICHIER' }),
    el('div', { className: 'va-search' }, [champ, boutonRechercher]),
    ligneEtat,
    el('p', { className: 'va-label', text: 'RÉSULTATS' }),
    liste,
    el('div', { className: 'lg-edit-map-wrap va-map' }, [boiteCarte, attribution, boutonAjuster]),
    aide,
  ]);
  const pied = el('div', { className: 'va-foot' }, [boutonAnnuler, boutonQuandMeme, boutonUtiliser]);
  const fenetre = el('div', { className: bureau ? 'lg-edit-modal va-modal' : 'va-modal va-modal--clarte' }, [tete, corps, pied]);
  const fond = el('div', {
    className: bureau ? 'lg-edit-backdrop' : 'va-backdrop',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'va-title' },
    on: { click: (event) => { if (event.target === fond) fermer(); } },
  }, [fenetre]);
  fond.addEventListener('dialogclose', () => { if (!confirmation) fermer(); });

  function fermer() {
    if (fermee) return;
    fermee = true;
    etat.sequence += 1;
    libererFocus?.();
    carte?.remove();
    fond.remove();
    fenetreOuverte = null;
  }

  const champInchange = () => champ.value.trim() === etat.recherchee;
  const choisi = () => etat.options[etat.choix] ?? null;
  const exact = () => Boolean(choisi()?.exact);

  function majBoutons() {
    const option = choisi();
    const pret = !etat.enCours && champInchange() && etat.epingle !== null;
    boutonUtiliser.disabled = !pret || !option || option.precision === 'ville';
    boutonQuandMeme.hidden = !etat.enCours && exact();
    boutonQuandMeme.disabled = !pret || (option?.precision === 'ville' && !etat.deplacee);
    boutonRechercher.disabled = champ.value.trim().length < 3;
  }

  function direEtat(texte, ton = '') {
    ligneEtat.textContent = texte;
    ligneEtat.className = `va-status${ton ? ` va-status--${ton}` : ''}`;
  }

  function majAide() {
    let texte = '';
    if (etat.enCours) texte = '';
    else if (etat.epingle === null) texte = 'Touchez la carte pour poser l’épingle.';
    else if (choisi()?.precision === 'ville' && !etat.deplacee) texte = 'Placez l’épingle au bon endroit pour ajouter ce point.';
    aide.textContent = texte;
    aide.hidden = texte === '';
  }

  function poserEpingle(position, zoom = 16) {
    etat.epingle = position;
    if (carte) {
      if (!marqueur) marqueur = creerEpingle(carte, position);
      else marqueur.setLatLng(position);
      carte.setView(position, zoom, { animate: false });
    }
  }

  function retirerEpingle(centre, zoom) {
    etat.epingle = null;
    marqueur?.remove();
    marqueur = null;
    carte?.setView(centre, zoom, { animate: false });
  }

  function ajuster(actif) {
    etat.ajustement = actif;
    if (carte) basculerAjustement({ carte, boite: boiteCarte, bouton: boutonAjuster, icone, libelle }, actif);
  }

  function presenterEtat() {
    const option = choisi();
    if (etat.resultat === 'panne') direEtat('Recherche indisponible, l’adresse n’a pas pu être vérifiée.', 'warn');
    else if (!option) direEtat('Aucun résultat pour cette adresse.', 'warn');
    else if (option.libelle) direEtat(etat.raison ?? 'Choisissez la position à utiliser.', 'warn');
    else if (option.exact) direEtat('Adresse trouvée', 'ok');
    else if (option.precision === 'ville') direEtat('Seule la ville a été trouvée.', 'warn');
    else if (option.precision === 'rue') direEtat('Numéro introuvable, position approximative', 'warn');
    else direEtat('Adresse proche, à confirmer', 'warn');
    boutonRechercher.textContent = etat.resultat === 'panne' ? 'Réessayer' : 'Rechercher';
  }

  function dessinerListe() {
    liste.replaceChildren(...etat.options.map((option, index) => el('button', {
      type: 'button',
      className: `va-result${index === etat.choix ? ' is-selected' : ''}`,
      attrs: { role: 'radio', 'aria-checked': String(index === etat.choix) },
      on: { click: () => selectionner(index) },
    }, [
      el('span', { className: 'va-result__main', text: option.libelle ? `${option.libelle} — ${option.adresse}` : option.adresse }),
      el('span', { className: 'va-result__meta' }, [
        el('span', { text: option.ville }),
        el('span', { className: `va-tag va-tag--${option.precision}`, text: ETIQUETTES[option.precision] ?? '' }),
      ]),
    ])));
    if (etat.options.length === 0) liste.append(el('p', { className: 'va-empty', text: 'Aucun résultat.' }));
  }

  function selectionner(index) {
    etat.choix = index;
    etat.deplacee = false;
    const option = choisi();
    ajuster(false);
    poserEpingle([option.lat, option.lng], option.precision === 'ville' ? 13 : 16);
    dessinerListe();
    presenterEtat();
    majAide();
    majBoutons();
  }

  async function chercherLigne(adresse, avecFichier) {
    const data = await apiRequest('import.localiser', {
      approfondie: true,
      lignes: [{ cle: String(etat.sequence), adresse, ...(avecFichier ? { lat: row.lat, lng: row.lng } : {}) }],
    });
    return data?.lignes?.[0] ?? null;
  }

  async function rechercher() {
    const adresse = champ.value.trim();
    if (adresse.length < 3) return;
    const sequence = ++etat.sequence;
    Object.assign(etat, { enCours: true, recherchee: adresse, options: [], choix: -1, deplacee: false, resultat: 'attente' });
    ajuster(false);
    retirerEpingle(positionDepot(), 11);
    liste.replaceChildren();
    direEtat('Recherche de l’adresse…');
    majAide();
    majBoutons();

    let ligne = null;
    try {
      ligne = await chercherLigne(adresse, adresse === String(row.address ?? '').trim());
    } catch {
      ligne = null;
    }
    if (sequence !== etat.sequence) return; // réponse d'une ancienne recherche : ignorée

    etat.enCours = false;
    etat.resultat = !ligne || ligne.statut === 'erreur' ? 'panne' : ligne.statut;
    etat.raison = ligne?.raison ?? null;
    etat.options = ligne?.options ?? [];
    const position = ligne?.position ?? null;
    if (etat.options.length > 0) {
      const indexExact = etat.options.findIndex((option) => option.exact && !option.libelle);
      etat.choix = indexExact >= 0 ? indexExact : 0;
      const option = choisi();
      // Coordonnées du fichier retenues par le serveur : elles priment sur celles du résultat.
      const point = position ? [position.lat, position.lng] : [option.lat, option.lng];
      poserEpingle(point, option.precision === 'ville' && !position ? 13 : 16);
    } else if (position) {
      poserEpingle([position.lat, position.lng]);
    } else {
      // Aucun résultat : carte sur la ville du code postal, sinon sur le dépôt, sans épingle.
      const lieu = adresse.match(/\b\d{5}\b.*$/);
      if (lieu && etat.resultat !== 'panne') {
        try {
          const ville = (await chercherLigne(lieu[0], false))?.options?.[0];
          if (sequence !== etat.sequence) return;
          if (ville) carte?.setView([ville.lat, ville.lng], 13, { animate: false });
        } catch {
          if (sequence !== etat.sequence) return;
        }
      }
      ajuster(true);
    }
    dessinerListe();
    presenterEtat();
    majAide();
    majBoutons();
  }

  function valider(manuel) {
    const [lat, lng] = etat.epingle;
    const option = choisi();
    const adresse = !manuel && option && !option.libelle ? option.adresse : etat.recherchee;
    fermer();
    onValider({ adresse, lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), manuel });
  }

  function utiliser() {
    if (!boutonUtiliser.disabled) valider(false);
  }

  async function ajouterQuandMeme() {
    if (boutonQuandMeme.disabled) return;
    const titre = 'Ajouter ce point sans adresse vérifiée ?';
    const message = 'Le chauffeur sera guidé vers l’épingle de la carte. Vérifiez qu’elle est au bon endroit.';
    const sequence = etat.sequence;
    confirmation = true;
    libererFocus?.();
    const accepte = bureau
      ? await new Promise((resolve) => {
        let reponse = false;
        ouvrirAlerte({
          icone: 'warning',
          titre,
          message,
          boutons: [
            { libelle: 'Revoir la position', role: 'cancel' },
            { libelle: 'Ajouter quand même', role: 'default', onClick: ({ fermer: clore }) => { reponse = true; clore(); } },
          ],
          onFermer: () => resolve(reponse),
        });
      })
      : await confirmDialog({ title: titre, message, confirmLabel: 'Ajouter quand même', cancelLabel: 'Revoir la position' });
    confirmation = false;
    if (fermee || sequence !== etat.sequence) return;
    if (accepte) valider(true);
    else libererFocus = trapFocus(fenetre);
  }

  champ.addEventListener('input', () => {
    if (!champInchange()) {
      etat.sequence += 1;
      etat.enCours = false;
      direEtat('Adresse modifiée : relancez la recherche.');
    }
    majBoutons();
  });
  champ.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    void rechercher();
  });
  boutonAjuster.addEventListener('click', () => ajuster(!etat.ajustement));

  document.body.append(fond);
  carte = creerCarteApercu(boiteCarte, attribution, positionDepot(), 11);
  if (carte) {
    carte.on('click', (event) => {
      if (etat.enCours || !etat.ajustement) return;
      etat.deplacee = true;
      poserEpingle([Number(event.latlng.lat.toFixed(6)), Number(event.latlng.lng.toFixed(6))], carte.getZoom());
      majAide();
      majBoutons();
    });
  } else {
    boutonAjuster.hidden = true;
  }
  libererFocus = trapFocus(fenetre);
  fenetreOuverte = { fermer };
  window.setTimeout(() => carte?.invalidateSize(), 260);
  void rechercher();
}
