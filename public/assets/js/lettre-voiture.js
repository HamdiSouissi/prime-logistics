// V1.6 — Lettre de voiture : aperçu en ligne, génération, PDF (téléchargement / partage) et copie hors ligne.
import { el } from './ui/dom.js';
import { ouvrirPanneau } from './ui/lg-panel.js';
import { apiRequest, formaterErreurApi } from './api.js';
import { ecrireCache, lireCache, purgerCacheParPrefixe } from './sync-queue.js';
import { ouvrirProfilTransport } from './ui/profil-transport.js';
import { titreUnite } from './activite-config.js';

const SEPT_JOURS_MS = 7 * 24 * 3600 * 1000;
const SECTION_DE_CHAMP = {
  conducteur_nom: 'moi', conducteur_prenom: 'moi', conducteur_telephone: 'moi',
  immatriculation: 'camion',
  societe_nom: 'societe', societe_adresse: 'societe', societe_cp: 'societe', societe_ville: 'societe', societe_siren: 'societe', societe_tva: 'societe',
  expediteur_nom: 'expediteur', chargement_adresse: 'expediteur', marchandise_nature: 'expediteur',
};
const LIBELLE_SECTION = { moi: 'Compléter mes informations', camion: 'Compléter mon camion', societe: 'Compléter la société de transport', expediteur: 'Compléter l’expéditeur et la marchandise' };

let ouverts = 0;

export function cleCache({ tourneeId, affectationId, lieuId }) {
  return `lv:${affectationId || tourneeId || 'x'}:${lieuId || 'tournee'}`;
}

function heureFr(iso) {
  const d = iso ? new Date(String(iso).replace(' ', 'T')) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', hour12: false }) : '—';
}

function dateFr(iso) {
  const d = iso ? new Date(String(iso).replace(' ', 'T')) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('fr-FR') : '—';
}

/** Copie des données sans numéro ni date d'établissement : sert à détecter un changement. */
function empreinte(donnees) {
  const { numero, date_etablissement: _d, ...reste } = donnees ?? {};
  return JSON.stringify(reste);
}

async function chargerPdf(id) {
  const reponse = await fetch(`api/?action=lettrevoiture.pdf&id=${encodeURIComponent(id)}`, { credentials: 'same-origin' });
  if (!reponse.ok) throw new Error('PDF indisponible');
  return reponse.arrayBuffer();
}

function blocLettre(donnees, numero, livraisons = {}) {
  const t = donnees.transporteur ?? {};
  const v = donnees.vehicule ?? {};
  const livs = livraisons && typeof livraisons === 'object' ? livraisons : {};
  const ligne = (lib, val) => el('p', { className: 'lv-ligne' }, [el('span', { className: 'lv-lib', text: `${lib} : ` }), el('span', { text: val || '—' })]);
  const bloc = (titre, enfants) => el('section', { className: 'lv-bloc' }, [el('h3', { className: 'lv-bloc__titre', text: titre }), ...enfants]);
  const nbDest = (donnees.destinataires ?? []).length;
  const racine = el('div', { className: 'lv-document' }, [
    el('h2', { className: 'lv-titre', text: 'LETTRE DE VOITURE' }),
    el('p', { className: 'lv-sous', text: 'Transport routier intérieur de marchandises' }),
    el('p', { className: 'lv-num', text: numero ? `N° ${numero}` : 'Aperçu (numéro attribué à la génération)' }),
    ligne('Prise en charge', `${dateFr(donnees.prise_en_charge?.at)} à ${heureFr(donnees.prise_en_charge?.at)}${donnees.prise_en_charge?.prevue ? ' (prévue)' : ''}`),
    bloc('Transporteur', [
      ligne('Nom', t.nom), ligne('Adresse', [t.adresse, t.cp, t.ville].filter(Boolean).join(' ')),
      ligne('Identifiant', t.siren ? `SIREN ${t.siren}` : (t.tva ? `TVA ${t.tva}` : '')), ligne('Licence', t.licence), ligne('Téléphone', t.telephone),
    ]),
    bloc('Expéditeur', [ligne('Nom', donnees.expediteur?.nom), ligne('Chargement', donnees.expediteur?.adresse_chargement)]),
    bloc('Conducteur', [ligne('Nom', [donnees.conducteur?.prenom, donnees.conducteur?.nom].filter(Boolean).join(' ')), ligne('Téléphone', donnees.conducteur?.telephone)]),
    bloc('Véhicule', [
      ligne('Immatriculation', v.immatriculation), ligne('Modèle', v.modele),
      ...[['Type', v.type], ['Remorque', v.remorque], ['PTAC', v.ptac_kg ? `${v.ptac_kg} kg` : ''], ['Charge utile', v.charge_utile_kg ? `${v.charge_utile_kg} kg` : ''],
        ['Température', v.temperature && !Number.isNaN(Number(v.temperature)) ? `${v.temperature} °C` : v.temperature]]
        .filter(([, val]) => val).map(([lib, val]) => ligne(lib, val)),
    ]),
    donnees.type === 'point'
      ? bloc('Destinataire', [ligne('Nom', donnees.destinataires?.[0]?.nom), ligne('Adresse', donnees.destinataires?.[0]?.adresse)])
      : bloc('Destinataires', [el('p', { className: 'lv-ligne', text: `Voir l’état récapitulatif : ${nbDest} destinataire${nbDest > 1 ? 's' : ''}` })]),
    bloc('Marchandise', [
      ligne('Nature', donnees.nature), ligne(donnees.unite === 'colis' ? 'Colis' : 'Cagettes', String(donnees.total_cagettes ?? 0)),
      ligne('Poids', donnees.total_poids_kg != null ? `${donnees.total_poids_kg} kg` : 'non renseigné'),
    ]),
  ]);
  if (donnees.type === 'point') {
    const dest0 = donnees.destinataires?.[0];
    const liv = dest0?.lieu_id ? livs[dest0.lieu_id] : null;
    if (liv && (liv.livree || liv.heure || liv.responsable || liv.signature_media_id)) {
      const enfantsLiv = [];
      if (liv.heure) enfantsLiv.push(ligne('Heure de livraison', `${dateFr(liv.heure)} à ${heureFr(liv.heure)}`));
      if (liv.responsable) enfantsLiv.push(ligne('Responsable', liv.responsable));
      if (liv.signature_media_id) {
        enfantsLiv.push(el('img', {
          className: 'lv-signature-img',
          attrs: {
            src: `api/?action=medias.get&id=${encodeURIComponent(liv.signature_media_id)}`,
            alt: 'Signature du destinataire',
          },
        }));
      }
      racine.append(bloc('Livraison et signature', enfantsLiv));
    }
  } else {
    const table = el('table', { className: 'lv-table' }, [
      el('thead', {}, [el('tr', {}, ['N°', 'Destinataire', 'Adresse', 'Nature', donnees.unite === 'colis' ? 'Colis' : 'Cagettes', 'Poids (kg)', 'Livraison'].map((h) => el('th', { text: h })))]),
      ...(donnees.destinataires ?? []).map((p, i) => {
        const liv = p.lieu_id ? livs[p.lieu_id] : null;
        const texteLiv = liv?.heure
          ? `${heureFr(liv.heure)}${liv.responsable ? ` · ${liv.responsable}` : ''}`
          : (liv?.responsable || '—');
        const lignesTbody = [el('tr', {}, [
          el('td', { text: String(i + 1) }), el('td', { text: `${p.nom ?? ''}${p.numero ? ` (n° ${p.numero})` : ''}` }), el('td', { text: p.adresse ?? '' }),
          el('td', { text: donnees.nature || '—' }),
          el('td', { text: p.cagettes ?? '—' }), el('td', { text: p.poids_kg ?? '—' }),
          el('td', { text: texteLiv }),
        ])];
        if ((p.produits ?? []).length) {
          lignesTbody.push(el('tr', { className: 'lv-produits' }, [
            el('td', { attrs: { colspan: '7' }, text: `Produits : ${p.produits.map((x) => `${x.quantite} × ${x.libelle}`).join(' ; ')}` }),
          ]));
        }
        return el('tbody', {}, lignesTbody);
      }),
    ]);
    racine.append(bloc('État récapitulatif', [table]));
  }

  return racine;
}

/**
 * @param {{type: 'tournee'|'point', tourneeId?: string|null, affectationId?: string|null, lieuId?: string|null}} options
 */
export function ouvrirLettreVoiture({ type = 'tournee', tourneeId = null, affectationId = null, lieuId = null } = {}) {
  if (ouverts > 0) return null;
  ouverts += 1;
  const demande = { type, ...(tourneeId ? { tournee_id: tourneeId } : {}), ...(affectationId ? { affectation_id: affectationId } : {}), ...(lieuId ? { lieu_id: lieuId } : {}) };
  let cle = cleCache({ tourneeId, affectationId, lieuId });
  const quantites = {};
  const quantitesSaisies = new Set();
  let panneau = null;
  let pdfBuffer = null;
  let lettreCourante = null;

  const zone = el('div', { className: 'lv-corps' });
  const pied = el('div', { className: 'lv-actions' });

  const message = (texte, ton = '') => el('p', { className: `lv-message ${ton}`, text: texte });

  const telecharger = () => {
    if (!pdfBuffer || !lettreCourante) return;
    const url = URL.createObjectURL(new Blob([pdfBuffer], { type: 'application/pdf' }));
    const a = el('a', { attrs: { href: url, download: `Lettre-de-voiture_${lettreCourante.numero}.pdf` } });
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const partager = async () => {
    if (!pdfBuffer || !lettreCourante) return;
    const fichier = new File([pdfBuffer], `Lettre-de-voiture_${lettreCourante.numero}.pdf`, { type: 'application/pdf' });
    // Le PDF est déjà en mémoire : le partage part directement du toucher (exigence iPhone).
    if (navigator.canShare?.({ files: [fichier] })) {
      try {
        await navigator.share({ files: [fichier], title: `Lettre de voiture ${lettreCourante.numero}` });
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }
    telecharger();
  };

  const sauverCache = async () => {
    if (!lettreCourante) return;
    try {
      const cleStable = cleCache({
        affectationId: affectationId || lettreCourante.affectation_id || null,
        tourneeId,
        lieuId,
      });
      cle = cleStable;
      await ecrireCache(cleStable, { lettre: lettreCourante, pdf: pdfBuffer, at: Date.now() });
    } catch {
      // cache indisponible : la lettre reste consultable en ligne
    }
  };

  const afficherLettre = (lettre, { modifie = false, hors = null, livraisons = null, donneesApercu = null } = {}) => {
    lettreCourante = lettre;
    zone.replaceChildren();
    pied.replaceChildren();
    if (hors) zone.append(message(`Version du ${hors}`, 'lv-info'));
    if (modifie) {
      zone.append(message('Des informations ont changé depuis la dernière lettre.', 'lv-alerte'));
      zone.append(blocLettre(donneesApercu ?? lettre.donnees, null, livraisons ?? lettre.livraisons ?? {}));
      if (pdfBuffer && lettre.numero) {
        pied.append(el('button', { className: 'lv-btn', attrs: { type: 'button' }, text: `Ancienne version ${lettre.numero}`, on: { click: telecharger } }));
      }
      pied.append(el('button', { className: 'lv-btn lv-btn--principal', attrs: { type: 'button' }, text: 'Mettre à jour la lettre', on: { click: () => { void generer(); } } }));
      return;
    }
    zone.append(blocLettre(lettre.donnees, lettre.numero, livraisons ?? lettre.livraisons ?? {}));
    pied.append(
      el('button', { className: 'lv-btn', attrs: { type: 'button' }, text: 'Télécharger le PDF', on: { click: telecharger } }),
      el('button', { className: 'lv-btn lv-btn--principal', attrs: { type: 'button' }, text: 'Partager', on: { click: () => { void partager(); } } }),
    );
  };

  // PDF non reçu : la lettre reste lisible, avec un bouton pour réessayer (jamais un bandeau d'erreur seul).
  const signalerPdfAbsent = (lettre) => {
    zone.prepend(message('Le PDF n’a pas pu être chargé.', 'lv-erreur'));
    pied.replaceChildren(el('button', {
      className: 'lv-btn lv-btn--principal',
      attrs: { type: 'button' },
      text: 'Réessayer le PDF',
      on: {
        click: async () => {
          pdfBuffer = await chargerPdf(lettre.id).catch(() => null);
          afficherLettre(lettre);
          if (pdfBuffer) await sauverCache();
          else signalerPdfAbsent(lettre);
        },
      },
    }));
  };

  const afficherManquants = (manquants) => {
    zone.replaceChildren();
    pied.replaceChildren();
    zone.append(message('Il manque des informations pour établir la lettre de voiture :', 'lv-alerte'));
    const liste = el('ul', { className: 'lv-manquants' });
    const sections = new Set();
    for (const m of manquants) {
      if (m.ou === 'quantite') {
        const input = el('input', {
          className: 'lv-input',
          attrs: {
            type: 'number', min: '0', inputmode: 'numeric',
            placeholder: titreUnite(), 'aria-label': m.libelle, id: `lv-q-${m.lieu_id}`,
            value: quantites[m.lieu_id]?.cagettes ?? '',
          },
        });
        const inputPoids = el('input', {
          className: 'lv-input lv-input--poids',
          attrs: {
            type: 'number', min: '0', step: '0.1', inputmode: 'decimal',
            placeholder: 'Poids kg (opt.)', 'aria-label': `Poids en kg pour ${m.libelle}`, id: `lv-p-${m.lieu_id}`,
            value: quantites[m.lieu_id]?.poids_kg ?? '',
          },
        });
        const majQ = () => {
          quantitesSaisies.add(m.lieu_id);
          quantites[m.lieu_id] = {
            ...(quantites[m.lieu_id] ?? {}),
            cagettes: input.value,
            poids_kg: inputPoids.value !== '' ? inputPoids.value : null,
          };
          if (input.value !== '') void charger();
        };
        input.addEventListener('change', majQ);
        inputPoids.addEventListener('change', majQ);
        liste.append(el('li', { className: 'lv-manquant' }, [
          el('label', { attrs: { for: `lv-q-${m.lieu_id}` }, text: m.libelle }),
          el('span', { className: 'lv-manquant__champs' }, [input, inputPoids]),
        ]));
      } else if (m.ou === 'profil') {
        const section = SECTION_DE_CHAMP[m.champ];
        if (section && !sections.has(section)) {
          sections.add(section);
          liste.append(el('li', { className: 'lv-manquant' }, [
            el('span', { text: m.libelle }),
            el('button', { className: 'lv-btn', attrs: { type: 'button' }, text: LIBELLE_SECTION[section], on: { click: () => { void ouvrirProfilTransport({ section, onEnregistre: () => { void charger(); } }); } } }),
          ]));
        } else if (!section) {
          liste.append(el('li', { className: 'lv-manquant' }, [el('span', { text: m.libelle })]));
        }
      } else {
        liste.append(el('li', { className: 'lv-manquant' }, [el('span', { text: m.libelle })]));
      }
    }
    zone.append(liste);
    pied.append(el('button', { className: 'lv-btn lv-btn--principal', attrs: { type: 'button', disabled: 'disabled' }, text: 'Générer la lettre' }));
  };

  async function generer() {
    pied.replaceChildren(el('button', { className: 'lv-btn lv-btn--principal', attrs: { type: 'button', disabled: 'disabled' }, text: 'Génération…' }));
    try {
      const data = await apiRequest('lettrevoiture.generer', { ...demande, quantites });
      const lettre = data.lettre;
      lettreCourante = lettre;
      pdfBuffer = await chargerPdf(lettre.id).catch(() => null);
      afficherLettre(lettre);
      if (pdfBuffer) await sauverCache();
      else signalerPdfAbsent(lettre);
    } catch (error) {
      const m = error?.details?.manquants;
      if (Array.isArray(m)) afficherManquants(m);
      else zone.prepend(message(formaterErreurApi(error, 'Génération impossible.'), 'lv-erreur'));
    }
  }

  async function charger() {
    zone.replaceChildren(message('Chargement…'));
    pied.replaceChildren();
    try {
      // Lit d'abord la dernière lettre valide pour reprendre les quantités saisies à la main (B7).
      let liste = { lettres: [] };
      try {
        liste = await apiRequest('lettrevoiture.liste', demande);
      } catch (err) {
        if (err?.code === 'NETWORK_ERROR' || err?.status === 0) throw err;
      }
      const derniere = (liste.lettres ?? []).find((l) => l.statut === 'valide' && l.type === type && (type !== 'point' || l.donnees?.destinataires?.[0]?.lieu_id === lieuId));
      if (derniere?.affectation_id && !affectationId) {
        cle = cleCache({ affectationId: derniere.affectation_id, tourneeId, lieuId });
      }
      if (derniere?.donnees?.destinataires) {
        for (const d of derniere.donnees.destinataires) {
          if (!d?.lieu_id || quantitesSaisies.has(d.lieu_id)) continue;
          const qReprise = {};
          // Ne reprend les cagettes de la lettre précédente que si elles avaient été saisies à la main
          // (sinon la préparation ou le chargement à jour doivent prévaloir).
          if (d.cagettes_source === 'saisie' && d.cagettes !== null && d.cagettes !== undefined) {
            qReprise.cagettes = d.cagettes;
          }
          if (d.poids_kg !== null && d.poids_kg !== undefined) {
            qReprise.poids_kg = d.poids_kg;
          }
          if (Object.keys(qReprise).length > 0) {
            quantites[d.lieu_id] = qReprise;
          }
        }
      }
      const ap = await apiRequest('lettrevoiture.apercu', { ...demande, quantites });
      if (ap.affectation_id && !affectationId) {
        cle = cleCache({ affectationId: ap.affectation_id, tourneeId, lieuId });
      }
      if (ap.manquants?.length) {
        afficherManquants(ap.manquants);
        return;
      }
      // Comparaison par empreinte serveur (B8 : immunisée contre le réordonnancement JSON de MySQL).
      const identique = derniere
        ? (derniere.empreinte && ap.empreinte ? derniere.empreinte === ap.empreinte : empreinte(derniere.donnees) === empreinte(ap.donnees))
        : false;
      if (derniere && identique) {
        pdfBuffer = await chargerPdf(derniere.id).catch(() => null);
        afficherLettre(derniere);
        if (pdfBuffer) await sauverCache();
        else signalerPdfAbsent(derniere);
        return;
      }
      if (derniere) {
        pdfBuffer = await chargerPdf(derniere.id).catch(() => null);
        // Affiche les nouvelles données en aperçu (sans l'ancien numéro) et garde l'ancien PDF sous un libellé clair.
        afficherLettre(derniere, { modifie: true, donneesApercu: ap.donnees, livraisons: ap.livraisons ?? derniere.livraisons ?? {} });
        return;
      }
      zone.replaceChildren(blocLettre(ap.donnees, null, ap.livraisons ?? {}));
      // M14 : permet aussi de renseigner le poids optionnel par point avant génération.
      const dests = ap.donnees?.destinataires ?? [];
      if (dests.length > 0) {
        const blocPoids = el('details', { className: 'lv-poids-opt' }, [
          el('summary', { text: 'Renseigner le poids par point (optionnel)' }),
          el('ul', { className: 'lv-manquants' }, dests.map((d) => {
            const inp = el('input', {
              className: 'lv-input lv-input--poids',
              attrs: {
                type: 'number', min: '0', step: '0.1', inputmode: 'decimal',
                placeholder: 'kg', 'aria-label': `Poids en kg pour ${d.nom}`,
                value: quantites[d.lieu_id]?.poids_kg ?? (d.poids_kg ?? ''),
              },
            });
            inp.addEventListener('change', () => {
              quantitesSaisies.add(d.lieu_id);
              quantites[d.lieu_id] = {
                ...(quantites[d.lieu_id] ?? {}),
                poids_kg: inp.value !== '' ? inp.value : null,
              };
              void charger();
            });
            return el('li', { className: 'lv-manquant' }, [el('span', { text: d.nom }), inp]);
          })),
        ]);
        zone.append(blocPoids);
      }
      pied.append(el('button', { className: 'lv-btn lv-btn--principal', attrs: { type: 'button' }, text: 'Générer la lettre', on: { click: () => { void generer(); } } }));
    } catch (error) {
      // Hors ligne : la dernière lettre générée s'ouvre quand même (clé affectation prioritaire, repli tournee).
      let copie = await lireCache(cle).catch(() => null);
      if (!copie && tourneeId && affectationId) {
        copie = await lireCache(`lv:${tourneeId}:${lieuId || 'tournee'}`).catch(() => null);
      }
      if (copie?.lettre && copie.at && Date.now() - copie.at < SEPT_JOURS_MS) {
        pdfBuffer = copie.pdf ?? null;
        const d = new Date(copie.at);
        afficherLettre(copie.lettre, { hors: `${d.toLocaleDateString('fr-FR')} ${heureFr(d.toISOString())}` });
        if (!pdfBuffer) pied.replaceChildren(message('PDF non disponible hors ligne.'));
        return;
      }
      zone.replaceChildren(message(formaterErreurApi(error, 'Lettre de voiture indisponible.'), 'lv-erreur'));
    }
  }

  panneau = ouvrirPanneau({
    titre: 'Lettre de voiture',
    sousTitre: type === 'point' ? 'Un seul point' : 'Tournée entière',
    largeur: 560,
    onFermer: () => { ouverts = Math.max(0, ouverts - 1); },
    construire: (corps) => {
      corps.append(el('div', { className: 'lv-conteneur' }, [zone, pied]));
      void charger();
    },
  });

  return panneau;
}

/** Efface les copies hors ligne de plus de 7 jours (appelé à l'ouverture de l'application). */
export async function purgerCopiesLettres() {
  return purgerCacheParPrefixe('lv:', SEPT_JOURS_MS);
}

/**
 * Bouton « Lettre de voiture » réutilisable. Masqué (null) pour une tournée sans compte ou sans affectation.
 * @param {{type?: 'tournee'|'point', tourneeId?: string|null, affectationId?: string|null, lieuId?: string|null, classe?: string}} options
 */
export function boutonLettreVoiture({ type = 'tournee', tourneeId = null, affectationId = null, lieuId = null, classe = 'pl-btn pl-btn--secondary' } = {}) {
  if (!tourneeId && !affectationId) return null;
  return el('button', {
    className: `lv-ouvrir ${classe}`,
    attrs: { type: 'button' },
    text: 'Lettre de voiture',
    on: { click: () => { ouvrirLettreVoiture({ type, tourneeId, affectationId, lieuId }); } },
  });
}
