// V1.6 — Composant unique « Déplacer un ou plusieurs points vers une autre tournée » (admin, dispatcher).
// Réutilisé par En direct, Planning, Tournée type, Historique, Points, fiche de livraison et Répartition.
import { el } from './dom.js';
import { ouvrirPanneau } from './lg-panel.js';
import { apiRequest, formaterErreurApi } from '../api.js';
import { makeId } from '../storage.js';
import { notifierIle } from './ile-bureau.js';
import { dateLocaleIso } from './format.js';
import { couleurTournee } from '../bureau-format.js';

function etatTexte(t) {
  if (t.statut === 'en_cours') return 'En cours';
  return t.depart_prevu ? `Prévue ${t.depart_prevu}` : 'Prévue';
}

function restantTexte(t) {
  const n = Number(t.points_restants) || 0;
  const base = `${n} point${n > 1 ? 's' : ''} restant${n > 1 ? 's' : ''}`;
  return t.fin_estimee ? `${base} · fin ${t.fin_estimee}` : base;
}

/**
 * @param {{lieux: Array<{id:string, nom:string}>, source?: {affectation_id?:string, tournee_id?:string, nom?:string, chauffeur_nom?:string}|null,
 *   date?: string, onFini?: Function}} options
 */
export function ouvrirDeplacementPoints({ lieux = [], source = null, date = null, libelleAction = null, onFini = null } = {}) {
  if (!Array.isArray(lieux) || lieux.length === 0) return null;
  const aujourdhui = dateLocaleIso();
  let jour = date || aujourdhui;
  const verbe = libelleAction || (source ? 'Déplacer' : 'Ajouter');
  const titre = lieux.length === 1 ? `${verbe} ${lieux[0].nom}` : `${verbe} ${lieux.length} points`;
  const sousTitre = source?.nom
    ? `Actuellement : ${source.nom}${source.chauffeur_nom ? ` · ${source.chauffeur_nom}` : ''}`
    : '';

  let tournees = [];
  let choix = null;
  let portee = 'jour';
  let operationId = makeId(); // une opération = un identifiant : l'appel est rejouable sans doublon
  let panneauApi = null;

  const champDate = el('input', {
    className: 'dp-date',
    attrs: { type: 'date', value: jour, min: aujourdhui, 'aria-label': 'Date de la tournée d’arrivée' },
  });
  const zoneDate = el('label', { className: 'dp-date-ligne' }, [
    el('span', { className: 'dp-date-lib', text: 'Date d’arrivée' }),
    champDate,
  ]);
  const corpsListe = el('div', { className: 'dp-liste', attrs: { role: 'listbox', 'aria-label': 'Tournées d’arrivée' } });
  const zoneRecherche = el('input', {
    className: 'dp-recherche',
    attrs: { type: 'search', placeholder: 'Rechercher une tournée ou un chauffeur', 'aria-label': 'Rechercher une tournée', autocomplete: 'off' },
  });
  zoneRecherche.hidden = true;
  const encadre = el('p', { className: 'dp-encadre' });
  encadre.hidden = true;
  const zonePortee = el('div', { className: 'dp-portee', attrs: { role: 'radiogroup', 'aria-label': 'Portée du déplacement' } });
  zonePortee.hidden = true;
  const erreur = el('p', { className: 'dp-erreur', attrs: { role: 'alert' } });
  erreur.hidden = true;

  const idsDeplaces = new Set(lieux.map((l) => String(l.id)));

  const majPied = () => {
    if (!panneauApi) return;
    panneauApi.majAction({
      desactive: choix === null,
      libelle: choix ? `${verbe} vers ${choix.nom}` : verbe,
    });
  };

  const majPortee = () => {
    zonePortee.replaceChildren();
    const permanent = source && !source.ponctuelle && choix && !choix.ponctuelle
      && source.statut !== 'en_cours' && choix.statut !== 'en_cours';
    zonePortee.hidden = !permanent;
    if (!permanent) {
      portee = 'jour';
      return;
    }
    for (const [valeur, libelle] of [['jour', 'Seulement ce jour'], ['toujours', 'Toutes les semaines']]) {
      zonePortee.append(el('button', {
        className: `dp-portee__opt${portee === valeur ? ' is-active' : ''}`,
        attrs: { type: 'button', role: 'radio', 'aria-checked': String(portee === valeur) },
        text: libelle,
        on: { click: () => { portee = valeur; majPortee(); } },
      }));
    }
  };

  const majEncadre = () => {
    const depuisCamion = source?.statut === 'en_cours' && choix;
    encadre.hidden = !depuisCamion;
    if (depuisCamion) {
      encadre.textContent = `La marchandise est déjà dans le camion de ${source.chauffeur_nom ?? 'l’autre chauffeur'}. Prévoyez la remise à ${choix.chauffeur_nom}.`;
    }
  };

  const dessiner = () => {
    corpsListe.replaceChildren();
    const q = zoneRecherche.value.trim().toLowerCase();
    for (const t of tournees) {
      const couleur = couleurTournee(t.nom);
      if (q && !`${t.nom} ${t.chauffeur_nom}`.toLowerCase().includes(q)) continue;
      const actuelle = source && (t.affectation_id === source.affectation_id || (t.tournee_id && t.tournee_id === source.tournee_id));
      const dejaLa = (t.lieu_ids ?? []).some((id) => idsDeplaces.has(String(id)));
      const raison = actuelle ? 'Tournée actuelle' : (dejaLa ? 'Contient déjà ce point' : null);
      const ligne = el('button', {
        className: `dp-ligne${choix?.affectation_id === t.affectation_id ? ' is-selected' : ''}${raison ? ' is-disabled' : ''}`,
        attrs: { type: 'button', role: 'option', 'aria-selected': String(choix?.affectation_id === t.affectation_id), 'aria-disabled': String(Boolean(raison)) },
        on: {
          click: () => {
            if (raison) return;
            choix = t;
            erreur.hidden = true;
            dessiner();
            majPortee();
            majEncadre();
            majPied();
          },
        },
      }, [
        el('span', { className: 'dp-pastille', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'dp-ligne__texte' }, [
          el('span', { className: 'dp-ligne__nom', text: `${t.nom} · ${t.chauffeur_nom}` }),
          el('span', { className: 'dp-ligne__detail', text: raison ?? `${etatTexte(t)} · ${restantTexte(t)}` }),
        ]),
      ]);
      corpsListe.append(ligne);
    }
    if (!corpsListe.children.length) {
      corpsListe.append(el('p', { className: 'dp-vide', text: 'Aucune autre tournée ce jour-là.' }));
    }
  };

  const charger = async () => {
    try {
      const data = await apiRequest('points.tournees_cibles', { date: jour });
      tournees = Array.isArray(data?.tournees) ? data.tournees : [];
      zoneRecherche.hidden = tournees.length <= 6;
      dessiner();
    } catch (error) {
      erreur.textContent = formaterErreurApi(error, 'Impossible de charger les tournées.');
      erreur.hidden = false;
    }
  };

  const deplacer = async () => {
    if (!choix || !panneauApi) return;
    panneauApi.majAction({ chargement: true });
    const cible = { affectation_id: choix.affectation_id };
    const origine = source ? { affectation_id: source.affectation_id ?? undefined, tournee_id: source.tournee_id ?? undefined } : null;
    const nomCible = choix.nom;
    try {
      const reponse = await apiRequest('points.deplacer', {
        operation_id: operationId,
        lieu_ids: lieux.map((l) => String(l.id)),
        source: origine,
        cible,
        portee,
      });
      panneauApi.fermer();
      const peutAnnuler = Boolean(source) && portee !== 'toujours' && !reponse?.replanification
        && !['terminee', 'non_faite'].includes(String(source?.statut ?? ''));
      notifierIle({
        type: 'action',
        ton: 'succes',
        titre: `Déplacé vers ${nomCible}`,
        duree: 5000,
        action: peutAnnuler ? {
          libelle: 'Annuler',
          onClick: async () => {
            try {
              await apiRequest('points.deplacer', {
                operation_id: makeId(),
                lieu_ids: lieux.map((l) => String(l.id)),
                source: cible,
                cible: origine,
                portee: 'jour',
              });
            } catch (error) {
              notifierIle({ type: 'erreur', titre: formaterErreurApi(error, 'Annulation impossible.') });
            }
            onFini?.();
          },
        } : undefined,
      });
      onFini?.();
    } catch (error) {
      // Échec : message précis, liste rechargée, rien n'est modifié à l'écran.
      operationId = makeId();
      erreur.textContent = formaterErreurApi(error, 'Déplacement impossible.');
      erreur.hidden = false;
      panneauApi.majAction({ chargement: false, desactive: false });
      choix = null;
      await charger();
      majPortee();
      majEncadre();
      majPied();
    }
  };

  zoneRecherche.addEventListener('input', dessiner);
  champDate.addEventListener('change', () => {
    if (!champDate.value) return;
    jour = champDate.value;
    choix = null;
    erreur.hidden = true;
    majPortee();
    majEncadre();
    majPied();
    void charger();
  });

  ouvrirPanneau({
    titre,
    sousTitre,
    largeur: 460,
    action: { libelle: 'Déplacer', desactive: true, onClick: () => { void deplacer(); } },
    construire: (corps, api) => {
      panneauApi = api;
      corps.append(
        el('div', { className: 'dp-corps' }, [zoneDate, zoneRecherche, corpsListe, zonePortee, encadre, erreur]),
      );
      majPied();
      void charger();
    },
  });

  return { fermer: () => panneauApi?.fermer() };
}

/**
 * Ajoute le bouton « ⇄ » (icône seule, infobulle et aria-label, cible de 44 px sur mobile) à une ligne.
 * Le clic ne propage pas : il n'ouvre jamais la fiche de la ligne.
 */
export function ajouterBoutonDeplacer(ligne, { lieu, source, date = null, libelle = 'Déplacer', onFini = null }) {
  if (!ligne || !lieu?.id) return null;
  const bouton = el('button', {
    className: 'dp-bouton',
    attrs: { type: 'button', 'aria-label': `${libelle} ${lieu.nom ?? 'ce point'} vers une autre tournée`, title: `${libelle} vers une autre tournée` },
    text: '⇄',
    on: {
      click: (event) => {
        event.stopPropagation();
        event.preventDefault();
        ouvrirDeplacementPoints({ lieux: [lieu], source, date, onFini });
      },
      keydown: (event) => {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
      },
    },
  });
  ligne.append(bouton);

  return bouton;
}
