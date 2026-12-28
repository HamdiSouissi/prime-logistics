// Utilitaires partagés de formatage pour l'interface bureau (V1.3 Lot C / V1.7.2).

// Même palette de 24 couleurs que src/Support/CouleursTournees.php.
export const PALETTE_TOURNEES = [
  '#D11F2B', '#0A66D6', '#1E8238', '#B86B00', '#7A46E5', '#007A87',
  '#C2256B', '#3F51B5', '#8F4F00', '#16795A', '#005F99', '#9E1C47',
  '#5C7000', '#6E3A8F', '#B83A1E', '#006E7F', '#3E6B1E', '#8E3E7E',
  '#2B4C8C', '#7C4722', '#0D6E6E', '#A61E4D', '#4338CA', '#9A5B00',
];

const CLE_REGISTRE_COULEURS = 'pl_couleurs_tournees_v1';
const ANGLE_OR = 137.50776405003785;

/** Registre persistant en mémoire + localStorage (disponible hors ligne). */
const registreParId = new Map();
const registreParNom = new Map();
let registreCharge = false;

function normaliserHex(couleur) {
  if (typeof couleur !== 'string') return null;
  const val = couleur.trim().toUpperCase();
  return /^#[0-9A-F]{6}$/.test(val) ? val : null;
}

function chargerRegistreSiBesoin() {
  if (registreCharge) return;
  registreCharge = true;
  try {
    const brut = globalThis.localStorage?.getItem(CLE_REGISTRE_COULEURS);
    if (!brut) return;
    const data = JSON.parse(brut);
    if (data && typeof data === 'object') {
      if (data.parId && typeof data.parId === 'object') {
        for (const [id, c] of Object.entries(data.parId)) {
          const hex = normaliserHex(c);
          if (id && hex) registreParId.set(String(id), hex);
        }
      }
      if (data.parNom && typeof data.parNom === 'object') {
        for (const [nom, c] of Object.entries(data.parNom)) {
          const hex = normaliserHex(c);
          if (nom && hex) registreParNom.set(String(nom), hex);
        }
      }
    }
  } catch {
    // Stockage indisponible ou corrompu : le registre en mémoire prend le relais.
  }
}

function sauverRegistre() {
  try {
    const payload = {
      parId: Object.fromEntries(registreParId),
      parNom: Object.fromEntries(registreParNom),
    };
    globalThis.localStorage?.setItem(CLE_REGISTRE_COULEURS, JSON.stringify(payload));
  } catch {
    // Quota plein ou navigation privée : ignoré.
  }
}

function hslVersHex(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = h / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const m = l - c / 2;
  let r1 = 0; let g1 = 0; let b1 = 0;
  if (hp < 1) [r1, g1, b1] = [c, x, 0];
  else if (hp < 2) [r1, g1, b1] = [x, c, 0];
  else if (hp < 3) [r1, g1, b1] = [0, c, x];
  else if (hp < 4) [r1, g1, b1] = [0, x, c];
  else if (hp < 5) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  const hex = (v) => Math.max(0, Math.min(255, Math.round((v + m) * 255))).toString(16).padStart(2, '0').toUpperCase();
  return `#${hex(r1)}${hex(g1)}${hex(b1)}`;
}

function couleurAngleOr(rang) {
  let teinte = (23 + rang * ANGLE_OR) % 360;
  if (teinte < 0) teinte += 360;
  const saturation = (rang % 3 === 0) ? 0.72 : ((rang % 3 === 1) ? 0.64 : 0.78);
  const luminosite = (rang % 2 === 0) ? 0.36 : 0.43;
  return hslVersHex(teinte, saturation, luminosite);
}

/** Couleur déterministe pour un index donné (palette puis angle d'or). */
export function couleurTourneePourIndex(index) {
  const idx = Math.max(0, Math.floor(Number(index) || 0));
  if (idx < PALETTE_TOURNEES.length) return PALETTE_TOURNEES[idx];
  return couleurAngleOr(idx - PALETTE_TOURNEES.length);
}

/** Renvoie la première couleur non présente dans `utilisees` (palette puis angle d'or). */
export function prochaineCouleurLibre(utilisees = []) {
  const prises = new Set();
  for (const c of utilisees) {
    const hex = normaliserHex(c);
    if (hex) prises.add(hex);
  }
  for (const candidate of PALETTE_TOURNEES) {
    if (!prises.has(candidate)) return candidate;
  }
  for (let i = 0; i < 10000; i += 1) {
    const candidate = couleurAngleOr(i);
    if (!prises.has(candidate)) return candidate;
  }
  return PALETTE_TOURNEES[0];
}

function extraireInfosTournee(entree) {
  if (!entree || typeof entree !== 'object') return null;
  const src = entree.tournee_type && typeof entree.tournee_type === 'object' ? entree.tournee_type : entree;
  const id = src.id ?? src.tourtype_id ?? src.tournee_type_id ?? null;
  const nom = src.nom ?? src.name ?? src.tourtype_nom ?? src.tournee_nom ?? src.tournee_type_nom ?? null;
  const couleur = normaliserHex(src.couleur ?? src.color ?? src.tourtype_couleur ?? src.tournee_couleur ?? src.tournee_type_couleur ?? null);
  return {
    id: id !== null && id !== '' ? String(id) : null,
    nom: nom !== null && String(nom).trim() !== '' ? String(nom).trim() : null,
    couleur,
  };
}

/** Enregistre une couleur de tournée dans le registre persistant (en mémoire + localStorage). */
export function enregistrerCouleurTournee(entree) {
  chargerRegistreSiBesoin();
  const infos = extraireInfosTournee(entree);
  if (!infos || !infos.couleur) return false;
  let modifie = false;
  if (infos.id && registreParId.get(infos.id) !== infos.couleur) {
    registreParId.set(infos.id, infos.couleur);
    modifie = true;
  }
  if (infos.nom && registreParNom.get(infos.nom) !== infos.couleur) {
    registreParNom.set(infos.nom, infos.couleur);
    modifie = true;
  }
  if (modifie) sauverRegistre();
  return modifie;
}

/** Enregistre en lot les couleurs d'une liste de tournées types / affectations / suivis. */
export function enregistrerCouleursTournees(liste) {
  if (!Array.isArray(liste) || liste.length === 0) return;
  chargerRegistreSiBesoin();
  let modifie = false;
  for (const entree of liste) {
    const infos = extraireInfosTournee(entree);
    if (!infos || !infos.couleur) continue;
    if (infos.id && registreParId.get(infos.id) !== infos.couleur) {
      registreParId.set(infos.id, infos.couleur);
      modifie = true;
    }
    if (infos.nom && registreParNom.get(infos.nom) !== infos.couleur) {
      registreParNom.set(infos.nom, infos.couleur);
      modifie = true;
    }
  }
  if (modifie) sauverRegistre();
}

function hashChaine(texte) {
  let h = 2166136261;
  for (let i = 0; i < texte.length; i += 1) {
    h ^= texte.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Couleur fixe d'une tournée type — seul point d'accès côté client.
 * Accepte un objet `{ id?, nom?/name?, couleur? }` ou une chaîne `nom`.
 * Le 2e argument accepte une liste `nomsTries`, une couleur hex directe ou `{ id, couleur }`.
 */
export function couleurTournee(nomOuObjet, nomsTriesOuOptions = null) {
  chargerRegistreSiBesoin();

  let id = null;
  let nom = '';
  let couleurDirecte = null;

  if (nomOuObjet && typeof nomOuObjet === 'object') {
    const infos = extraireInfosTournee(nomOuObjet);
    id = infos?.id ?? null;
    nom = infos?.nom ?? '';
    couleurDirecte = infos?.couleur ?? null;
  } else {
    nom = String(nomOuObjet ?? '').trim();
  }

  if (typeof nomsTriesOuOptions === 'string') {
    const hex = normaliserHex(nomsTriesOuOptions);
    if (hex) {
      if (id || nom) enregistrerCouleurTournee({ id, nom, couleur: hex });
      return hex;
    }
  } else if (nomsTriesOuOptions && typeof nomsTriesOuOptions === 'object' && !Array.isArray(nomsTriesOuOptions)) {
    const opt = extraireInfosTournee(nomsTriesOuOptions);
    if (opt?.couleur) couleurDirecte = opt.couleur;
    if (!id && opt?.id) id = opt.id;
    if (!nom && opt?.nom) nom = opt.nom;
  }

  if (couleurDirecte) {
    if (id || nom) enregistrerCouleurTournee({ id, nom, couleur: couleurDirecte });
    return couleurDirecte;
  }

  if (id && registreParId.has(id)) {
    return registreParId.get(id);
  }
  if (nom && registreParNom.has(nom)) {
    return registreParNom.get(nom);
  }

  if (Array.isArray(nomsTriesOuOptions) && nomsTriesOuOptions.length > 0 && nom) {
    const tries = [...nomsTriesOuOptions]
      .map((v) => String(v ?? '').trim())
      .sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
    const idx = tries.indexOf(nom);
    if (idx >= 0) return couleurTourneePourIndex(idx);
  }

  const match = /(\d+)/.exec(nom);
  if (match) {
    const rang = Math.max(1, Number(match[1]));
    return couleurTourneePourIndex(rang - 1);
  }
  if (nom) {
    return PALETTE_TOURNEES[hashChaine(nom.toLowerCase()) % PALETTE_TOURNEES.length];
  }
  return PALETTE_TOURNEES[0];
}

/** « Karim Benali » → « Karim B. », « Karim B. » → « Karim B. ». */
export function nomCourt(nom) {
  const parties = String(nom ?? '').trim().split(/\s+/).filter(Boolean);
  if (parties.length === 0) return '';
  if (parties.length === 1) return parties[0];
  return `${parties[0]} ${parties[1].charAt(0).toUpperCase()}.`;
}

/** « Mehdi R. » → « Mehdi ». */
export function prenomDe(nom) {
  return String(nom ?? '').trim().split(/\s+/)[0] || '';
}

/** « Karim B. » → « KB ». */
export function initialesNom(nom) {
  const parties = String(nom ?? '').trim().split(/\s+/).filter(Boolean);
  if (parties.length === 0) return '?';
  return parties.slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('');
}

/** Formate une durée estimée en secondes : « ~5 h 40 » ou « ~45 min », '' si <= 0. */
export function formaterDureeEstimee(secondes) {
  const s = Number(secondes);
  if (!Number.isFinite(s) || s <= 0) return '';
  const totalMin = Math.round(s / 60);
  if (totalMin < 60) return `~${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `~${h} h` : `~${h} h ${String(m).padStart(2, '0')}`;
}

/** Ajoute dureeS à HH:MM et renvoie « ~HH:MM » (ou '' si invalide). */
export function heureFinEstimee(departHhMm, dureeS) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(departHhMm ?? '').trim());
  const s = Number(dureeS);
  if (!m || !Number.isFinite(s) || s <= 0) return '';
  const totalMin = Number(m[1]) * 60 + Number(m[2]) + Math.round(s / 60);
  const hh = Math.floor(totalMin / 60) % 24;
  const mm = totalMin % 60;
  return `~${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

// ------------------------------------------------------------------ V1.3.x suppression depuis l'Historique

/** Compteur de la barre d'action du mode sélection. */
export function texteCompteurSelection(n) {
  const nombre = Number.isFinite(Number(n)) ? Math.max(0, Math.trunc(Number(n))) : 0;
  if (nombre === 0) return 'Aucune tournée sélectionnée';
  if (nombre === 1) return '1 tournée sélectionnée';
  return `${nombre} tournées sélectionnées`;
}

/** Titre de la confirmation de suppression multiple (singulier/pluriel). */
export function texteTitreSuppressionSelection(n) {
  return Number(n) > 1 ? `Voulez-vous supprimer les ${n} tournées sélectionnées ?` : 'Voulez-vous supprimer la tournée sélectionnée ?';
}

/** Message de la confirmation multiple ; aVenir = éléments qui préviendront leur chauffeur. */
export function texteMessageSuppressionSelection(n, aVenir = 0) {
  const base = Number(n) > 1
    ? 'Elles seront définitivement retirées de l’historique.'
    : 'Elle sera définitivement retirée de l’historique.';
  if (Number(aVenir) <= 0) return base;
  const avertissement = Number(aVenir) > 1
    ? `${aVenir} en cours ou à venir : les chauffeurs seront prévenus.`
    : '1 en cours ou à venir : le chauffeur sera prévenu.';
  return `${base} ${avertissement}`;
}

/** Notification de réussite : « Tournée supprimée » / « N tournées supprimées ». */
export function texteNotificationSuppression(n) {
  return Number(n) > 1 ? `${n} tournées supprimées` : 'Tournée supprimée';
}

/** Détail « déjà supprimée(s) » quand le serveur ignore des éléments. */
export function texteDejaSupprimees(n) {
  return Number(n) > 1 ? `${n} déjà supprimées` : '1 déjà supprimée';
}

/** Message de la confirmation de suppression depuis le détail d'une tournée. */
export function texteSuppressionDetail({ nom, date, prenom = '', prevenir = false }) {
  const base = `${nom || 'Tournée'} · ${date || '—'} sera définitivement retirée de l’historique.`;
  return prevenir && prenom ? `${base} ${prenom} sera prévenu.` : base;
}

/**
 * Vrai si la suppression préviendra le chauffeur : tournée en cours, pas partie
 * ou à venir (date >= aujourd'hui), hors tournée clôturée. Même règle que le serveur.
 */
export function lignePrevenirChauffeur(ligne, aujourdhui = '') {
  if (!ligne || !ligne.chauffeur?.id) return false;
  if (ligne.statut === 'terminee' || ligne.statut === 'incomplete') return false;
  return String(ligne.date ?? '').slice(0, 10) >= String(aujourdhui ?? '');
}
