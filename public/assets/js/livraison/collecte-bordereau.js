// V1.7.0.5 — Écran E6 « Collecte terminée / Bordereau » et aperçu local hors ligne (E11).
import { el } from '../ui/dom.js';
import { apiRequest } from '../api.js';
import { getEntreprise, getUtilisateur } from '../auth.js';
import { estEnLigne } from '../connectivite.js';
import { show } from '../ui/island.js';
import { nomArret } from '../v11.js';
import { extraireDefautsParUnite } from './code-collecte.js';
import { demanderTexte, enteteFeuille, fermerFeuille, formaterHeure, iconeLv, ouvrirFeuille } from './ui.js';
import { lirePhotoBlob } from './stockage.js';

function formaterPoids(grammes) {
  const n = Number(grammes);
  if (!Number.isFinite(n) || n <= 0) return '—';
  const kg = n / 1000;
  return `${kg.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} kg`;
}

function formaterDateCourte(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('fr-FR');
}

/** Construit les lignes du tableau bordereau (imprévues ajoutées ensemble sur une ligne). */
function construireLignes(unites, defautsParUnite) {
  const lignes = [];
  const groupes = new Map();
  for (const u of unites) {
    const aRes = Boolean(
      defautsParUnite
      && Object.prototype.hasOwnProperty.call(defautsParUnite, u.code)
      && defautsParUnite[u.code] !== undefined
      && defautsParUnite[u.code] !== null,
    );
    const res = aRes ? (String(defautsParUnite[u.code]).trim() || 'Sans précision') : '';
    if (u.source === 'scan' && !aRes) {
      const cle = `${String(u.libelle ?? '').trim().toLowerCase()}|${String(u.statut_le ?? '').slice(0, 16)}`;
      if (!groupes.has(cle)) {
        groupes.set(cle, { codes: [], contenu: u.libelle || 'Unité imprévue', poidsG: 0, aPoids: false });
      }
      const g = groupes.get(cle);
      g.codes.push(u.code);
      if (Number(u.poids_g) > 0) {
        g.poidsG += Number(u.poids_g);
        g.aPoids = true;
      }
      continue;
    }
    lignes.push({
      codes: u.code,
      contenu: [u.libelle || 'Unité', res].filter(Boolean).join(', '),
      poids: Number(u.poids_g) > 0 ? formaterPoids(u.poids_g) : '—',
    });
  }
  for (const g of groupes.values()) {
    const codesTxt = g.codes.length <= 2
      ? g.codes.join(', ')
      : `${g.codes[0]} … ${g.codes[g.codes.length - 1]}`;
    lignes.push({
      codes: codesTxt,
      contenu: g.contenu,
      poids: g.aPoids ? formaterPoids(g.poidsG) : '—',
    });
  }
  return lignes;
}

/**
 * Ouvre l'écran E6 après signature (ou depuis E11 hors ligne).
 * @param {object} params
 * @param {object} params.liv livraison locale (verrouillée)
 * @param {object} params.arret arrêt de la tournée
 * @param {object} params.tour tournée
 * @param {object[]} params.unites unités de l'arrêt
 * @param {() => void} [params.onFermer]
 * @param {string} [params.labelSuivant]
 */
export async function ouvrirBordereauCollecte({ liv, arret, tour, unites = [], onFermer = null, labelSuivant = null } = {}) {
  document.querySelector('.en-bordereau-overlay')?.remove();

  const enlevees = unites.filter((u) => u.statut === 'collecte');
  const codes = enlevees.map((u) => u.code);
  const reponses = liv?.reponses ?? {};
  let emailSaisi = '';
  let nomExpediteur = '';
  let defautTexte = '';
  for (const etapeRep of Object.values(reponses)) {
    if (!etapeRep || typeof etapeRep !== 'object') continue;
    if (etapeRep.email?.texte) emailSaisi = String(etapeRep.email.texte).trim();
    if (etapeRep.expediteur?.texte) nomExpediteur = String(etapeRep.expediteur.texte).trim();
    if (etapeRep.defaut?.texte) defautTexte = String(etapeRep.defaut.texte).trim();
  }
  const bordAction = (liv?.definition?.etapes ?? []).flatMap((e) => e.actions ?? []).find((a) => a.bloc === 'bordereau');
  const envoiEmailActif = bordAction ? bordAction.envoi_email !== false : true;
  const defauts = extraireDefautsParUnite(defautTexte, codes);
  const lignes = construireLignes(enlevees, defauts.par_unite);
  const poidsTotalG = enlevees.reduce((s, u) => s + (Number(u.poids_g) || 0), 0);

  // Signature locale éventuelle
  let sigUrl = null;
  const sigMedia = (liv?.medias ?? []).find((m) => m.type === 'signature');
  if (sigMedia?.id) {
    try {
      const rec = await lirePhotoBlob(sigMedia.id);
      if (rec?.blob) sigUrl = URL.createObjectURL(rec.blob);
    } catch {
      // ignore
    }
  }

  // État réel du bordereau : jamais « envoyé » avant confirmation du serveur.
  let bServ = liv?.bordereau ?? null;
  let emailActif = bServ?.email || emailSaisi;
  const bandeauWrap = el('div');
  const numeroEl = el('div', { className: 'lv-sub' });
  const peindreEtat = () => {
    numeroEl.textContent = bServ?.numero ? `N° ${bServ.numero}` : 'Numéro attribué à l’envoi';
    let b;
    if (bServ?.envoye_le) {
      b = el('div', { className: 'lv-card en-bandeau en-bandeau--ok' }, [
        el('span', { className: 'en-bandeau__ico' }, [iconeLv('coche', { taille: 20, couleur: '#1E6B32' })]),
        el('div', {}, [
          el('div', { className: 'en-bandeau__titre', text: 'Bordereau envoyé' }),
          el('div', { className: 'lv-sub', text: `${emailActif || ''} · ${formaterHeure(bServ.envoye_le)}` }),
        ]),
      ]);
    } else if (emailActif && envoiEmailActif) {
      b = el('div', { className: 'lv-card en-bandeau en-bandeau--attente' }, [
        el('div', {}, [
          el('div', { className: 'en-bandeau__titre', text: 'Bordereau en attente · il partira dès qu’il y a du réseau' }),
          el('div', { className: 'lv-sub', text: emailActif }),
        ]),
      ]);
    } else {
      b = el('div', { className: 'lv-card en-bandeau en-bandeau--neutre' }, [
        el('div', {}, [
          el('div', { className: 'en-bandeau__titre', text: 'Sans e-mail · bordereau disponible dans la fiche' }),
        ]),
      ]);
    }
    bandeauWrap.replaceChildren(b);
  };
  peindreEtat();

  const user = getUtilisateur();
  const entreprise = getEntreprise();
  const debutH = formaterHeure(arret?.arrivedAt || liv?.ouverte_le);
  const finH = formaterHeure(liv?.verrouille_le || new Date().toISOString());
  const nomExp = nomArret(arret).nom || '—';
  const adrExp = arret?.label && arret.label !== nomExp ? arret.label : (arret?.address || '');
  const transporteurEl = el('b', { text: bServ?.transporteur?.nom || entreprise?.nom || 'Transporteur' });

  const papier = el('div', { className: 'en-papier' }, [
    el('div', { className: 'en-papier__tete' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'en-papier__titre', text: 'Bordereau d’enlèvement' }),
        numeroEl,
      ]),
      el('div', { className: 'en-papier__date' }, [
        el('div', { text: formaterDateCourte(liv?.verrouille_le) }),
        el('div', { text: debutH && finH ? `${debutH} → ${finH}` : finH }),
      ]),
    ]),
    el('div', { className: 'en-papier__meta' }, [
      el('span', { className: 'lv-sub', text: 'Expéditeur' }),
      el('b', { text: [nomExp, adrExp].filter(Boolean).join(', ') }),
    ]),
    el('div', { className: 'en-papier__meta' }, [
      el('span', { className: 'lv-sub', text: 'Transporteur' }),
      transporteurEl,
    ]),
    el('div', { className: 'en-papier__meta' }, [
      el('span', { className: 'lv-sub', text: 'Chauffeur' }),
      el('b', { text: user?.nom || '—' }),
    ]),
    el('table', { className: 'en-papier__table' }, [
      el('thead', {}, [
        el('tr', {}, [
          el('th', { text: 'Unité' }),
          el('th', { text: 'Contenu' }),
          el('th', { className: 'is-num', text: 'Poids' }),
        ]),
      ]),
      el('tbody', {}, lignes.map((l) => el('tr', {}, [
        el('td', { className: 'co-code', text: l.codes }),
        el('td', { text: l.contenu }),
        el('td', { className: 'is-num', text: l.poids }),
      ]))),
    ]),
    el('div', { className: 'en-papier__total' }, [
      el('b', { className: 'lv-grow', text: `${enlevees.length} unité${enlevees.length > 1 ? 's' : ''}` }),
      el('b', { text: formaterPoids(poidsTotalG) }),
    ]),
    defauts.global ? el('div', { className: 'en-papier__reserve', text: `Réserve : ${defauts.global}` }) : null,
    el('div', { className: 'en-papier__sig' }, [
      sigUrl ? el('img', { attrs: { src: sigUrl, alt: 'Signature' }, className: 'en-papier__sig-img' }) : null,
      el('div', {}, [
        el('b', { text: nomExpediteur || '—' }),
        el('div', { className: 'lv-sub', text: finH ? `Signé à ${finH}` : '' }),
      ]),
    ]),
  ]);

  let ferme = false;
  let entree = null;
  const timers = [];
  const nettoyer = () => {
    if (ferme) return;
    ferme = true;
    timers.forEach((t) => window.clearTimeout(t));
    if (sigUrl) URL.revokeObjectURL(sigUrl);
    onFermer?.();
  };
  const fermer = () => {
    fermerFeuille(entree);
  };

  // Bouton « Envoyer à une autre adresse » (actif quand le bordereau existe côté serveur et réseau présent)
  const btnAutreAdresse = el('button', {
    type: 'button',
    className: 'en-lien-centre',
    text: 'Envoyer à une autre adresse',
    on: {
      click: async () => {
        if (!bServ?.id) return;
        const saisie = await demanderTexte({
          titre: 'Envoyer à une autre adresse',
          label: 'Adresse e-mail du destinataire',
          valeur: emailActif || '',
          placeholder: 'expediteur@exemple.fr',
          type: 'email',
          maxlength: 160,
          texteValider: 'Envoyer',
          valider: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? null : 'Adresse e-mail invalide.'),
        });
        if (!saisie) return;
        try {
          const rep = await apiRequest('bordereaux.envoyer', { id: bServ.id, email: saisie });
          bServ = { ...bServ, email: rep?.email || saisie, envoye_le: rep?.envoye_le || new Date().toISOString() };
          if (liv) liv.bordereau = bServ;
          emailActif = bServ.email;
          peindreEtat();
          show(`Bordereau envoyé à ${saisie}`);
        } catch (err) {
          show(err?.message || 'Envoi impossible', 'danger');
        }
      },
    },
  });
  btnAutreAdresse.hidden = !(bServ?.id && estEnLigne());

  // Relit l'état du bordereau après l'envoi de la signature pour passer de « en attente » à « envoyé ».
  const verifierStatutServeur = async () => {
    if (ferme || !estEnLigne() || !liv?.id || bServ?.envoye_le) return;
    try {
      const rep = await apiRequest('bordereaux.detail', { livraison_id: liv.id });
      const b = rep?.bordereau;
      if (ferme || !b) return;
      bServ = { id: b.id, numero: b.numero, email: b.email, envoye_le: b.envoye_le, transporteur: b.transporteur };
      if (liv) liv.bordereau = bServ;
      emailActif = b.email || emailActif;
      if (b.transporteur?.nom) transporteurEl.textContent = b.transporteur.nom;
      btnAutreAdresse.hidden = !(bServ?.id && estEnLigne());
      peindreEtat();
    } catch {
      // pas encore créé ou hors ligne : un essai suivant reprendra
    }
  };
  if (estEnLigne() && liv?.id && !bServ?.envoye_le) {
    for (const delai of [1500, 4000, 8000]) {
      timers.push(window.setTimeout(() => { void verifierStatutServeur(); }, delai));
    }
  }

  const stops = tour?.stops ?? [];
  const idx = stops.findIndex((s) => s.id === arret?.id);
  const suivant = idx >= 0 && idx + 1 < stops.length ? idx + 2 : null;
  const textePied = labelSuivant ?? (suivant ? `Aller à l’arrêt ${suivant}` : 'Terminer');

  const entete = enteteFeuille('Collecte terminée', { fermer });
  const corps = el('div', { className: 'lv-body' }, [bandeauWrap, papier, btnAutreAdresse]);
  const pied = el('div', { className: 'lv-foot' }, [
    el('button', { type: 'button', className: 'lv-pill k', text: textePied, on: { click: fermer } }),
  ]);
  entree = ouvrirFeuille([entete, corps, pied], {
    label: 'Collecte terminée',
    fermable: true,
    surFermer: nettoyer,
  });
}
