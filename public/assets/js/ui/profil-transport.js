// V1.6 — Profil de transport (lettre de voiture) : résumés, panneaux d'édition du chauffeur et valeurs communes du bureau.
import { el } from './dom.js';
import { ouvrirPanneau } from './lg-panel.js';
import { apiRequest, formaterErreurApi } from '../api.js';

export const SECTIONS_TRANSPORT = {
  moi: {
    titre: 'Mes informations',
    champs: [
      ['conducteur_prenom', 'Prénom', 'text'], ['conducteur_nom', 'Nom', 'text'], ['conducteur_telephone', 'Téléphone', 'tel'],
    ],
  },
  camion: {
    titre: 'Mon camion',
    champs: [
      ['immatriculation', 'Immatriculation (AB-123-CD)', 'text'], ['marque_modele', 'Marque et modèle', 'text'],
      ['type_vehicule', 'Type de véhicule', 'text'], ['remorque_immatriculation', 'Remorque (immatriculation)', 'text'],
      ['ptac_kg', 'PTAC (kg)', 'number'], ['charge_utile_kg', 'Charge utile (kg)', 'number'], ['temperature_consigne', 'Température de consigne', 'text'],
    ],
  },
  societe: {
    titre: 'Société de transport',
    champs: [
      ['societe_nom', 'Nom de la société', 'text'], ['societe_adresse', 'Adresse', 'text'], ['societe_cp', 'Code postal', 'text'],
      ['societe_ville', 'Ville', 'text'], ['societe_siren', 'SIREN (9 chiffres)', 'text'], ['societe_tva', 'N° de TVA (FR…)', 'text'],
      ['societe_licence', 'Licence de transport', 'text'], ['societe_telephone', 'Téléphone', 'tel'], ['societe_email', 'E-mail', 'email'],
    ],
  },
  expediteur: {
    titre: 'Expéditeur et marchandise',
    champs: [
      ['expediteur_nom', 'Nom de l’expéditeur', 'text'], ['chargement_adresse', 'Adresse de chargement', 'text'],
      ['marchandise_nature', 'Nature de la marchandise', 'text'],
    ],
  },
};

const OBLIGATOIRES = {
  moi: ['conducteur_nom'],
  camion: ['immatriculation'],
  societe: ['societe_nom', 'societe_adresse', 'societe_cp', 'societe_ville'],
  expediteur: ['expediteur_nom', 'chargement_adresse', 'marchandise_nature'],
};

/** Résumé d'une ligne de réglage : valeur courte, ou « À compléter » (en orange). */
export function resumeSection(section, effectif) {
  const e = effectif ?? {};
  const manque = OBLIGATOIRES[section].some((c) => !e[c])
    || (section === 'societe' && !e.societe_siren && !e.societe_tva);
  if (manque) return { texte: 'À compléter', aCompleter: true };
  const texte = {
    moi: [e.conducteur_prenom, e.conducteur_nom].filter(Boolean).join(' '),
    camion: [e.immatriculation, e.marque_modele].filter(Boolean).join(' · '),
    societe: e.societe_nom,
    expediteur: e.expediteur_nom,
  }[section];

  return { texte: texte || 'Renseigné', aCompleter: false };
}

export async function chargerProfilTransport(chauffeurId = null) {
  return apiRequest('transport.profil', chauffeurId ? { chauffeur_id: chauffeurId } : {});
}

/**
 * Ouvre le panneau d'édition d'une section, ou le menu des sections si `section` est omis.
 * @param {{section?: keyof typeof SECTIONS_TRANSPORT, chauffeurId?: string|null, commun?: boolean, onEnregistre?: Function}} options
 *   commun = valeurs communes du bureau (société, expéditeur et marchandise seulement).
 */
export async function ouvrirProfilTransport({ section = null, chauffeurId = null, commun = false, onEnregistre = null } = {}) {
  if (!section) {
    const sections = commun ? ['societe', 'expediteur'] : ['moi', 'camion', 'societe', 'expediteur'];
    const details = new Map();
    const chargerResumes = async () => {
      try {
        const data = commun
          ? { effectif: (await apiRequest('transport.defaut')).defaut ?? {} }
          : await chargerProfilTransport(chauffeurId);
        for (const s of sections) {
          const r = resumeSection(s, data.effectif ?? {});
          const elDet = details.get(s);
          if (elDet) {
            elDet.textContent = r.texte;
            elDet.style.color = r.aCompleter ? '#FF9F0A' : '';
          }
        }
      } catch {
        for (const s of sections) {
          const elDet = details.get(s);
          if (elDet) elDet.textContent = 'Indisponible';
        }
      }
    };
    return ouvrirPanneau({
      titre: commun ? 'Lettre de voiture · valeurs communes' : 'Camion et transport',
      sousTitre: commun ? 'Appliquées par défaut à tous les chauffeurs' : 'Informations pour la lettre de voiture',
      largeur: 460,
      construire: (corps, api) => {
        const liste = el('div', { className: 'lg-panel__card' }, sections.map((s) => {
          const sub = el('span', { className: 'sub', style: { marginLeft: 'auto' }, text: '…' });
          details.set(s, sub);
          return el('button', {
            type: 'button',
            className: 'lg-panel__row row',
            on: {
              click: () => {
                api.fermer({ sansAnimation: true });
                void ouvrirProfilTransport({
                  section: s,
                  chauffeurId,
                  commun,
                  onEnregistre: () => {
                    onEnregistre?.();
                    void ouvrirProfilTransport({ chauffeurId, commun, onEnregistre });
                  },
                });
              },
            },
          }, [
            el('span', { text: SECTIONS_TRANSPORT[s].titre }),
            sub,
          ]);
        }));
        corps.append(liste);
        void chargerResumes();
      },
    });
  }
  const def = SECTIONS_TRANSPORT[section];
  if (!def) return null;
  let donnees;
  try {
    donnees = commun ? { profil: (await apiRequest('transport.defaut')).defaut ?? {}, communes: {} } : await chargerProfilTransport(chauffeurId);
  } catch (error) {
    donnees = { profil: {}, communes: {}, erreur: formaterErreurApi(error, 'Chargement impossible.') };
  }
  const valeurs = donnees.profil ?? {};
  const communes = donnees.communes ?? {};
  const champs = commun ? def.champs.filter(([c]) => !c.startsWith('conducteur_') && !['immatriculation', 'marque_modele', 'type_vehicule', 'remorque_immatriculation', 'ptac_kg', 'charge_utile_kg', 'temperature_consigne'].includes(c)) : def.champs;
  const saisies = new Map();
  const erreurs = new Map();
  let panneau = null;

  const enregistrer = async () => {
    const profil = {};
    for (const [nom, input] of saisies) profil[nom] = input.value;
    for (const p of erreurs.values()) p.hidden = true;
    panneau.majAction({ chargement: true });
    try {
      await apiRequest(commun ? 'transport.defaut.save' : 'transport.profil.save', commun ? { defaut: profil } : { profil, ...(chauffeurId ? { chauffeur_id: chauffeurId } : {}) });
      panneau.fermer();
      onEnregistre?.();
    } catch (error) {
      panneau.majAction({ chargement: false, desactive: false });
      const parChamp = error?.details?.champs ?? {};
      let aucun = true;
      for (const [nom, message] of Object.entries(parChamp)) {
        const p = erreurs.get(nom);
        if (p) {
          p.textContent = String(message);
          p.hidden = false;
          aucun = false;
        }
      }
      if (aucun) {
        const p = erreurs.get('_global');
        p.textContent = formaterErreurApi(error, 'Enregistrement impossible.');
        p.hidden = false;
      }
    }
  };

  panneau = ouvrirPanneau({
    titre: commun ? `${def.titre} · valeurs communes` : def.titre,
    largeur: 460,
    action: { libelle: 'Enregistrer', onClick: () => { void enregistrer(); } },
    construire: (corps) => {
      const bloc = el('div', { className: 'pt-form' });
      for (const [nom, libelle, type] of champs) {
        const id = `pt-${nom}`;
        const input = el('input', {
          className: 'pt-input',
          attrs: { id, type, name: nom, autocomplete: 'off', inputmode: type === 'number' ? 'numeric' : null, 'aria-describedby': `${id}-err` },
        });
        input.value = valeurs[nom] ?? '';
        if (!commun && !valeurs[nom] && communes[nom]) input.placeholder = String(communes[nom]);
        saisies.set(nom, input);
        const err = el('p', { className: 'pt-erreur', attrs: { id: `${id}-err`, role: 'alert' } });
        err.hidden = true;
        erreurs.set(nom, err);
        const reglePar = !commun && !valeurs[nom] && communes[nom]
          ? el('p', { className: 'pt-note', text: 'Réglé par votre responsable' }) : null;
        bloc.append(el('div', { className: 'pt-champ' }, [el('label', { className: 'pt-label', attrs: { for: id }, text: libelle }), input, reglePar, err]));
      }
      const global = el('p', { className: 'pt-erreur', attrs: { role: 'alert' } });
      global.hidden = !donnees.erreur;
      global.textContent = donnees.erreur ?? '';
      erreurs.set('_global', global);
      bloc.append(global);
      corps.append(bloc);
    },
  });

  return panneau;
}

/**
 * Section « Lettre de voiture » des Réglages du chauffeur : 4 lignes, résumé ou « À compléter » en orange.
 * Renvoie une liste de nœuds (titre de section + groupe), remplie dès que le profil est chargé.
 */
export function sectionLettreVoitureChauffeur(sectionTitle, icon) {
  const groupe = el('div', { className: 'pl-group' });
  const lignes = {};
  const defs = [['moi', 'person', 'blue'], ['camion', 'truck', 'green'], ['societe', 'building', 'black'], ['expediteur', 'download', 'cyan']];
  const construireLigne = (section, glyph, ton, dernier) => {
    const detail = el('span', { className: 'pl-vrow__sub', text: '…' });
    const bouton = el('button', {
      className: 'pl-vrow',
      attrs: { type: 'button' },
      on: { click: () => { void ouvrirProfilTransport({ section, onEnregistre: charger }); } },
    }, [
      el('span', { className: `pl-set__tile pl-vrow__tile pl-set__tile--${ton}` }, [icon(glyph, 16, { stroke: 2.2 })]),
      el('span', { className: 'pl-vrow__copy' }, [el('span', { className: 'pl-vrow__title', text: SECTIONS_TRANSPORT[section].titre }), detail]),
    ]);
    if (dernier) bouton.classList.add('pl-vrow--last');
    lignes[section] = detail;
    return bouton;
  };
  defs.forEach(([s, g, t], i) => groupe.append(construireLigne(s, g, t, i === defs.length - 1)));
  async function charger() {
    try {
      const data = await chargerProfilTransport();
      for (const [section] of defs) {
        const r = resumeSection(section, data.effectif);
        lignes[section].textContent = r.texte;
        lignes[section].style.color = r.aCompleter ? '#FF9F0A' : '';
      }
    } catch {
      for (const [section] of defs) lignes[section].textContent = 'Indisponible hors ligne';
    }
  }
  void charger();

  return [sectionTitle('Lettre de voiture'), groupe];
}
