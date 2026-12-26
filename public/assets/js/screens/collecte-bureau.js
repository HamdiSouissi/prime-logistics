// V1.7.0.5 — Écrans bureau Collecte (EB1 Collectes du jour, EB2 Nouvelle demande,
// EB3 À reprogrammer, EB4 Écart au dépôt, EB6 Bordereau PDF, EB8 Mobile bureau).
// Appelé par `screens/colis.js` quand le module `demandes` est ouvert.
import { apiRequest } from '../api.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import { SCREENS, getState, setState } from '../state.js';
import { clear, el } from '../ui/dom.js';
import { dateLocaleIso } from '../ui/format.js';
import { getMapInstance } from '../map.js';
import { demanderChoix, enteteFeuille, fermerFeuille, iconeLv, ouvrirFeuille } from '../livraison/ui.js';
import { couleurTournee } from '../bureau-format.js';

let racine = null;
let calqueSansTournee = null;
let jour = dateLocaleIso();
let onglet = 'jour'; // 'jour' | 'reprog' | 'ecarts'
let filtre = ''; // '' | 'a_venir' | 'enlevee' | 'partielle' | 'echec'
let recherche = '';
let donnees = null;
let ecartsData = { liste: [], compteurs: { ouvert: 0 } };
let erreur = '';
const selectionReprog = new Set(); // 'u:<id>' | 'd:<id>'
let selectionInitialisee = false;
let dateReprog = '';

const MOTIFS_NON_PRECOCHES = ['rien à enlever', 'emballage non conforme'];

function isoLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function demainIso() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return isoLocal(d);
}

function formaterJourCourt(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  const s = d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  return s.charAt(0).toLocaleUpperCase('fr-FR') + s.slice(1);
}

function formaterJourLong(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' });
}

function formaterCreneau(deb, fin) {
  const fmt = (h) => {
    if (!h) return '';
    const [hh, mm] = String(h).slice(0, 5).split(':');
    return mm === '00' ? `${Number(hh)} h` : `${Number(hh)} h ${mm}`;
  };
  if (deb && fin) return `${fmt(deb)} – ${fmt(fin)}`;
  if (fin) return `Avant ${fmt(fin)}`;
  if (deb) return `Dès ${fmt(deb)}`;
  return 'Sans créneau';
}

function formaterHeure(iso) {
  if (!iso) return '';
  const s = String(iso);
  return s.length >= 16 ? s.slice(11, 16) : s.slice(0, 5);
}

function sansAccents(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function notifier(msg, ton = 'success') {
  notifierBureau(msg, { ton });
}

async function charger() {
  const demande = jour;
  try {
    const [repDem, repSig] = await Promise.all([
      apiRequest('demandes.liste', { date: demande }),
      apiRequest('signalements.liste', { page: 1 }).catch(() => ({ signalements: [], compteurs: { ouvert: 0 } })),
    ]);
    if (demande !== jour) return;
    donnees = repDem;
    ecartsData = {
      liste: Array.isArray(repSig?.signalements) ? repSig.signalements : [],
      compteurs: repSig?.compteurs ?? { ouvert: 0 },
    };
    erreur = '';
    if (!selectionInitialisee) {
      initialiserSelectionReprog();
      selectionInitialisee = true;
    }
  } catch (e) {
    erreur = e?.message || 'Impossible de charger les collectes.';
  }
  if (racine && !racine.hidden) dessiner();
}

function initialiserSelectionReprog() {
  selectionReprog.clear();
  for (const u of donnees?.a_reprogrammer ?? []) {
    const m = sansAccents(u.motif || '');
    const exclure = MOTIFS_NON_PRECOCHES.some((k) => m.includes(sansAccents(k)));
    if (!exclure) selectionReprog.add(`u:${u.id}`);
  }
  for (const d of donnees?.demandes_passees_non_visitees ?? []) {
    selectionReprog.add(`d:${d.id}`);
  }
}

function dessinerCerclesCollecte() {
  retirerCerclesCollecte();
  const carte = getMapInstance();
  const L = window.L;
  if (!carte || !L || jour < dateLocaleIso()) return;
  const ids = new Set(donnees?.points_non_affectes ?? []);
  if (ids.size === 0) return;
  const coords = new Map();
  for (const s of getState().stops ?? []) {
    const lid = s.placeId ?? s.id;
    if (lid && s.lat != null && s.lng != null) coords.set(lid, { lat: Number(s.lat), lng: Number(s.lng) });
  }
  const points = [];
  for (const d of donnees?.demandes ?? []) {
    if (!ids.has(d.lieu_id)) continue;
    const p = (d.point?.lat != null && d.point?.lng != null) ? d.point : coords.get(d.lieu_id);
    if (p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng))) points.push(p);
  }
  if (points.length === 0) return;
  calqueSansTournee = L.layerGroup(points.map((p) => L.marker([p.lat, p.lng], {
    icon: L.divIcon({ className: 'co-cercle', iconSize: [22, 22], iconAnchor: [11, 11] }),
    interactive: false,
    keyboard: false,
    zIndexOffset: 1200,
  }))).addTo(carte);
}

function retirerCerclesCollecte() {
  calqueSansTournee?.remove();
  calqueSansTournee = null;
}

export function quitterCollecteBureau() {
  retirerCerclesCollecte();
}

/** Ouvre EB6 — Aperçu et envoi du bordereau PDF. */
export async function ouvrirBordereauBureau(bordereauId) {
  let detail;
  try {
    const rep = await apiRequest('bordereaux.detail', { id: bordereauId });
    detail = rep?.bordereau;
  } catch (e) {
    notifier(e?.message || 'Bordereau introuvable.', 'danger');
    return;
  }
  if (!detail) return;

  let tagEtat;
  if (detail.envoye_le) tagEtat = el('span', { className: 'lv-tag t-g', text: `Envoyé à ${formaterHeure(detail.envoye_le)}` });
  else if (!detail.signature_recue) tagEtat = el('span', { className: 'lv-tag t-o', text: 'En attente de la signature' });
  else if (detail.tentatives > 0) tagEtat = el('span', { className: 'lv-tag t-r', text: 'Échec de l’envoi' });
  else if (!detail.email) tagEtat = el('span', { className: 'lv-tag t-n', text: 'Sans e-mail' });
  else tagEtat = el('span', { className: 'lv-tag t-o', text: 'En attente d’envoi' });

  const emailInput = el('input', {
    className: 'en-champ-bureau',
    attrs: { type: 'email', placeholder: 'adresse@expediteur.fr', value: detail.email || '' },
  });
  emailInput.value = detail.email || '';

  let entree = null;
  const entete = enteteFeuille(`Bordereau ${detail.numero}`, { tag: tagEtat, fermer: () => fermerFeuille(entree) });
  const corps = el('div', { className: 'lv-body' }, [
    el('div', { className: 'en-papier' }, [
      el('div', { className: 'en-papier__tete' }, [
        el('div', { className: 'lv-grow' }, [
          el('div', { className: 'en-papier__titre', text: 'Bordereau d’enlèvement' }),
          el('div', { className: 'lv-sub', text: `N° ${detail.numero}` }),
        ]),
        el('div', { className: 'en-papier__date' }, [
          el('div', { text: detail.date_affichage || detail.date }),
          el('div', { text: detail.heures || '' }),
        ]),
      ]),
      el('div', { className: 'en-papier__meta' }, [
        el('span', { className: 'lv-sub', text: 'Expéditeur' }),
        el('b', { text: [detail.expediteur?.nom, detail.expediteur?.adresse].filter(Boolean).join(', ') }),
      ]),
      el('div', { className: 'en-papier__meta' }, [
        el('span', { className: 'lv-sub', text: 'Transporteur' }),
        el('b', { text: detail.transporteur?.nom || '—' }),
      ]),
      el('div', { className: 'en-papier__meta' }, [
        el('span', { className: 'lv-sub', text: 'Chauffeur' }),
        el('b', { text: detail.chauffeur || '—' }),
      ]),
      el('table', { className: 'en-papier__table' }, [
        el('thead', {}, [el('tr', {}, [
          el('th', { text: 'Unité' }), el('th', { text: 'Contenu' }), el('th', { className: 'is-num', text: 'Poids' }),
        ])]),
        el('tbody', {}, (detail.lignes || []).map((l) => el('tr', {}, [
          el('td', { className: 'co-code', text: l.codes }),
          el('td', { text: [l.contenu, l.reserve ? `Réserve : ${l.reserve}` : null].filter(Boolean).join(' · ') }),
          el('td', { className: 'is-num', text: l.poids }),
        ]))),
      ]),
      el('div', { className: 'en-papier__total' }, [
        el('b', { className: 'lv-grow', text: `${detail.total_unites} unité${detail.total_unites > 1 ? 's' : ''}` }),
        el('b', { text: detail.total_poids }),
      ]),
      detail.reserve_globale ? el('div', { className: 'en-papier__reserve', text: `Réserve : ${detail.reserve_globale}` }) : null,
      el('div', { className: 'en-papier__sig' }, [
        detail.signature_media_id
          ? el('img', {
            className: 'en-papier__sig-img',
            attrs: { src: `api/index.php?action=medias.get&id=${encodeURIComponent(detail.signature_media_id)}`, alt: 'Signature de l’expéditeur' },
          })
          : null,
        el('div', {}, [
          el('b', { text: detail.expediteur?.contact || '—' }),
          detail.signe_le ? el('div', { className: 'lv-sub', text: `Signé le ${detail.signe_le}` }) : null,
        ]),
      ]),
    ]),
    el('label', { className: 'co-bloc' }, [
      el('span', { className: 'lv-sub', text: 'Destinataire pour renvoi par e-mail' }),
      emailInput,
    ]),
  ]);
  const pied = el('div', { className: 'lv-foot' }, [
    el('button', {
      type: 'button', className: 'lv-pill w', text: 'Renvoyer',
      on: {
        click: async () => {
          const dest = emailInput.value.trim();
          if (!dest) { notifier('Saisissez une adresse e-mail.', 'danger'); return; }
          try {
            await apiRequest('bordereaux.envoyer', { id: detail.id, email: dest });
            notifier(`Bordereau envoyé à ${dest}`);
            fermerFeuille(entree);
            void charger();
          } catch (e) {
            notifier(e?.message || 'Envoi impossible.', 'danger');
          }
        },
      },
    }),
    el('button', {
      type: 'button', className: 'lv-pill k', text: 'Télécharger le PDF',
      on: {
        click: () => window.open(`api/index.php?action=bordereaux.pdf&id=${encodeURIComponent(detail.id)}`, '_blank', 'noopener'),
      },
    }),
  ]);
  entree = ouvrirFeuille([entete, corps, pied], { label: `Bordereau ${detail.numero}`, fermable: true });
  entree.sheet.classList.add('co-modale', 'en-modale-md');
}

/** Ouvre EB4 — Détail et traitement d'un écart au dépôt. */
async function ouvrirEcart(signalementId) {
  let rep;
  try {
    rep = await apiRequest('signalements.ouvrir', { id: signalementId });
  } catch (e) {
    notifier(e?.message || 'Écart introuvable.', 'danger');
    return;
  }
  const s = rep?.signalement;
  const ecart = rep?.ecart ?? {};
  const suivi = Array.isArray(rep?.suivi) ? rep.suivi : [];
  if (!s) return;
  const dansListe = (ecartsData.liste || []).find((x) => x.id === s.id);
  if (dansListe && dansListe.statut !== s.statut) {
    dansListe.statut = s.statut;
    dessiner();
  }

  const clos = s.statut === 'clos';
  const code = ecart.code || (s.bacs?.[0] ?? '');
  const situationTxt = (ecart.depot_etat || s.motif) === 'remis_tiers' ? 'Remise à un tiers' : 'Introuvable au déchargement';
  const contenuTxt = [ecart.contenu, ecart.poids_g ? `${(ecart.poids_g / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} kg` : null].filter(Boolean).join(' · ') || '—';

  const suiteInput = el('textarea', {
    className: 'en-textarea-bureau',
    attrs: {
      rows: '4',
      maxlength: '500',
      placeholder: 'Ex. : retrouvée le lendemain, expéditeur prévenu',
      ...(clos ? { readonly: 'readonly', disabled: 'disabled' } : {}),
    },
  });
  suiteInput.value = s.suite || '';
  const btnClore = el('button', {
    type: 'button', className: 'lv-pill off', text: 'Clore l’écart',
    attrs: { disabled: 'disabled' },
  });
  suiteInput.addEventListener('input', () => {
    const pret = suiteInput.value.trim().length >= 3;
    btnClore.disabled = !pret;
    btnClore.className = `lv-pill ${pret ? 'k' : 'off'}`;
  });

  // Parcours lu dans les vraies données (aucun mot interne affiché brut)
  const LIBELLES_GENRE = {
    signale: 'Écart signalé',
    prevenu: 'Bureau prévenu',
    ouvert: 'Écart ouvert par le bureau',
    corrige: 'Écart mis à jour',
    signe: 'Signé par le destinataire',
    lettre: 'Ajoutée à la lettre de voiture',
    retrouve: 'Unité retrouvée',
    clos: 'Écart clos',
  };
  const etapesParcours = [];
  if (ecart.enlevee_le) {
    etapesParcours.push({ h: formaterHeure(ecart.enlevee_le), txt: 'Enlevée' });
  }
  for (const item of suivi) {
    const lib = item.detail || LIBELLES_GENRE[item.genre] || 'Suivi enregistré';
    etapesParcours.push({
      h: formaterHeure(item.fait_le),
      txt: [lib, item.auteur_nom ? `(${item.auteur_nom})` : null].filter(Boolean).join(' '),
    });
  }

  const photoBloc = ecart.photo_ensemble_id
    ? el('div', { className: 'lv-card en-ecart-photo' }, [
      el('img', { attrs: { src: `api/index.php?action=medias.get&id=${encodeURIComponent(ecart.photo_ensemble_id)}`, alt: 'Photo à l’enlèvement' } }),
      el('div', { className: 'lv-sub', text: `Photo à l’enlèvement · ${s.lieu_nom || ''}` }),
    ])
    : el('div', { className: 'lv-card en-ecart-photo en-ecart-photo--vide' }, [
      el('span', { className: 'lv-sub', text: 'Aucune photo d’ensemble disponible' }),
    ]);

  const infoRow = (k, v) => el('div', { className: 'lv-row' }, [
    el('span', { className: 'en-meta-k', text: k }),
    el('span', { className: 'lv-grow pa-fort', text: v || '—' }),
  ]);

  let entree = null;
  const titreEcart = `${(ecart.depot_etat || s.motif) === 'remis_tiers' ? 'Remise à un tiers' : 'Unité introuvable'} · ${code}`;
  const tagEcart = el('span', {
    className: `lv-tag ${clos ? 't-g' : (s.statut === 'en_cours' ? 't-o' : 't-r')}`,
    text: clos ? 'Clos' : (s.statut === 'en_cours' ? 'En cours' : 'Nouveau'),
  });
  const entete = enteteFeuille(titreEcart, { tag: tagEcart, fermer: () => fermerFeuille(entree) });
  const corps = el('div', { className: 'lv-body' }, [
    el('div', { className: 'en-ecart-grille' }, [
      photoBloc,
      el('div', { className: 'lv-card co-carte' }, [
        infoRow('Expéditeur', s.lieu_nom),
        infoRow('Contenu', contenuTxt),
        infoRow('Chauffeur', [s.chauffeur_nom, s.tournee_nom].filter(Boolean).join(' · ')),
        infoRow('Situation', situationTxt),
        infoRow('Note', s.note),
      ]),
    ]),
    el('div', { className: 'en-ecart-grille' }, [
      el('div', { className: 'en-champ-bloc' }, [
        el('div', { className: 'lv-cap' }, [el('span', { text: 'PARCOURS DE L’UNITÉ' })]),
        el('div', { className: 'lv-card co-carte' }, etapesParcours.map((p) => el('div', { className: 'lv-row' }, [
          el('span', { className: 'lv-sub', text: p.h || '—' }),
          el('span', { className: 'lv-grow', text: p.txt }),
        ]))),
      ]),
      el('label', { className: 'en-champ-bloc' }, [
        el('div', { className: 'lv-cap' }, [el('span', { text: 'SUITE DONNÉE' }), el('span', { text: clos ? 'Lecture seule' : 'Obligatoire pour clore' })]),
        suiteInput,
      ]),
    ]),
  ]);
  const pied = clos ? el('div', { className: 'lv-foot' }, [
    el('button', { type: 'button', className: 'lv-pill w', text: 'Fermer', on: { click: () => fermerFeuille(entree) } }),
  ]) : el('div', { className: 'lv-foot' }, [
    el('button', {
      type: 'button', className: 'lv-pill w', text: 'Unité retrouvée',
      on: {
        click: async () => {
          try {
            await apiRequest('ecarts.retrouver', { id: s.id });
            notifier('Unité marquée retrouvée et écart clos.');
            fermerFeuille(entree);
            void charger();
          } catch (e) {
            notifier(e?.message || 'Action impossible.', 'danger');
          }
        },
      },
    }),
    btnClore,
  ]);

  btnClore.addEventListener('click', async () => {
    const suite = suiteInput.value.trim();
    if (suite.length < 3) return;
    try {
      await apiRequest('signalements.clore', { id: s.id, suite });
      notifier('Écart clos.');
      fermerFeuille(entree);
      void charger();
    } catch (e) {
      notifier(e?.message || 'Clôture impossible.', 'danger');
    }
  });

  entree = ouvrirFeuille([entete, corps, pied], { label: `Écart ${code}`, fermable: true });
  entree.sheet.classList.add('co-modale', 'en-modale-lg');
}

/** Ouvre EB2 — Créer ou modifier une demande d'enlèvement. */
export async function ouvrirDemandeForm(existante = null) {
  let points = [];
  try {
    const rep = await apiRequest('places.list');
    points = (rep?.places ?? rep ?? []).filter((p) => !p.archive);
  } catch {
    points = [];
  }

  let lieuId = existante?.lieu_id || '';
  let nouveauMode = false;
  let dateVal = existante?.date || jour;
  let repeter = Boolean(existante?.serie_id);

  // Regroupe les unités attendues par contenu et poids (tolérance 1 g pour la répartition entière).
  const grouperUnites = (liste) => {
    const groupes = [];
    for (const u of liste) {
      const contenu = String(u.libelle ?? '').trim();
      const poidsG = u.poids_g !== null && u.poids_g !== undefined ? Number(u.poids_g) : null;
      const exist = groupes.find((g) => g.contenu === contenu
        && ((g.poidsRef === null && poidsG === null)
          || (g.poidsRef !== null && poidsG !== null && Math.abs(g.poidsRef - poidsG) <= 1)));
      if (exist) {
        exist.nombre += 1;
        exist.ids.push(u.id);
        if (poidsG !== null) exist.poidsTotalG += poidsG;
      } else {
        groupes.push({
          contenu,
          nombre: 1,
          poidsRef: poidsG,
          poidsTotalG: poidsG ?? 0,
          aPoids: poidsG !== null,
          ids: [u.id],
        });
      }
    }
    return groupes.map((g) => ({
      contenu: g.contenu,
      nombre: g.nombre,
      poids_kg: g.aPoids ? String(Math.round((g.poidsTotalG / 1000) * 1000) / 1000).replace('.', ',') : '',
      ids: g.ids,
    }));
  };
  const attenduesExist = (existante?.unites || []).filter((u) => u.statut === 'attendu');
  const lignesInit = attenduesExist.length
    ? grouperUnites(attenduesExist)
    : [{ contenu: 'Carton', nombre: 1, poids_kg: '', ids: [] }];
  let lignes = lignesInit.map((l) => ({ ...l, ids: [...(l.ids || [])] }));

  const selectLieu = el('select', { className: 'en-champ-bureau' }, [
    el('option', { attrs: { value: '' }, text: 'Choisir un expéditeur…' }),
    ...points.map((p) => el('option', { attrs: { value: p.id }, text: `${p.nom} · ${p.adresse || ''}` })),
    el('option', { attrs: { value: '__nouveau__' }, text: '+ Nouvel expéditeur…' }),
  ]);
  selectLieu.value = lieuId;
  if (existante) selectLieu.disabled = true;

  const npNom = el('input', { className: 'en-champ-bureau', attrs: { type: 'text', placeholder: 'Nom de l’expéditeur' } });
  const npAdresse = el('input', { className: 'en-champ-bureau', attrs: { type: 'text', placeholder: 'Numéro, rue, code postal, ville' } });
  const npTrouvee = el('div', { className: 'co-trouvee', attrs: { role: 'status' } });
  let npPosition = null;
  const verifierAdresse = async () => {
    const saisie = npAdresse.value.trim();
    if (saisie.length < 3) return null;
    if (npPosition?.saisie === saisie) return npPosition.resultat;
    npTrouvee.textContent = 'Recherche de l’adresse…';
    const data = await apiRequest('import.localiser', { lignes: [{ cle: '0', adresse: saisie, lat: null, lng: null }] });
    const reponse = data?.lignes?.[0];
    const resultat = reponse?.statut === 'trouvee' && reponse.position ? reponse.position : null;
    npPosition = { saisie, resultat };
    if (npAdresse.value.trim() === saisie) {
      if (resultat) {
        npTrouvee.replaceChildren(iconeLv('coche', { taille: 14, couleur: '#1E6B32', epaisseur: 3 }), el('span', { text: 'Adresse trouvée' }));
      } else {
        npTrouvee.textContent = 'Adresse introuvable — précisez la rue, le code postal et la ville.';
      }
    }
    return resultat;
  };
  npAdresse.addEventListener('input', () => { npPosition = null; npTrouvee.replaceChildren(); });
  npAdresse.addEventListener('change', () => { void verifierAdresse().catch(() => { npTrouvee.textContent = ''; }); });
  const npBloc = el('div', { className: 'en-nouveau-point' }, [npNom, npAdresse, npTrouvee]);
  npBloc.hidden = true;

  const dateInput = el('input', { className: 'en-champ-bureau', attrs: { type: 'date', value: dateVal } });
  dateInput.value = dateVal;
  const debInput = el('input', { className: 'en-champ-bureau', attrs: { type: 'time', value: existante?.creneau_debut || '' } });
  debInput.value = existante?.creneau_debut || '';
  const finInput = el('input', { className: 'en-champ-bureau', attrs: { type: 'time', value: existante?.creneau_fin || '' } });
  finInput.value = existante?.creneau_fin || '';
  const emailInput = el('input', { className: 'en-champ-bureau', attrs: { type: 'email', placeholder: 'atelier@exemple.fr', value: existante?.email_demande || existante?.email || '' } });
  emailInput.value = existante?.email_demande || existante?.email || '';
  const consigneInput = el('input', { className: 'en-champ-bureau', attrs: { type: 'text', maxlength: '200', placeholder: 'Ex. : sonner à l’atelier, porte bleue' } });
  consigneInput.value = existante?.consigne || '';

  const resumeUnites = el('span', { className: 'lv-sub' });
  const carteLignes = el('div', { className: 'lv-card co-carte' });
  const btnEnreg = el('button', { type: 'button', className: 'lv-pill k' });
  let entreeForm = null;

  const majBoutonDate = () => {
    btnEnreg.textContent = `Enregistrer pour ${formaterJourLong(dateInput.value)}`;
  };
  dateInput.addEventListener('input', majBoutonDate);
  majBoutonDate();

  selectLieu.addEventListener('change', () => {
    nouveauMode = selectLieu.value === '__nouveau__';
    lieuId = nouveauMode ? '' : selectLieu.value;
    npBloc.hidden = !nouveauMode;
    if (!nouveauMode && lieuId && !emailInput.value.trim()) {
      const p = points.find((x) => x.id === lieuId);
      if (p?.email) emailInput.value = p.email;
    }
  });

  const peindreLignes = () => {
    const totN = lignes.reduce((s, l) => s + (Number(l.nombre) || 0), 0);
    const totKg = lignes.reduce((s, l) => s + (parseFloat(String(l.poids_kg || '0').replace(',', '.')) || 0), 0);
    resumeUnites.textContent = `${totN} unité${totN > 1 ? 's' : ''}${totKg > 0 ? ` · ${totKg.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} kg` : ''}`;

    const rows = lignes.map((l, idx) => {
      const inpCont = el('input', { className: 'en-ligne-inp', attrs: { type: 'text', placeholder: 'Contenu', value: l.contenu || '' } });
      inpCont.value = l.contenu || '';
      inpCont.addEventListener('input', () => { l.contenu = inpCont.value; });
      const inpKg = el('input', { className: 'en-ligne-kg', attrs: { type: 'text', inputmode: 'decimal', placeholder: 'kg', value: l.poids_kg || '' } });
      inpKg.value = l.poids_kg || '';
      inpKg.addEventListener('input', () => { l.poids_kg = inpKg.value; peindreResume(); });
      return el('div', { className: 'lv-row en-ligne-demande' }, [
        inpCont,
        inpKg,
        el('div', { className: 'en-stepper en-stepper--sm' }, [
          el('button', { type: 'button', text: '−', on: { click: () => { if (l.nombre > 1) { l.nombre -= 1; if (l.ids?.length > l.nombre) l.ids.pop(); peindreLignes(); } else if (lignes.length > 1) { lignes.splice(idx, 1); peindreLignes(); } } } }),
          el('b', { text: String(l.nombre) }),
          el('button', { type: 'button', text: '+', on: { click: () => { if (totN < 200) { l.nombre += 1; peindreLignes(); } } } }),
        ]),
      ]);
    });
    rows.push(el('button', {
      type: 'button', className: 'lv-row en-ajout-imprevue', text: '+ Ajouter une ligne',
      on: { click: () => { if (totN < 200) { lignes.push({ contenu: '', nombre: 1, poids_kg: '' }); peindreLignes(); } } },
    }));
    carteLignes.replaceChildren(...rows);
  };
  const peindreResume = () => {
    const totN = lignes.reduce((s, l) => s + (Number(l.nombre) || 0), 0);
    const totKg = lignes.reduce((s, l) => s + (parseFloat(String(l.poids_kg || '0').replace(',', '.')) || 0), 0);
    resumeUnites.textContent = `${totN} unité${totN > 1 ? 's' : ''}${totKg > 0 ? ` · ${totKg.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} kg` : ''}`;
  };
  peindreLignes();

  const swRepeter = el('button', {
    type: 'button',
    className: 'lv-row',
    attrs: { role: 'switch', 'aria-checked': String(repeter) },
    on: {
      click: () => {
        repeter = !repeter;
        swRepeter.setAttribute('aria-checked', String(repeter));
        swRepeter.querySelector('.en-switch')?.classList.toggle('is-on', repeter);
      },
    },
  }, [
    el('span', { className: 'lv-grow pa-fort', text: 'Répéter chaque semaine' }),
    el('span', { className: `en-switch${repeter ? ' is-on' : ''}` }, [el('i')]),
  ]);

  const envoyer = async (extras = {}) => {
    if (!nouveauMode && !lieuId) { notifier('Choisissez un expéditeur.', 'danger'); return; }
    let nouveauPoint = null;
    if (nouveauMode) {
      const nomSaisi = npNom.value.trim();
      const adrSaisie = npAdresse.value.trim();
      if (!nomSaisi || !adrSaisie) {
        notifier('Nom et adresse de l’expéditeur requis.', 'danger');
        return;
      }
      let pos = null;
      try {
        pos = await verifierAdresse();
      } catch {
        pos = null;
      }
      if (!pos || !Number.isFinite(Number(pos.lat)) || !Number.isFinite(Number(pos.lng))) {
        notifier('Adresse introuvable : précisez le numéro, la rue, le code postal et la ville.', 'danger');
        return;
      }
      nouveauPoint = { nom: nomSaisi, adresse: adrSaisie, lat: Number(pos.lat), lng: Number(pos.lng) };
    }
    if (debInput.value && finInput.value && finInput.value <= debInput.value) {
      notifier('La fin du créneau doit être après le début.', 'danger');
      return;
    }
    const payload = {
      ...(existante ? { id: existante.id } : {}),
      ...(nouveauMode ? { nouveau_point: nouveauPoint } : { lieu_id: lieuId }),
      date: dateInput.value,
      creneau_debut: debInput.value || null,
      creneau_fin: finInput.value || null,
      email: emailInput.value.trim() || null,
      consigne: consigneInput.value.trim() || null,
      unites: lignes.map((l) => ({
        contenu: l.contenu?.trim() || null,
        nombre: Number(l.nombre) || 1,
        poids_kg: l.poids_kg?.trim() || null,
        ...(l.ids?.length ? { ids: l.ids } : {}),
      })),
      repeter,
      arreter_repetition: Boolean(existante?.serie_id && !repeter),
      ...extras,
    };
    try {
      const rep = await apiRequest('demandes.save', payload);
      notifier(rep?.message || (existante ? 'Demande mise à jour.' : 'Demande enregistrée.'));
      fermerFeuille(entreeForm);
      jour = dateInput.value;
      void charger();
    } catch (e) {
      if (e?.code === 'CRENEAU_CONFLIT') {
        const d = e.details || {};
        const ex = formaterCreneau(d.creneau_existant?.debut, d.creneau_existant?.fin);
        const nv = formaterCreneau(d.creneau_nouveau?.debut, d.creneau_nouveau?.fin);
        const choix = await demanderChoix({
          titre: 'Créneau à garder',
          message: `Une demande existe déjà ce jour (${ex}). Quel créneau voulez-vous conserver ?`,
          boutons: [
            { valeur: 'existant', texte: `Garder ${ex}`, ton: 'secondaire' },
            { valeur: 'nouveau', texte: `Remplacer par ${nv}`, ton: 'principal' },
          ],
        });
        if (!choix) return;
        await envoyer({ choix_creneau: choix });
        return;
      }
      notifier(e?.message || 'Enregistrement impossible.', 'danger');
    }
  };

  btnEnreg.addEventListener('click', async () => {
    if (existante?.serie_id && repeter) {
      const choix = await demanderChoix({
        titre: 'Appliquer la modification',
        message: 'Cette demande se répète chaque semaine. Que voulez-vous modifier ?',
        boutons: [
          { valeur: 'date', texte: 'Cette date seulement', ton: 'secondaire' },
          { valeur: 'suivantes', texte: 'Toutes les suivantes', ton: 'principal' },
        ],
      });
      if (!choix) return;
      void envoyer({ portee: choix });
      return;
    }
    void envoyer();
  });

  const titreForm = existante ? 'Modifier la demande' : 'Nouvelle demande d’enlèvement';
  const enteteForm = enteteFeuille(titreForm, { fermer: () => fermerFeuille(entreeForm) });
  const corpsForm = el('div', { className: 'lv-body' }, [
    el('label', { className: 'co-bloc' }, [el('span', { className: 'en-lbl', text: 'Expéditeur' }), selectLieu]),
    npBloc,
    el('div', { className: 'en-grille-3' }, [
      el('label', { className: 'co-bloc' }, [el('span', { className: 'en-lbl', text: 'Date' }), dateInput]),
      el('label', { className: 'co-bloc' }, [el('span', { className: 'en-lbl', text: 'De' }), debInput]),
      el('label', { className: 'co-bloc' }, [el('span', { className: 'en-lbl', text: 'À' }), finInput]),
    ]),
    el('div', { className: 'en-champ-bloc' }, [
      el('div', { className: 'lv-cap' }, [el('span', { text: 'Unités à enlever' }), resumeUnites]),
      carteLignes,
    ]),
    el('label', { className: 'co-bloc' }, [el('span', { className: 'en-lbl', text: 'E-mail pour le bordereau (facultatif)' }), emailInput]),
    el('label', { className: 'co-bloc' }, [el('span', { className: 'en-lbl', text: 'Consigne au chauffeur (facultatif)' }), consigneInput]),
    el('div', { className: 'lv-card co-carte' }, [swRepeter]),
  ]);
  const piedForm = el('div', { className: 'lv-foot' }, [
    el('button', { type: 'button', className: 'lv-pill w', text: 'Annuler', on: { click: () => fermerFeuille(entreeForm) } }),
    btnEnreg,
  ]);
  entreeForm = ouvrirFeuille([enteteForm, corpsForm, piedForm], { label: titreForm, fermable: true });
  entreeForm.sheet.classList.add('co-modale');
}

/** Ouvre le détail d'une demande (unités, fiche, bordereau, modifier, supprimer). */
function ouvrirDetailDemande(d) {
  const aAttendu = (d.unites || []).some((u) => u.statut === 'attendu');
  let entree = null;
  const tagDem = el('span', {
    className: `lv-tag ${d.etat === 'enlevee' ? 't-g' : d.etat === 'echec' ? 't-r' : d.etat === 'partielle' ? 't-o' : 't-n'}`,
    text: d.etat_libelle,
  });
  const entete = enteteFeuille(d.point?.nom || 'Expéditeur', { tag: tagDem, fermer: () => fermerFeuille(entree) });
  const corps = el('div', { className: 'lv-body' }, [
    el('div', { className: 'lv-sub', text: [formaterCreneau(d.creneau_debut, d.creneau_fin), d.tournee_nom || 'Sans tournée', d.chauffeur_nom].filter(Boolean).join(' · ') }),
    d.consigne ? el('div', { className: 'lv-card en-bandeau en-bandeau--info', text: d.consigne }) : null,
    el('div', { className: 'lv-cap' }, [el('span', { text: 'UNITÉS' }), el('span', { text: `${d.enlevees}/${d.attendues}` })]),
    el('div', { className: 'lv-card co-carte' }, (d.unites || []).map((u) => el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-grow' }, [
        el('span', { className: 'co-code', text: u.code }),
        el('span', {
          className: 'lv-sub co-bloc',
          text: [u.libelle, u.poids_g ? `${(u.poids_g / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} kg` : null, u.source === 'scan' ? 'Imprévue' : null].filter(Boolean).join(' · '),
        }),
      ]),
      el('span', {
        className: `lv-tag ${u.statut === 'collecte' ? 't-g' : u.statut === 'manquant' ? 't-r' : 't-n'}`,
        text: u.statut === 'collecte' ? 'Enlevée' : u.statut === 'manquant' ? 'Pas prête' : 'À enlever',
      }),
    ]))),
  ]);
  const pied = el('div', { className: 'lv-foot' }, [
    aAttendu ? el('button', {
      type: 'button', className: 'lv-pill w', text: 'Modifier',
      on: { click: () => { fermerFeuille(entree); void ouvrirDemandeForm(d); } },
    }) : null,
    aAttendu ? el('button', {
      type: 'button', className: 'lv-pill w', text: 'Supprimer',
      on: {
        click: async () => {
          let suivantes = false;
          if (d.serie_id) {
            const choix = await demanderChoix({
              titre: 'Supprimer la demande',
              message: 'Les unités encore attendues seront retirées. Voulez-vous aussi arrêter la répétition hebdomadaire ?',
              boutons: [
                { valeur: 'date', texte: 'Cette date seulement', ton: 'secondaire' },
                { valeur: 'suivantes', texte: 'Arrêter la répétition', ton: 'danger' },
              ],
            });
            if (!choix) return;
            suivantes = choix === 'suivantes';
          } else {
            const choix = await demanderChoix({
              titre: 'Supprimer la demande',
              message: 'Supprimer les unités encore attendues de cette demande ?',
              boutons: [
                { valeur: 'annuler', texte: 'Annuler', ton: 'secondaire' },
                { valeur: 'supprimer', texte: 'Supprimer', ton: 'danger' },
              ],
            });
            if (choix !== 'supprimer') return;
          }
          await apiRequest('demandes.supprimer', { id: d.id, suivantes });
          notifier('Demande supprimée.');
          fermerFeuille(entree);
          void charger();
        },
      },
    }) : null,
    d.arret_id ? el('button', {
      type: 'button', className: 'lv-pill w', text: 'Fiche',
      on: {
        click: async () => {
          fermerFeuille(entree);
          const { ouvrirFicheLivraison } = await import('../livraison/fiche.js');
          void ouvrirFicheLivraison({ arretId: d.arret_id });
        },
      },
    }) : null,
    d.bordereau?.id ? el('button', {
      type: 'button', className: 'lv-pill k', text: 'Bordereau',
      on: { click: () => { fermerFeuille(entree); void ouvrirBordereauBureau(d.bordereau.id); } },
    }) : null,
  ].filter(Boolean));

  entree = ouvrirFeuille([entete, corps, pied], { label: d.point?.nom || 'Demande', fermable: true });
  entree.sheet.classList.add('co-modale');
}

/** Ouvre la modale d'import Excel/CSV de demandes. */
function ouvrirImportDemandes() {
  let entree = null;
  const inputFile = el('input', { attrs: { type: 'file', accept: '.xlsx,.csv,.txt' } });
  const zoneErreurs = el('div', { className: 'lv-sub', attrs: { role: 'alert' } });
  const btnImporter = el('button', { type: 'button', className: 'lv-pill k', text: 'Importer' });
  const lireBase64 = (fichier) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Fichier illisible.'));
    reader.readAsDataURL(fichier);
  });

  btnImporter.addEventListener('click', async () => {
    const f = inputFile.files?.[0];
    if (!f) { notifier('Choisissez un fichier Excel (.xlsx) ou CSV.', 'danger'); return; }
    btnImporter.disabled = true;
    zoneErreurs.textContent = 'Lecture du fichier…';
    try {
      const data = await lireBase64(f);
      const analyse = await apiRequest('demandes.importer', { date: jour, filename: f.name, data, analyser: true });
      const lignes = Array.isArray(analyse?.lignes) ? analyse.lignes : [];
      if (!lignes.length) {
        zoneErreurs.textContent = 'Le fichier ne contient aucune ligne à importer.';
        return;
      }
      const connus = new Set((analyse?.lieux_connus || []).map((n) => String(n).toLowerCase()));
      // Localiser les expéditeurs inconnus par lots de 10 via import.localiser.
      const aLocaliser = [];
      const dejaVus = new Map();
      lignes.forEach((l, i) => {
        const nom = String(l.expediteur || '').trim();
        const adr = String(l.adresse || '').trim();
        const cleNom = nom.toLowerCase();
        if (!nom || connus.has(cleNom) || adr.length < 3) return;
        const cleAdr = `${cleNom}|${adr.toLowerCase()}`;
        if (!dejaVus.has(cleAdr)) {
          dejaVus.set(cleAdr, []);
          aLocaliser.push({ cle: String(i), adresse: adr, cleAdr });
        }
        dejaVus.get(cleAdr).push(i);
      });
      if (aLocaliser.length > 0) {
        zoneErreurs.textContent = `Localisation de ${aLocaliser.length} adresse${aLocaliser.length > 1 ? 's' : ''}…`;
        for (let k = 0; k < aLocaliser.length; k += 10) {
          const lot = aLocaliser.slice(k, k + 10);
          const loc = await apiRequest('import.localiser', {
            lignes: lot.map((x) => ({ cle: x.cle, adresse: x.adresse, lat: null, lng: null })),
          });
          const parCle = new Map((loc?.lignes || []).map((r) => [String(r.cle), r]));
          for (const item of lot) {
            const res = parCle.get(item.cle);
            if (res?.statut === 'trouvee' && res.position) {
              for (const idxLigne of dejaVus.get(item.cleAdr) || []) {
                lignes[idxLigne].lat = res.position.lat;
                lignes[idxLigne].lng = res.position.lng;
              }
            }
          }
        }
      }
      zoneErreurs.textContent = 'Enregistrement…';
      const rep = await apiRequest('demandes.importer', { date: jour, lignes });
      const nbErr = Array.isArray(rep?.erreurs) ? rep.erreurs.length : 0;
      if (nbErr > 0 && (rep?.importees ?? 0) === 0) {
        zoneErreurs.textContent = rep.erreurs.join(' · ');
        notifier('Aucune ligne importée.', 'danger');
        return;
      }
      notifier(
        `${rep.importees} unité(s) importée(s) dans ${rep.demandes} demande(s)${nbErr ? ` (${nbErr} ligne${nbErr > 1 ? 's' : ''} refusée${nbErr > 1 ? 's' : ''})` : ''}.`,
        nbErr ? 'warning' : 'success',
      );
      if (nbErr > 0) {
        zoneErreurs.textContent = rep.erreurs.join(' · ');
        void charger();
        return;
      }
      fermerFeuille(entree);
      void charger();
    } catch (e) {
      zoneErreurs.textContent = e?.message || 'Import impossible.';
      notifier(e?.message || 'Import impossible.', 'danger');
    } finally {
      btnImporter.disabled = false;
    }
  });

  const entete = enteteFeuille('Importer des demandes', { fermer: () => fermerFeuille(entree) });
  const corps = el('div', { className: 'lv-body' }, [
    el('div', { className: 'lv-sub', text: 'Colonnes : Expéditeur, Adresse, Contenu, Poids (kg), Code, Créneau début, Créneau fin, E-mail, Consigne.' }),
    el('a', {
      className: 'en-lien-centre',
      attrs: { href: 'api/index.php?action=demandes.modele', target: '_blank', rel: 'noopener' },
      text: 'Télécharger le modèle Excel (.xlsx)',
    }),
    inputFile,
    zoneErreurs,
  ]);
  const pied = el('div', { className: 'lv-foot' }, [
    el('button', { type: 'button', className: 'lv-pill w', text: 'Fermer', on: { click: () => fermerFeuille(entree) } }),
    btnImporter,
  ]);
  entree = ouvrirFeuille([entete, corps, pied], { label: 'Importer des demandes', fermable: true });
  entree.sheet.classList.add('co-modale');
}

function ongletJour() {
  const frag = document.createDocumentFragment();
  const tot = donnees?.totaux ?? { demandes: 0, enlevees: 0, attendues: 0, echecs: 0 };
  const nonAff = donnees?.points_non_affectes ?? [];
  const demandes = donnees?.demandes ?? [];

  // Barre date + Importer + Ajouter
  frag.append(el('div', { className: 'en-barre-date' }, [
    el('div', { className: 'en-nav-date' }, [
      el('button', { type: 'button', attrs: { 'aria-label': 'Jour précédent' }, text: '‹', on: { click: () => { const d = new Date(`${jour}T12:00:00`); d.setDate(d.getDate() - 1); jour = isoLocal(d); void charger(); } } }),
      el('strong', { text: formaterJourCourt(jour) }),
      el('button', { type: 'button', attrs: { 'aria-label': 'Jour suivant' }, text: '›', on: { click: () => { const d = new Date(`${jour}T12:00:00`); d.setDate(d.getDate() + 1); jour = isoLocal(d); void charger(); } } }),
    ]),
    el('button', { type: 'button', className: 'lv-pill w en-btn-compact', on: { click: ouvrirImportDemandes } }, [
      iconeLv('fleche-haut', { taille: 15, couleur: '#1C1C1E' }),
      document.createTextNode('Importer'),
    ]),
    el('button', { type: 'button', className: 'lv-pill k en-btn-compact', on: { click: () => void ouvrirDemandeForm(null) } }, [
      iconeLv('plus', { taille: 15, couleur: '#fff' }),
      document.createTextNode('Ajouter'),
    ]),
  ]));

  // 4 tuiles KPI
  const enleveesDem = demandes.filter((d) => d.etat === 'enlevee').length;
  frag.append(el('div', { className: 'lv-card en-kpi-4' }, [
    el('div', {}, [el('small', { text: 'Demandes' }), el('b', { text: String(tot.demandes) })]),
    el('div', {}, [el('small', { text: 'Enlevées' }), el('b', { className: 'is-vert', text: String(enleveesDem) })]),
    el('div', {}, [el('small', { text: 'Échecs' }), el('b', { className: 'is-rouge', text: String(tot.echecs) })]),
    el('div', {}, [el('small', { text: 'Unités' }), el('b', { text: `${tot.enlevees}/${tot.attendues}` })]),
  ]));

  // Encadré « N demandes sans tournée » + « Créer les tournées »
  if (nonAff.length > 0) {
    frag.append(el('div', { className: 'lv-card en-sans-tournee' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'pa-fort', text: `${nonAff.length} demande${nonAff.length > 1 ? 's' : ''} sans tournée` }),
        el('div', { className: 'lv-sub', text: 'Cerclées sur la carte' }),
      ]),
      el('button', {
        type: 'button', className: 'lv-pill k en-btn-compact', text: 'Créer les tournées',
        on: {
          click: () => {
            setState({
              screen: SCREENS.REPARTITION,
              repartitionPreset: { date: jour, pointIds: nonAff },
            });
          },
        },
      }),
    ]));
  }

  // Recherche (ne redessine que la liste pour garder le focus et le curseur)
  const listeConteneur = el('div', { className: 'en-liste-demandes' });
  const peindreListe = () => {
    const q = sansAccents(recherche.trim());
    const visibles = demandes.filter((d) => {
      if (filtre && d.etat !== filtre) return false;
      if (!q) return true;
      if (sansAccents(`${d.point?.nom || ''} ${d.point?.adresse || ''}`).includes(q)) return true;
      return (d.unites || []).some((u) => sansAccents(u.code).includes(q));
    });
    if (!visibles.length) {
      listeConteneur.replaceChildren(el('div', { className: 'lv-card co-carte' }, [
        el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucune demande pour ce filtre.' })]),
      ]));
      return;
    }
    listeConteneur.replaceChildren(el('div', { className: 'lv-card co-carte' }, visibles.map((d) => {
      const ton = d.etat === 'enlevee' ? 't-g' : d.etat === 'echec' ? 't-r' : d.etat === 'partielle' ? 't-o' : 't-n';
      const tourTxt = d.tournee_nom || 'Sans tournée';
      return el('button', {
        type: 'button',
        className: 'lv-row en-demande-row',
        on: { click: () => ouvrirDetailDemande(d) },
      }, [
        el('span', { className: 'lv-grow' }, [
          el('span', { className: 'pa-fort', text: d.point?.nom || 'Expéditeur' }),
          el('span', { className: 'lv-sub co-bloc', text: `${formaterCreneau(d.creneau_debut, d.creneau_fin)} · ${d.attendues} unité${d.attendues > 1 ? 's' : ''}` }),
        ]),
        el('span', { className: 'en-demande-droite' }, [
          el('span', { className: `lv-tag ${ton}`, text: d.etat_libelle }),
          el('span', { className: `en-tour-lbl${d.tournee_nom ? '' : ' is-warn'}`, text: tourTxt }),
        ]),
      ]);
    })));
  };

  const inpRech = el('input', {
    className: 'en-rech-input',
    attrs: { type: 'search', placeholder: 'Expéditeur, code d’unité', 'aria-label': 'Expéditeur, code d’unité', value: recherche },
  });
  inpRech.value = recherche;
  inpRech.addEventListener('input', () => { recherche = inpRech.value; peindreListe(); });
  frag.append(el('div', { className: 'en-rech' }, [inpRech]));

  // Filtres
  const filtres = [['', 'Toutes'], ['a_venir', 'À venir'], ['enlevee', 'Enlevées'], ['partielle', 'Partielles'], ['echec', 'Échecs']];
  frag.append(el('div', { className: 'en-chips' }, filtres.map(([code, lib]) => el('button', {
    type: 'button',
    className: `lv-chip co-chip${filtre === code ? ' sel' : ''}`,
    attrs: { 'aria-pressed': String(filtre === code) },
    text: lib,
    on: { click: () => { filtre = code; dessiner(); } },
  }))));

  peindreListe();
  frag.append(listeConteneur);
  return frag;
}

function ongletReprogrammer() {
  const frag = document.createDocumentFragment();
  const unites = donnees?.a_reprogrammer ?? [];
  const passees = donnees?.demandes_passees_non_visitees ?? [];

  frag.append(el('div', { className: 'lv-sub', style: { padding: '0 4px' }, text: 'Enlèvements non faits ou partiels. Choisissez-les, puis une nouvelle date.' }));

  // Groupement par date puis par expéditeur
  const parDate = new Map();
  for (const u of unites) {
    const d = u.date || '';
    if (!parDate.has(d)) parDate.set(d, new Map());
    const parLieu = parDate.get(d);
    const lKey = u.lieu_id || '_';
    if (!parLieu.has(lKey)) parLieu.set(lKey, { nom: u.point_nom || 'Expéditeur', unites: [], demandes: [] });
    parLieu.get(lKey).unites.push(u);
  }
  for (const dm of passees) {
    const d = dm.date || '';
    if (!parDate.has(d)) parDate.set(d, new Map());
    const parLieu = parDate.get(d);
    const lKey = dm.lieu_id || '_';
    if (!parLieu.has(lKey)) parLieu.set(lKey, { nom: dm.point_nom || 'Expéditeur', unites: [], demandes: [] });
    parLieu.get(lKey).demandes.push(dm);
  }

  if (!parDate.size) {
    frag.append(el('div', { className: 'lv-card co-carte' }, [
      el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Rien à reprogrammer.' })]),
    ]));
    return frag;
  }

  const auj = dateLocaleIso();
  for (const [dIso, groupes] of parDate.entries()) {
    frag.append(el('div', { className: 'lv-cap' }, [el('span', { text: dIso === auj ? 'AUJOURD’HUI' : formaterJourLong(dIso).toLocaleUpperCase('fr-FR') })]));
    const rows = [];
    for (const g of groupes.values()) {
      const cles = [...g.unites.map((u) => `u:${u.id}`), ...g.demandes.map((dm) => `d:${dm.id}`)];
      const coche = cles.some((k) => selectionReprog.has(k));
      const nb = g.unites.length + g.demandes.reduce((s, dm) => s + (Number(dm.nb_unites) || 1), 0);
      const motif = g.unites.find((u) => u.motif)?.motif || (g.demandes.length ? 'Jamais visitée' : 'Pas prête');
      rows.push(el('button', {
        type: 'button',
        className: `lv-row${coche ? ' is-sel' : ''}`,
        attrs: { role: 'checkbox', 'aria-checked': String(coche) },
        on: {
          click: () => {
            if (coche) cles.forEach((k) => selectionReprog.delete(k));
            else cles.forEach((k) => selectionReprog.add(k));
            dessiner();
          },
        },
      }, [
        el('span', { className: `en-check${coche ? ' is-on' : ''}`, text: coche ? '✓' : '' }),
        el('span', { className: 'lv-grow' }, [
          el('span', { className: 'pa-fort', text: g.nom }),
          el('span', { className: 'lv-sub co-bloc', text: `${nb} unité${nb > 1 ? 's' : ''} · ${motif}` }),
        ]),
        el('span', { className: `lv-tag ${g.demandes.length ? 't-n' : 't-r'}`, text: g.demandes.length ? 'Non visitée' : 'À refaire' }),
      ]));
    }
    frag.append(el('div', { className: 'lv-card co-carte' }, rows));
  }
  return frag;
}

function ongletEcarts() {
  const frag = document.createDocumentFragment();
  const nonPointees = donnees?.non_pointees_depot ?? [];
  const ecarts = ecartsData.liste ?? [];

  // Tournées terminées avec unités pas encore pointées au dépôt (pas un écart)
  for (const np of nonPointees) {
    frag.append(el('div', { className: 'lv-card en-bandeau en-bandeau--attente' }, [
      el('div', {}, [
        el('div', { className: 'en-bandeau__titre', text: `${np.nb} unité${np.nb > 1 ? 's' : ''} pas encore pointée${np.nb > 1 ? 's' : ''} au dépôt · ${np.tournee_nom || 'Tournée'}` }),
        el('div', { className: 'lv-sub', text: [np.chauffeur_nom, formaterJourCourt(np.date)].filter(Boolean).join(' · ') }),
      ]),
    ]));
  }

  if (!ecarts.length) {
    frag.append(el('div', { className: 'lv-card co-carte' }, [
      el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucun écart au dépôt.' })]),
    ]));
    return frag;
  }

  frag.append(el('div', { className: 'lv-card co-carte' }, ecarts.map((s) => {
    const code = (s.bacs && s.bacs[0]) || '—';
    const clos = s.statut === 'clos';
    return el('button', {
      type: 'button',
      className: 'lv-row',
      on: { click: () => void ouvrirEcart(s.id) },
    }, [
      el('span', { className: 'lv-grow' }, [
        el('span', { className: 'pa-fort', text: `${code} · ${s.lieu_nom || 'Expéditeur'}` }),
        el('span', { className: 'lv-sub co-bloc', text: [s.motif === 'remis_tiers' ? 'Remise à un tiers' : 'Introuvable', s.chauffeur_nom, s.note].filter(Boolean).join(' · ') }),
      ]),
      el('span', {
        className: `lv-tag ${clos ? 't-g' : (s.statut === 'en_cours' ? 't-o' : 't-r')}`,
        text: clos ? 'Clos' : (s.statut === 'en_cours' ? 'En cours' : 'Nouveau'),
      }),
    ]);
  })));
  return frag;
}

function dessiner() {
  if (!racine) return;
  clear(racine);

  const nbDemandes = donnees?.demandes?.length ?? 0;
  const nbReprog = (donnees?.a_reprogrammer?.length ?? 0) + (donnees?.demandes_passees_non_visitees?.length ?? 0);
  const nbEcarts = ecartsData.compteurs?.ouvert ?? ecartsData.liste.filter((e) => e.statut !== 'clos').length;
  const mobile = window.innerWidth <= 600;

  const seg = el('div', { className: 'en-seg' }, [
    el('button', {
      type: 'button', className: onglet === 'jour' ? 'is-on' : '',
      attrs: { 'aria-pressed': String(onglet === 'jour') },
      text: `${mobile ? 'Jour' : 'Aujourd’hui'} · ${nbDemandes}`,
      on: { click: () => { onglet = 'jour'; dessiner(); } },
    }),
    el('button', {
      type: 'button', className: onglet === 'reprog' ? 'is-on' : '',
      attrs: { 'aria-pressed': String(onglet === 'reprog') },
      text: `${mobile ? 'À refaire' : 'À reprogrammer'} · ${nbReprog}`,
      on: { click: () => { onglet = 'reprog'; dessiner(); } },
    }),
    el('button', {
      type: 'button', className: onglet === 'ecarts' ? 'is-on' : '',
      attrs: { 'aria-pressed': String(onglet === 'ecarts') },
      text: `Écarts · ${nbEcarts}`,
      on: { click: () => { onglet = 'ecarts'; dessiner(); } },
    }),
  ]);

  const corps = el('div', { className: 'lv-body en-bureau-body' }, [
    seg,
    erreur ? el('div', { className: 'lv-card en-bandeau en-bandeau--danger', text: erreur }) : null,
    onglet === 'jour' ? ongletJour() : onglet === 'reprog' ? ongletReprogrammer() : ongletEcarts(),
  ]);

  // Pied pour « À reprogrammer »
  let pied = null;
  if (onglet === 'reprog' && selectionReprog.size > 0) {
    if (!dateReprog) dateReprog = demainIso();
    const inpDate = el('input', {
      className: 'en-reprog-date',
      attrs: { type: 'date', min: demainIso(), value: dateReprog },
    });
    inpDate.value = dateReprog;
    inpDate.addEventListener('input', () => { dateReprog = inpDate.value; });
    pied = el('div', { className: 'lv-foot' }, [
      el('label', { className: 'en-reprog-label' }, [el('span', { text: 'Le' }), inpDate]),
      el('button', {
        type: 'button', className: 'lv-pill k', text: `Reprogrammer ${selectionReprog.size}`,
        on: {
          click: async () => {
            const unite_ids = [...selectionReprog].filter((k) => k.startsWith('u:')).map((k) => k.slice(2));
            const demande_ids = [...selectionReprog].filter((k) => k.startsWith('d:')).map((k) => k.slice(2));
            try {
              const rep = await apiRequest('demandes.reprogrammer', { date: dateReprog, unite_ids, demande_ids });
              notifier(`${rep.crees} unité(s) reprogrammée(s) pour le ${formaterJourCourt(dateReprog)}.`);
              selectionInitialisee = false;
              void charger();
            } catch (e) {
              notifier(e?.message || 'Reprogrammation impossible.', 'danger');
            }
          },
        },
      }),
    ]);
  }

  const barre = barreTitre({ titre: 'Collectes' });
  if (donnees) barre.querySelector('.tb-title')?.append(el('span', { className: 'lv-tag t-n co-compte', text: String(nbDemandes) }));
  racine.append(barre, corps, pied || '');
  if (getState().screen === SCREENS.COLIS) dessinerCerclesCollecte();
}

export function renderCollectesBureau(root) {
  racine = root;
  dessiner();
  void charger();
}
