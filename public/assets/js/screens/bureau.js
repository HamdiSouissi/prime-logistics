// V1.2 Design LG — écrans « bureau » de la fenêtre qui n'ont pas encore de
// contenu en V1.2 : En direct et Statistiques. Écrans vides propres, avec une
// phrase d'explication et aucune donnée (jamais de chiffres fictifs).
// « Points » rejoint le carnet des lieux au lot suivant du design.

import { accord, derouleActif, libelleActivite, motUnite } from '../activite-config.js';
import { boutonLettreVoiture, ouvrirLettreVoiture } from '../lettre-voiture.js';
import { clear, el } from '../ui/dom.js';
import { apiRequest } from '../api.js';
import { getConfigLivraison, getEntreprise } from '../auth.js';
import { iconeLv } from '../livraison/ui.js';
import { fermerFicheBureau, ouvrirFicheLivraison } from '../livraison/fiche.js';
import { couleurTournee, nomCourt, prenomDe } from '../bureau-format.js';
import { showToast } from '../ui/toast.js';
import { ajouterBoutonDeplacer } from '../ui/deplacer-points.js';
import { getState, SCREENS, setState } from '../state.js';
import {
  arreterEnDirect,
  cadrerFenetreBureau,
  chargerEnDirect,
  couperAuPoint,
  demanderTraceTournee,
  demarrerEnDirect,
  geometrieLeg,
  iconeCamion,
  joindreSegments,
  obtenirTour,
} from '../live-direct.js';
import { barreTitre } from '../liquid-glass.js';
import { estEnRetard, styleEcart, texteEcart } from '../ui/ecart.js';
import { getBureauLiveLayer, getMapInstance } from '../map.js';
import { creerMarqueurArret } from '../map-stop-marker.js';
import { attacherPopupArret, chargerInfosJour, dateAujourdhuiIso } from '../map-stop-popup.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgBackChevron() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M15 5l-7 7 7 7');
  p.setAttribute('stroke', '#0A0A0A');
  p.setAttribute('stroke-width', '2.4');
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke-linecap', 'round');
  svg.append(p);
  return svg;
}

function svgPhone() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '17');
  svg.setAttribute('height', '17');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M6.5 3.5l3 .5 1.5 4-2 1.5a11 11 0 0 0 5.5 5.5l1.5-2 4 1.5.5 3c-.2 1.3-1.3 2.2-2.6 2.1C10.6 19 5 13.4 4.4 6.1c-.1-1.3.8-2.4 2.1-2.6z');
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke', '#0A0A0A');
  p.setAttribute('stroke-width', '2');
  p.setAttribute('stroke-linejoin', 'round');
  svg.append(p);
  return svg;
}

function svgCentrer() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '17');
  svg.setAttribute('height', '17');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('cx', '12');
  c.setAttribute('cy', '12');
  c.setAttribute('r', '7');
  c.setAttribute('fill', 'none');
  c.setAttribute('stroke', '#0A0A0A');
  c.setAttribute('stroke-width', '2');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M12 2v4M12 18v4M2 12h4M18 12h4');
  p.setAttribute('stroke', '#0A0A0A');
  p.setAttribute('stroke-width', '2');
  p.setAttribute('stroke-linecap', 'round');
  svg.append(c, p);
  return svg;
}

function dateCourteAujourdhui() {
  const brut = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  }).format(new Date());
  return brut ? brut.charAt(0).toUpperCase() + brut.slice(1) : '';
}

function heureCourte(dh) {
  const texte = typeof dh === 'string' ? dh : '';
  return texte.length >= 16 ? texte.slice(11, 16) : '—';
}

function monterRetourEnDirect() {
  const bureauRoot = document.getElementById('bureau-root');
  if (!bureauRoot) return;
  let btn = bureauRoot.querySelector('.sd-float-back');
  if (!btn) {
    btn = el('button', {
      type: 'button',
      className: 'lg pill sd-float-back',
      attrs: { 'aria-label': 'Retour au suivi en direct' },
      on: { click: () => setState({ enDirectDetailId: null }) },
    }, [svgBackChevron(), document.createTextNode('En direct'), el('span', { className: 'sd-live', attrs: { 'aria-hidden': 'true' } })]);
    const dock = bureauRoot.querySelector('#lg-dock');
    if (dock) bureauRoot.insertBefore(btn, dock);
    else bureauRoot.append(btn);
  }
  btn.hidden = false;
}

/** « Suivi en direct » (V1.3) : carte unique plein écran + fenêtre d'avancement. */
/** Détail d'une tournée en cours (V1.3 — SuiviDetail.html). */
/** « 2/3 colis remis · 1 refusé » pour un arrêt. */
function resumeColis(colis) {
  if (!colis?.length) return '';
  const nb = (statuts) => colis.filter((c) => statuts.includes(c.statut)).length;
  return [
    `${nb(['livre'])}/${colis.length} ${motUnite(colis.length)} ${accord('remis', 'livrées')}`,
    nb(['refuse']) ? `${nb(['refuse'])} refusé` : '',
    nb(['avarie']) ? `${nb(['avarie'])} abîmé` : '',
    nb(['retour']) ? `${nb(['retour'])} à ramener` : '',
    nb(['manquant']) ? `${nb(['manquant'])} manquant` : '',
  ].filter(Boolean).join(' · ');
}

function renderDetailTournee(root, tour) {
  arreterEnDirect();
  clear(root);
  root.dataset.ecran = 'suividetail';
  monterRetourEnDirect();

  const couleur = couleurTournee(tour.tournee_type ?? tour.tournee_type?.nom);
  const nomTour = tour.tournee_type?.nom ?? 'Tournée';
  const nomChauffeur = nomCourt(tour.chauffeur?.nom) || '—';
  const prenom = prenomDe(tour.chauffeur?.nom) || 'le chauffeur';
  const total = Number(tour.compteurs?.total || 0);
  const livres = Number(tour.compteurs?.livres || 0);
  const ecart = tour.ecart_min;
  const ecartNum = ecart === null || ecart === undefined ? null : Math.round(Number(ecart));

  let tagClasse = 'tag--ecart';
  let tagTexte = ecartNum === null ? 'À l\u2019heure' : texteEcart(ecartNum);
  let tagStyle = ecartNum === null ? {} : styleEcart(ecartNum);
  if (tour.en_pause) {
    tagClasse = 'tag--pause';
    tagTexte = 'En pause';
    tagStyle = {};
  } else if (tour.statut === 'terminee') {
    tagClasse = 'tag--ok';
    tagTexte = ecartNum === null ? 'Terminée' : `Terminée · ${texteEcart(ecartNum)}`;
    tagStyle = ecartNum === null ? {} : styleEcart(ecartNum);
  } else if (estEnRetard(ecartNum)) {
    tagClasse = 'tag--ecart tag--late';
  }

  // Retour à la liste du suivi en direct, dans la barre de titre (en plus du bouton sur la carte et d'Échap).
  const btnRetour = el('button', {
    type: 'button',
    className: 'sd-det-back',
    attrs: { 'aria-label': 'Retour au suivi en direct' },
    on: { click: () => setState({ enDirectDetailId: null }) },
  }, [svgBackChevron(), el('span', { text: 'En direct' }), el('span', { className: 'sd-live', attrs: { 'aria-hidden': 'true' } })]);

  const tb = el('div', { className: 'tb' }, [
    btnRetour,
    el('i', { className: 'dot', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
    el('span', { className: 'tb-title ell', text: `${nomTour} · ${nomChauffeur}` }),
    el('span', { className: `tag ${tagClasse}`, style: tagStyle, text: tagTexte }),
  ]);

  const ecartTexte = ecartNum === null ? '—' : `${ecartNum > 0 ? '+' : ''}${ecartNum} min`;
  const ecartClasse = ecartNum !== null && ecartNum > 5 ? ' is-late' : (ecartNum !== null && ecartNum < -5 ? ' is-ok' : '');
  const finPrevue = tour.fin_prevue ? `~${heureCourte(tour.fin_prevue)}` : '—';

  const kpis = el('div', { className: 'gc sd-det-kpis' }, [
    el('div', { className: 'sd-det-kpi' }, [
      el('div', { className: 'sub sd-det-kpi__lbl', text: 'Livrés' }),
      el('div', { className: 'num sd-det-kpi__val', text: total > 0 ? `${livres}/${total}` : String(livres) }),
    ]),
    el('div', { className: 'sd-det-kpi' }, [
      el('div', { className: 'sub sd-det-kpi__lbl', text: 'Fin prévue' }),
      el('div', { className: 'num sd-det-kpi__val', text: finPrevue }),
    ]),
    el('div', { className: 'sd-det-kpi' }, [
      el('div', { className: 'sub sd-det-kpi__lbl', text: 'Écart' }),
      el('div', { className: `num sd-det-kpi__val${ecartClasse}`, text: ecartTexte }),
    ]),
  ]);

  let centrerCarte = null;
  const actions = el('div', { className: 'sd-det-actions' }, [
    el('button', {
      type: 'button',
      className: 'pill pg',
      on: {
        click: () => {
          if (tour.chauffeur?.telephone) {
            globalThis.location.href = `tel:${tour.chauffeur.telephone}`;
          } else {
            showToast('Aucun numéro renseigné');
          }
        },
      },
    }, [svgPhone(), document.createTextNode(`Appeler ${prenom}`)]),
    el('button', {
      type: 'button',
      className: 'pill pg',
      on: { click: () => centrerCarte?.(true) },
    }, [svgCentrer(), document.createTextNode('Centrer')]),
    boutonLettreVoiture({
      type: 'tournee',
      tourneeId: String(tour.id).startsWith('affectation-') ? null : tour.id,
      affectationId: tour.affectation_id ?? null,
      classe: 'pill pg',
    }),
  ].filter(Boolean));

  const activiteActive = derouleActif();
  const arrets = tour.arrets ?? [];
  const suivantIndex = arrets.findIndex((arret) => arret.statut === 'a_venir');
  let ligneSelectionnee = null;
  const selectionnerLigne = (row) => {
    if (ligneSelectionnee && ligneSelectionnee !== row) {
      ligneSelectionnee.style.background = '';
      ligneSelectionnee.style.boxShadow = '';
    }
    ligneSelectionnee = row;
    if (row) {
      row.style.background = 'rgba(10,132,255,.12)';
      row.style.boxShadow = 'inset 3px 0 0 #0A84FF';
    }
  };

  const lignesArrets = arrets.map((arret, index) => {
    const num = String(index + 1);
    const livree = arret.statut === 'livre';
    const echec = arret.statut === 'echec';
    const suivant = index === suivantIndex && tour.statut === 'en_cours';
    const heureDone = heureCourte(arret.fin_sur_place ?? arret.arrivee_reelle);
    const heurePrevue = heureCourte(arret.arrivee_prevue);
    const liv = arret.livraison || null;

    if (activiteActive) {
      const estEchec = echec || liv?.statut === 'echec';
      const estLivree = !estEchec && (liv?.statut === 'verrouillee' || livree);
      const estEnCoursLiv = !estEchec && !estLivree && liv?.statut === 'en_cours';
      const estCourant = estEnCoursLiv || (!estEchec && !estLivree && suivant);

      let rond = null;
      let nomClasse = 'ell sd-stop-name';
      let droite = null;
      let subReste = '';
      let subFail = false;

      if (estLivree) {
        rond = el('span', { className: 'n n--done', text: '✓', attrs: { 'aria-hidden': 'true' } });
        nomClasse = 'ell sd-stop-name sd-stop-name--done';
        const lblFait = libelleActivite('fait_singulier', 'Livrée');
        droite = el('span', { className: 'num sd-stop-status-ok', text: heureDone !== '—' ? `${lblFait} ${heureDone}` : lblFait });
      } else if (estEnCoursLiv) {
        rond = el('span', { className: 'n n--current', style: { background: couleur }, text: num });
        nomClasse = 'ell sd-stop-name sd-stop-name--current';
        subReste = `Sur place · étape ${liv.etape_courante || 'A'}`;
        droite = el('span', { className: 'sd-stop-status-fail', text: 'Sur place' });
      } else if (estEchec) {
        rond = el('span', { className: 'n n--fail', text: '✕', attrs: { 'aria-hidden': 'true' } });
        subReste = arret.motif_echec || '';
        subFail = Boolean(arret.motif_echec);
        droite = el('span', { className: 'num sd-stop-status-fail', text: heureDone !== '—' ? `Échec ${heureDone}` : 'Échec' });
      } else if (suivant) {
        rond = el('span', { className: 'n n--current', style: { background: couleur }, text: num });
        nomClasse = 'ell sd-stop-name sd-stop-name--current';
        subReste = heurePrevue !== '—' ? `arrivée ~${heurePrevue}` : 'Prochain arrêt';
        droite = el('span', { className: 'sd-stop-status-fail', text: 'En route' });
      } else {
        rond = el('span', { className: 'n n--upcoming', text: num });
        droite = el('span', { className: 'num sub sd-stop-time', text: heurePrevue !== '—' ? `~${heurePrevue}` : '—' });
      }

      const numMag = arret.numero ? `N° ${arret.numero}` : '';
      const subFinal = [numMag, subReste, resumeColis(arret.colis)].filter(Boolean).join(' · ');
      const nbSync = liv ? Math.max(0, Number(liv.medias_declares || 0) - Number(liv.medias_recus || 0)) : 0;
      const syncLigne = nbSync > 0
        ? el('span', { className: 'sd-stop-sync' }, [
          (() => {
            const ico = iconeLv('fleche-haut', { taille: 11, couleur: '#0A6CE0', epaisseur: 2.4 });
            ico.classList.add('sd-sync-arrow');
            return ico;
          })(),
          document.createTextNode(`${nbSync} photo${nbSync > 1 ? 's' : ''} en cours d'envoi`),
        ])
        : null;

      const ouvrable = Boolean(liv || livree || echec);
      const contenu = [
        rond,
        el('span', { className: 'sd-stop-body' }, [
          el('span', { className: nomClasse, text: arret.nom || `Arrêt ${num}` }),
          syncLigne,
          subFinal !== ''
            ? el('span', { className: `sub ell sd-stop-sub${subFail ? ' sd-stop-sub--fail' : ''}`, text: subFinal })
            : null,
        ]),
        droite,
      ];
      if (ouvrable) {
        contenu.push(iconeLv('chevron-droit', { taille: 12, couleur: '#8A8A8E' }));
      }

      const row = el('div', { className: `row${estCourant ? ' sd-row--current' : ''}` }, contenu);
      if (ouvrable) {
        row.style.cursor = 'pointer';
        row.setAttribute('role', 'button');
        row.setAttribute('tabindex', '0');
        const activer = () => {
          selectionnerLigne(row);
          void ouvrirFicheLivraison({
            arretId: arret.id,
            stop: arret,
            tour,
            surFermer: () => selectionnerLigne(null),
          });
        };
        row.addEventListener('click', activer);
        row.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            activer();
          }
        });
      }
      return row;
    }

    if (livree) {
      return el('div', { className: 'row' }, [
        el('span', { className: 'n n--done', text: '✓', attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'ell sd-stop-body sd-stop-name sd-stop-name--done', text: arret.nom || `Arrêt ${num}` }),
        el('span', { className: 'num sd-stop-status-ok', text: heureDone !== '—' ? `${libelleActivite('fait_singulier', 'Livrée')} ${heureDone}` : libelleActivite('fait_singulier', 'Livrée') }),
      ]);
    }
    if (echec) {
      return el('div', { className: 'row' }, [
        el('span', { className: 'n n--fail', text: '✕', attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'sd-stop-body' }, [
          el('span', { className: 'ell sd-stop-name', text: arret.nom || `Arrêt ${num}` }),
          arret.motif_echec ? el('span', { className: 'sub ell sd-stop-sub sd-stop-sub--fail', text: arret.motif_echec }) : null,
        ]),
        el('span', { className: 'num sd-stop-status-fail', text: heureDone !== '—' ? `Échec ${heureDone}` : 'Échec' }),
      ]);
    }
    if (suivant) {
      const sousTexte = heurePrevue !== '—' ? `arrivée ~${heurePrevue}` : 'Prochain arrêt';
      return el('div', { className: 'row sd-row--current' }, [
        el('span', { className: 'n n--current', style: { background: couleur }, text: num }),
        el('span', { className: 'sd-stop-body' }, [
          el('span', { className: 'ell sd-stop-name sd-stop-name--current', text: arret.nom || `Arrêt ${num}` }),
          el('span', { className: 'sub ell sd-stop-sub', text: sousTexte }),
        ]),
        el('span', { className: 'sd-stop-status-fail', text: 'En route' }),
      ]);
    }
    return el('div', { className: 'row' }, [
      el('span', { className: 'n n--upcoming', text: num }),
      el('span', { className: 'ell sd-stop-body sd-stop-name', text: arret.nom || `Arrêt ${num}` }),
      el('span', { className: 'num sub sd-stop-time', text: heurePrevue !== '—' ? `~${heurePrevue}` : '—' }),
    ]);
  });

  // V1.6 : « ⇄ Déplacer » sur chaque arrêt à venir, en échec ou non visité (jamais sur place ni livré),
  // et bouton « Lettre de voiture » par arrêt (M7).
  const tourneeIdReel = String(tour.id).startsWith('affectation-') ? null : tour.id;
  const affIdReel = tour.affectation_id ?? null;
  const sourceDeplacement = {
    affectation_id: affIdReel ?? undefined,
    tournee_id: tourneeIdReel ?? undefined,
    nom: tour.tournee_type?.nom ?? '',
    chauffeur_nom: tour.chauffeur?.nom ?? '',
    statut: tour.statut,
    ponctuelle: Boolean(tour.tournee_type?.ponctuelle),
  };
  arrets.forEach((arret, index) => {
    const ligne = lignesArrets[index];
    if (!ligne || !arret.lieu_id) return;
    if (tour.statut !== 'terminee') {
      const deplacable = ['a_venir', 'echec', 'saute'].includes(arret.statut)
        && !arret.arrivee_reelle && arret.livraison?.statut !== 'en_cours';
      if (deplacable && (sourceDeplacement.affectation_id || sourceDeplacement.tournee_id)) {
        ajouterBoutonDeplacer(ligne, {
          lieu: { id: arret.lieu_id, nom: arret.nom },
          source: sourceDeplacement,
          date: tour.date ?? null,
          libelle: arret.statut === 'a_venir' ? 'Déplacer' : 'Replanifier',
          onFini: () => { void chargerEnDirect({ initial: false }); },
        });
      }
    }
    if (tourneeIdReel || affIdReel) {
      ligne.append(el('button', {
        type: 'button',
        className: 'dp-bouton lv-bouton-arret',
        attrs: {
          'aria-label': `Lettre de voiture pour ${arret.nom || 'ce point'}`,
          title: 'Lettre de voiture de ce point',
        },
        text: '📄',
        on: {
          click: (event) => {
            event.stopPropagation();
            event.preventDefault();
            ouvrirLettreVoiture({
              type: 'point',
              tourneeId: tourneeIdReel,
              affectationId: affIdReel,
              lieuId: arret.lieu_id,
            });
          },
        },
      }));
    }
  });

  const departTxt = heureCourte(tour.depart_reel || tour.depart_prevu);
  const capTexte = departTxt !== '—' ? `TOUS LES ARRÊTS · DÉPART ${departTxt}` : 'TOUS LES ARRÊTS';

  const detHead = el('div', { className: 'sd-det-head' }, [
    kpis,
    actions,
    el('p', { className: 'cap', text: capTexte }),
  ]);
  const stopsCard = el('div', { className: 'gc' }, lignesArrets);
  const spacer = el('div', { className: 'sd-det-spacer', attrs: { 'aria-hidden': 'true' } });
  const body = el('div', { className: 'win-body sd-det-stops-wrap' }, [stopsCard, spacer]);

  root.append(tb, detHead, body);

  if (suivantIndex > 0 && lignesArrets[suivantIndex - 1]) {
    const cibleLigne = lignesArrets[suivantIndex - 1];
    const calerListe = () => {
      const offset = Math.ceil(cibleLigne.getBoundingClientRect().top - stopsCard.getBoundingClientRect().top);
      if (offset <= 0) return;
      const baseMax = stopsCard.offsetHeight - body.clientHeight;
      spacer.style.height = offset > baseMax ? `${offset - baseMax + 4}px` : '0px';
      body.scrollTop = offset;
    };
    calerListe();
    globalThis.requestAnimationFrame?.(calerListe);
  }

  // Carte unique plein écran centrée au-dessus de la fenêtre (top 262 px).
  const carte = getMapInstance();
  const calque = getBureauLiveLayer();
  if (globalThis.L && carte && calque) {
    calque.clearLayers();
    const reglages = getEntreprise()?.reglages ?? null;
    const depotPt = Number.isFinite(reglages?.depotLat) && Number.isFinite(reglages?.depotLng)
      ? [Number(reglages.depotLat), Number(reglages.depotLng)]
      : [45.7390, 4.8700];
    const pos = tour.position && Number.isFinite(tour.position.lat) && Number.isFinite(tour.position.lng)
      ? [tour.position.lat, tour.position.lng]
      : null;

    const arretsGeo = arrets
      .map((a, index) => ({ ...a, num: index + 1 }))
      .filter((a) => Number.isFinite(a.lat) && Number.isFinite(a.lng));
    const faits = arretsGeo.filter((a) => a.statut !== 'a_venir');
    const aVenir = arretsGeo.filter((a) => a.statut === 'a_venir');
    const suivantArret = suivantIndex >= 0 ? arretsGeo.find((a) => a.num === suivantIndex + 1) ?? null : null;

    const noeudsFaits = [{ id: 'depot', pt: depotPt }, ...faits.map((a) => ({ id: a.id, pt: [a.lat, a.lng] }))];
    const segmentsFaits = [];
    for (let i = 0; i < noeudsFaits.length - 1; i += 1) {
      segmentsFaits.push(geometrieLeg(tour.plan, noeudsFaits[i].id, noeudsFaits[i + 1].id, noeudsFaits[i].pt, noeudsFaits[i + 1].pt));
    }
    const dernierFait = noeudsFaits[noeudsFaits.length - 1];
    let traceEnCours = [];

    if (pos && suivantArret) {
      const legCourant = geometrieLeg(tour.plan, dernierFait.id, suivantArret.id, dernierFait.pt, [suivantArret.lat, suivantArret.lng]);
      const { avant, apres } = couperAuPoint(legCourant, pos);
      segmentsFaits.push(avant);
      traceEnCours = apres;
    } else if (pos) {
      segmentsFaits.push([dernierFait.pt, pos]);
    } else if (suivantArret) {
      traceEnCours = geometrieLeg(tour.plan, dernierFait.id, suivantArret.id, dernierFait.pt, [suivantArret.lat, suivantArret.lng]);
    }

    // 1. Tracé fait : gris #B9B9BE plein.
    const traceFaite = joindreSegments(segmentsFaits);
    if (traceFaite.length >= 2) {
      globalThis.L.polyline(traceFaite, {
        color: '#B9B9BE', weight: 5, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false,
      }).addTo(calque);
    }

    // 2. Tronçon en cours : couleur tournée plein.
    if (traceEnCours.length >= 2) {
      globalThis.L.polyline(traceEnCours, {
        color: couleur, weight: 6, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false,
      }).addTo(calque);
    }

    // 3. Tracé restant : pointillés couleur tournée vers le dépôt.
    const noeudsReste = [
      ...(suivantArret
        ? [{ id: suivantArret.id, pt: [suivantArret.lat, suivantArret.lng] }]
        : [{ id: dernierFait.id, pt: pos ?? dernierFait.pt }]),
      ...aVenir.filter((a) => a !== suivantArret).map((a) => ({ id: a.id, pt: [a.lat, a.lng] })),
      { id: 'depot', pt: depotPt },
    ];
    const segmentsReste = [];
    for (let i = 0; i < noeudsReste.length - 1; i += 1) {
      segmentsReste.push(geometrieLeg(tour.plan, noeudsReste[i].id, noeudsReste[i + 1].id, noeudsReste[i].pt, noeudsReste[i + 1].pt));
    }
    const traceReste = joindreSegments(segmentsReste);
    if (traceReste.length >= 2) {
      globalThis.L.polyline(traceReste, {
        color: couleur, weight: 4, opacity: 0.75, dashArray: '2 8', lineCap: 'round', lineJoin: 'round', interactive: false,
      }).addTo(calque);
    }

    // 4. Marqueurs d'arrêts et camion (fabrique unifiée V1.7.2 + popup Liquid Glass).
    const dateCarte = dateAujourdhuiIso();
    void chargerInfosJour(dateCarte);
    const totalArretsDetail = arrets.length;
    const infosTourDetail = (num) => [{
      id: tour.tournee_type?.id ?? null,
      nom: tour.tournee_type?.nom ?? 'Tournée',
      couleur,
      numero: num,
      total: totalArretsDetail,
      chauffeur: tour.chauffeur?.nom ?? null,
      affectationId: tour.affectation_id ?? null,
    }];
    for (const a of faits) {
      const etat = a.statut === 'echec' ? 'echec' : 'fait';
      const mk = creerMarqueurArret([a.lat, a.lng], {
        couleur,
        numero: a.num,
        etat,
        keyboard: false,
      });
      attacherPopupArret(mk, {
        point: { id: a.lieu_id ?? a.id, nom: a.nom, adresse: a.adresse },
        tournees: infosTourDetail(a.num),
        dateIso: dateCarte,
        map: carte,
      });
      mk.addTo(calque);
    }
    if (suivantArret) {
      const mk = creerMarqueurArret([suivantArret.lat, suivantArret.lng], {
        couleur,
        numero: suivantArret.num,
        etat: 'prochain',
        zIndexOffset: 280,
        keyboard: false,
      });
      attacherPopupArret(mk, {
        point: { id: suivantArret.lieu_id ?? suivantArret.id, nom: suivantArret.nom, adresse: suivantArret.adresse },
        tournees: infosTourDetail(suivantArret.num),
        dateIso: dateCarte,
        map: carte,
      });
      mk.addTo(calque);
    }
    for (const a of aVenir) {
      if (a === suivantArret) continue;
      const mk = creerMarqueurArret([a.lat, a.lng], {
        couleur,
        numero: a.num,
        etat: 'normal',
        keyboard: false,
      });
      attacherPopupArret(mk, {
        point: { id: a.lieu_id ?? a.id, nom: a.nom, adresse: a.adresse },
        tournees: infosTourDetail(a.num),
        dateIso: dateCarte,
        map: carte,
      });
      mk.addTo(calque);
    }
    if (pos) {
      globalThis.L.marker(pos, {
        icon: iconeCamion(tour, couleur),
        zIndexOffset: 400,
        keyboard: false,
      }).addTo(calque);
    }

    const centres = [
      depotPt,
      ...(pos ? [pos] : []),
      ...arretsGeo.map((a) => [a.lat, a.lng]),
      ...traceFaite,
      ...traceEnCours,
      ...traceReste,
    ];
    centrerCarte = (animate = false) => {
      cadrerFenetreBureau(carte, centres, {
        fenetreEl: document.getElementById('endirect-screen'),
        hautEl: document.querySelector('#bureau-root .sd-float-back'),
        animate,
        forcer: animate, // le bouton « Recentrer » (animé) reste manuel ; l'ouverture ne bouge pas la carte
      });
    };
    centrerCarte(false);
    globalThis.requestAnimationFrame?.(() => {
      if (root.isConnected && root.dataset.ecran === 'suividetail') centrerCarte(false);
    });
    // Tracé routier pas encore connu : on le demande, puis on redessine le détail une fois reçu.
    demanderTraceTournee(tour, depotPt, () => {
      const st = getState();
      if (root.isConnected && st.screen === SCREENS.EN_DIRECT && st.enDirectDetailId === tour.id) {
        renderDetailTournee(root, obtenirTour(tour.id) ?? tour);
      }
    });
  }
}

// Échap dans le détail d'une tournée = retour à la liste du suivi en direct.
let echapDetailBranche = false;
function brancherEchapDetail() {
  if (echapDetailBranche) return;
  echapDetailBranche = true;
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const st = getState();
    if (st.screen !== SCREENS.EN_DIRECT || !st.enDirectDetailId) return;
    if (document.querySelector('#dialog-root [role="dialog"], #dialog-root dialog[open]')) return;
    event.preventDefault();
    setState({ enDirectDetailId: null });
  });
}

// Tournée demandée avant le chargement initial de la liste En direct.
let detailEnAttente = null;

/** « Suivi en direct » (V1.3 — SuiviDirect.html). */
export function renderEnDirect(root, state) {
  brancherEchapDetail();
  const idDemande = state?.enDirectDetailId ? String(state.enDirectDetailId) : null;
  const detail = idDemande ? obtenirTour(idDemande) : null;
  if (detail) {
    detailEnAttente = null;
    renderDetailTournee(root, detail);
    return;
  }
  detailEnAttente = idDemande;
  fermerFicheBureau();
  clear(root);
  root.dataset.ecran = 'endirect';

  const tb = el('div', { className: 'tb' }, [
    el('span', { className: 'sd-title' }, [
      el('span', { className: 'tb-title', text: 'Suivi en direct' }),
      // Pastille rouge qui clignote : données en direct.
      el('span', { className: 'sd-live', attrs: { role: 'img', 'aria-label': 'En direct' } }),
    ]),
    el('span', { className: 'tag sd-date' }, [
      el('i', { className: 'sd-date__dot', attrs: { 'aria-hidden': 'true' } }),
      document.createTextNode(dateCourteAujourdhui()),
    ]),
  ]);

  const fenetre = el('div', { className: 'win-body' }, [
    el('div', { className: 'sd-list' }, [
      el('div', { className: 'gc sd-skel' }),
      el('div', { className: 'gc sd-skel' }),
      el('div', { className: 'gc sd-skel' }),
    ]),
  ]);

  root.append(tb, fenetre);
  // Rafraîchissement toutes les 20 s, arrêté à la sortie de l'écran (app.js).
  demarrerEnDirect({
    fenetre,
    onClickTour: (tourClique) => setState({ enDirectDetailId: String(tourClique.id) }),
    onCharge: () => {
      if (!detailEnAttente || getState().screen !== SCREENS.EN_DIRECT) return;
      const cibleId = detailEnAttente;
      detailEnAttente = null;
      if (obtenirTour(cibleId)) {
        setState({ enDirectDetailId: cibleId });
      } else {
        setState({ enDirectDetailId: null });
      }
    },
  });
}

export { renderPoints } from './points.js';
