// V1.7.0.5 — Écran E6 « Collecte terminée / Bordereau » et aperçu local hors ligne (E11).
import { el } from '../ui/dom.js';
import { apiRequest } from '../api.js';
import { getUtilisateur } from '../auth.js';
import { estEnLigne } from '../connectivite.js';
import { show } from '../ui/island.js';
import { extraireDefautsParUnite } from './code-collecte.js';
import { formaterHeure, iconeLv } from './ui.js';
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
    const res = defautsParUnite[u.code] ?? '';
    if (u.source === 'scan' && !res) {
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
  const bServ = liv?.bordereau ?? null;
  const emailActif = bServ?.email || emailSaisi;
  let bandeau;
  if (bServ?.envoye_le) {
    bandeau = el('div', { className: 'lv-card en-bandeau en-bandeau--ok' }, [
      el('span', { className: 'en-bandeau__ico' }, [iconeLv('check', { taille: 20, couleur: '#1E6B32' })]),
      el('div', {}, [
        el('div', { className: 'en-bandeau__titre', text: 'Bordereau envoyé' }),
        el('div', { className: 'lv-sub', text: `${emailActif || ''} · ${formaterHeure(bServ.envoye_le)}` }),
      ]),
    ]);
  } else if (emailActif && envoiEmailActif) {
    bandeau = el('div', { className: 'lv-card en-bandeau en-bandeau--attente' }, [
      el('div', {}, [
        el('div', { className: 'en-bandeau__titre', text: 'Bordereau en attente · il partira dès qu’il y a du réseau' }),
        el('div', { className: 'lv-sub', text: emailActif }),
      ]),
    ]);
  } else {
    bandeau = el('div', { className: 'lv-card en-bandeau en-bandeau--neutre' }, [
      el('div', {}, [
        el('div', { className: 'en-bandeau__titre', text: 'Sans e-mail · bordereau disponible dans la fiche' }),
      ]),
    ]);
  }

  const user = getUtilisateur();
  const debutH = formaterHeure(arret?.arrivedAt || liv?.ouverte_le);
  const finH = formaterHeure(liv?.verrouille_le || new Date().toISOString());
  const numeroTexte = bServ?.numero ? `N° ${bServ.numero}` : 'Numéro attribué à l’envoi';

  const papier = el('div', { className: 'en-papier' }, [
    el('div', { className: 'en-papier__tete' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'en-papier__titre', text: 'Bordereau d’enlèvement' }),
        el('div', { className: 'lv-sub', text: numeroTexte }),
      ]),
      el('div', { className: 'en-papier__date' }, [
        el('div', { text: formaterDateCourte(liv?.verrouille_le) }),
        el('div', { text: debutH && finH ? `${debutH} → ${finH}` : finH }),
      ]),
    ]),
    el('div', { className: 'en-papier__meta' }, [
      el('span', { className: 'lv-sub', text: 'Expéditeur' }),
      el('b', { text: [arret?.label || arret?.name || '—', arret?.address || ''].filter(Boolean).join(', ') }),
    ]),
    el('div', { className: 'en-papier__meta' }, [
      el('span', { className: 'lv-sub', text: 'Transporteur' }),
      el('b', { text: user?.entreprise_nom || 'Transporteur' }),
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

  const fermer = () => {
    if (sigUrl) URL.revokeObjectURL(sigUrl);
    overlay.remove();
    onFermer?.();
  };

  // Bouton « Envoyer à une autre adresse » (actif quand le bordereau existe côté serveur et réseau présent)
  const btnAutreAdresse = bServ?.id && estEnLigne()
    ? el('button', {
      type: 'button',
      className: 'en-lien-centre',
      text: 'Envoyer à une autre adresse',
      on: {
        click: async () => {
          const saisie = window.prompt('Adresse e-mail du destinataire :', emailActif || '');
          if (!saisie || !saisie.trim()) return;
          try {
            await apiRequest('bordereaux.envoyer', { id: bServ.id, email: saisie.trim() });
            show(`Bordereau envoyé à ${saisie.trim()}`);
          } catch (err) {
            show(err?.message || 'Envoi impossible', 'danger');
          }
        },
      },
    })
    : null;

  const stops = tour?.stops ?? [];
  const idx = stops.findIndex((s) => s.id === arret?.id);
  const suivant = idx >= 0 && idx + 1 < stops.length ? idx + 2 : null;
  const textePied = labelSuivant ?? (suivant ? `Aller à l’arrêt ${suivant}` : 'Terminer');

  const overlay = el('div', { className: 'lv-overlay en-bordereau-overlay' }, [
    el('section', { className: 'lv-sheet', attrs: { 'aria-label': 'Collecte terminée' } }, [
      el('div', { className: 'lv-tb' }, [
        el('h1', { className: 'lv-title', text: 'Collecte terminée' }),
        el('button', {
          type: 'button', className: 'lv-x', attrs: { 'aria-label': 'Fermer' },
          on: { click: fermer },
        }, [el('span', {}, [iconeLv('fermer', { taille: 14 })])]),
      ]),
      el('div', { className: 'lv-body' }, [bandeau, papier, btnAutreAdresse]),
      el('div', { className: 'lv-foot' }, [
        el('button', { type: 'button', className: 'lv-pill', text: textePied, on: { click: fermer } }),
      ]),
    ]),
  ]);
  document.body.append(overlay);
}
