import { clear, el, icon } from '../ui/dom.js';
import { initSheet, sheetHandle } from '../ui/sheet.js';
import { formatDistance, formatDuration, formatHeure24 } from '../ui/format.js';
import { distanceM, recomputeTotals } from '../live-tour.js';
import { leaveSummary, openNavigationTo, retrySummaryArchive } from '../live-actions.js';
import { openHistory } from '../history-actions.js';
import { apiRequest } from '../api.js';
import { iconeLv } from '../livraison/ui.js';
import { loadSettings } from '../storage.js';
import { SCREENS, getState, setState } from '../state.js';
import { setHomeRoute } from '../map.js';
import { createStats } from '../ui/stats.js';
import { dayLabel, houseTile, primaryButton, secondaryButton, sectionTitle, sheetHeader } from '../ui/clarte.js';
import { nomArret } from '../v11.js';
import { accord, estOuvert, estSensCollecte, estUniteFaite, libelleActivite, motUnite, titreUnite, uniteActivite } from '../activite-config.js';
import { codeCourt } from '../livraison/sscc.js';
import { etatStatut } from '../livraison/unites.js';

function stat(value, label, variant = '') {
  return el('div', { className: `stat${variant ? ` stat--${variant}` : ''}` }, [
    el('span', { className: 'stat-value', text: value }),
    el('span', { className: 'stat-label', text: label }),
  ]);
}

function clock(iso) {
  if (!iso) return '—';
  return formatHeure24(iso) || '—';
}

function signedDuration(seconds) {
  const value = Math.round(Number(seconds) || 0);
  return `${value >= 0 ? '+' : '−'} ${formatDuration(Math.abs(value))}`;
}

/** Recette M4e : attente en minutes → « 1 h 13 » ou « 45 min ». */
function formatAttente(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest}`;
}

let homeRouteCache = null;

const STOP_LABELS = {
  done: 'Livrée',
  failed: 'Échec',
  pending: 'Non traitée',
  en_route: 'En route',
  arrived: 'Arrivé',
  skipped: 'Non visité',
};

/** Une ligne par arrêt, avec les horodatages et la note courte éventuelle. */
function timeline(stop) {
  let detail;
  if (stop.status === 'skipped') {
    detail = stop.note === '' ? null : stop.note;
  } else {
    detail = [
      `${clock(stop.arrivedAt)} → ${clock(stop.doneAt)}`,
      stop.serviceS > 0 ? `sur place ${formatDuration(stop.serviceS)}` : null,
      stop.note === '' ? null : stop.note,
    ].filter(Boolean).join(' · ');
  }

  const { nom } = nomArret(stop);
  return el('li', { className: `steps__item steps__item--${stop.status}` }, [
    el('span', { className: 'stop-row__index', text: String(stop.order) }),
    el('div', { className: 'route-label', attrs: { title: nom } }, [
      el('span', { text: nom }),
      detail ? el('span', { className: 'steps__meta', text: detail }) : null,
    ]),
    el('span', { className: 'live-stop__state', text: stop.status === 'done' ? libelleActivite('fait_singulier', 'Livrée') : (STOP_LABELS[stop.status] ?? stop.status) }),
  ]);
}

/** Carte « Rentrer à la maison » (maquette D8). Seules les coordonnées partent au serveur. */
function homeCard(tour) {
  const settings = loadSettings(document.body.dataset.env === 'prod' ? 'prod' : 'dev');
  if (!settings.home) {
    setHomeRoute(null);
    return el('button', {
      type: 'button',
      className: 'pl-btn pl-btn--secondary pl-home-add',
      on: { click: () => setState({ screen: SCREENS.ADD, addMode: 'home', addTab: 'single', error: null, returnScreen: SCREENS.SUMMARY }) },
    }, [icon('house', 19, { stroke: 2.2 }), document.createTextNode('Ajouter mon domicile')]);
  }

  // V1.1.1 C1 : « Retour au dépôt » enregistré dans la tournée. Sans retour, le trajet
  // domicile part du dernier arrêt ; à plus de 1 km de ce point, la position actuelle gagne.
  const returnToDepot = tour.plan?.returnToDepot !== false;
  const lastStop = tour.stops?.[(tour.stops?.length ?? 0) - 1] ?? null;
  const lastPos = lastStop && Number.isFinite(Number(lastStop.lat)) ? { lat: lastStop.lat, lon: lastStop.lon ?? lastStop.lng } : null;
  const base = returnToDepot ? tour.depot : (lastPos ?? tour.depot);
  const gap = base ? distanceM(base, tour.endPos) : null;
  const fromCurrent = gap !== null && gap > 1000;
  const origin = fromCurrent ? tour.endPos : base;
  const mention = fromCurrent
    ? 'Départ de votre position · trajet non compté'
    : returnToDepot
      ? 'Départ du dépôt · trajet non compté'
      : 'Départ du dernier arrêt (pas de retour au dépôt) · trajet non compté';
  const rounded = (value) => Math.round(Number(value) * 10000) / 10000;
  const from = origin ? { lat: rounded(origin.lat), lng: rounded(origin.lon ?? origin.lng) } : null;
  const key = from ? JSON.stringify([from, settings.home.lat, settings.home.lng]) : null;

  const route = el('div', { className: 'pl-home__route' }, [
    el('span', { className: 'pl-home__meta', text: 'Calcul de l’itinéraire…' }),
  ]);
  const card = el('section', { className: 'pl-home', attrs: { 'aria-label': 'Rentrer à la maison' } }, [
    el('div', { className: 'pl-home__head' }, [
      el('span', { className: 'pl-home__icon' }, [icon('houseFill', 18, { fill: true })]),
      el('div', { className: 'pl-home__copy' }, [
        el('div', { className: 'pl-home__title', text: 'Domicile' }),
        el('div', { className: 'pl-home__address', attrs: { title: settings.home.label }, text: settings.home.label }),
      ]),
    ]),
    route,
    el('div', { className: 'pl-home__actions' }, [
      primaryButton('Y aller', { iconName: 'navigate', onClick: () => openNavigationTo(settings.home.lat, settings.home.lng) }),
      secondaryButton('Plus tard', { gray: true, onClick: () => leaveSummary() }),
    ]),
    el('div', { className: 'pl-home__mention', text: mention }),
  ]);
  card.querySelector('.pl-home__actions .pl-btn--primary svg')?.setAttribute('fill', 'currentColor');

  function showRoute(data) {
    if (!route.isConnected) return;
    clear(route);
    const delay = Math.round((Number(data.traffic?.delayS) || 0) / 60);
    route.append(
      el('span', { className: 'pl-home__duration', text: formatDuration(data.durationS) }),
      el('span', { className: 'pl-home__meta', text: `${formatDistance(data.distanceM)} · arrivée ~${clock(data.etaAt)}` }),
      el('span', { className: 'pl-home__traffic', text: data.traffic?.used ? `+${delay} min de trafic` : 'sans trafic en direct' }),
    );
    if (Array.isArray(data.geometry)) setHomeRoute({ coordinates: data.geometry, approximate: data.approximate === true });
  }

  if (homeRouteCache?.key === key) {
    window.requestAnimationFrame(() => showRoute(homeRouteCache.route));
  } else if (from) {
    void apiRequest('route', {
      from,
      to: { lat: rounded(settings.home.lat), lng: rounded(settings.home.lng) },
    }).then((data) => {
      homeRouteCache = { key, route: data };
      showRoute(data);
    }).catch(() => {
      if (!route.isConnected) return;
      clear(route);
      route.append(el('span', { className: 'pl-home__meta', text: 'Itinéraire indisponible pour le moment.' }));
    });
  }

  return card;
}

/** V1.7.0.2 — Bilan d'une tournée avec consignes : écarts, et ce qui revient au dépôt. */
async function afficherDecharge(zone, tour) {
  const { lireLivraisonLocale } = await import('../livraison/feuille-livraison.js');
  const stops = tour.stops ?? [];
  const contenants = new Map(); // libellé -> quantité reprise
  const produits = [];
  let ecarts = 0;
  for (const stop of stops) {
    const liv = await lireLivraisonLocale(stop.id);
    const lignes = liv ? (liv.lignes ?? []).filter((l) => l.type === 'bl') : [];
    const echec = stop.status === 'failed';
    if (echec) {
      // Rien n'a été livré : tout le bon revient, même sans livraison ouverte.
      const prevues = lignes.length
        ? lignes.map((l) => ({ libelle: l.libelle, qte: Number(l.qte_initiale ?? l.qte_finale) || 0, motif: l.motif }))
        : (stop.preparation?.lignes ?? []).map((l) => ({ libelle: l.libelle, qte: Number(l.quantite) || 0 }));
      for (const p of prevues.filter((x) => x.qte > 0)) produits.push({ ...p, motif: p.motif || 'Échec de livraison', stop });
      continue;
    }
    for (const l of lignes) {
      const prevue = l.qte_initiale === null || l.qte_initiale === undefined ? null : Number(l.qte_initiale);
      if (prevue === null || Number(l.qte_finale) === prevue) continue;
      ecarts += 1;
      if (prevue > Number(l.qte_finale)) produits.push({ libelle: l.libelle, qte: prevue - Number(l.qte_finale), motif: l.motif, stop });
    }
    for (const etape of liv?.definition?.etapes ?? []) {
      for (const action of (etape.actions ?? []).filter((a) => a.bloc === 'compteur_liste')) {
        const saisies = liv.reponses?.[etape.code]?.[action.code]?.lignes ?? {};
        for (const article of action.articles ?? []) {
          const repris = Number(saisies[article.code]?.repris) || 0;
          if (repris > 0) contenants.set(article.libelle, (contenants.get(article.libelle) ?? 0) + repris);
        }
      }
    }
  }
  const chiffre = (libelle, valeur, classe = '') => el('div', {}, [el('small', { text: libelle }), el('b', { className: classe, text: valeur })]);
  const faits = stops.filter((s) => s.status === 'done').length;
  const blocs = [el('div', { className: 'co-chiffres co-carte-bilan' }, [
    chiffre('Arrêts faits', `${faits} sur ${stops.length}`, 'is-vert'),
    chiffre('Écarts', String(ecarts), ecarts ? 'ch-orange' : ''),
    chiffre('Temps total', formatDuration(tour.totals?.realS)),
  ])];
  if (contenants.size || produits.length) {
    const ligne = (nom, detail, quantite) => el('div', { className: 'co-ramener__ligne' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'co-ramener__nom', text: nom }),
        detail ? el('span', { className: 'lv-sub', text: detail }) : null,
      ]),
      el('b', { text: String(quantite) }),
    ]);
    blocs.push(el('div', { className: 'co-ramener' }, [
      el('div', { className: 'co-ramener__tete' }, [
        el('span', { className: 'co-ramener__ico' }, [iconeLv('colis', { taille: 20, couleur: '#fff' })]),
        el('div', {}, [
          el('div', { className: 'co-ramener__titre', text: 'À décharger au dépôt' }),
          el('div', { className: 'co-ramener__sous', text: 'Contenants repris et produits non livrés' }),
        ]),
      ]),
      ...[...contenants].map(([nom, n]) => ligne(nom, '', n)),
      ...produits.map((p) => ligne(p.libelle, [nomArret(p.stop).nom, p.motif].filter(Boolean).join(' · '), p.qte)),
    ]));
  }
  zone.replaceChildren(...blocs);
}

/** Unités pesées : unités, réserves, attente, puis un seul encadré de ce qui revient au dépôt. */
async function afficherBilanPesees(zone, tour, unites) {
  const { lireLivraisonLocale } = await import('../livraison/feuille-livraison.js');
  const { attenteDe } = await import('../livraison/blocs/attente.js');
  const { reservesDe } = await import('../livraison/blocs/reserves.js');
  const stops = tour.stops ?? [];
  const contenants = new Map(); // libellé -> quantité rendue
  let reserves = 0;
  let attente = 0;
  for (const stop of stops) {
    const liv = await lireLivraisonLocale(stop.id);
    if (!liv) continue;
    reserves += reservesDe(liv.definition, liv).length;
    attente += attenteDe(liv.definition, liv)?.minutes ?? 0;
    if (stop.status === 'failed') continue;
    for (const etape of liv.definition?.etapes ?? []) {
      for (const action of (etape.actions ?? []).filter((a) => a.bloc === 'compteur_liste')) {
        const saisies = liv.reponses?.[etape.code]?.[action.code]?.lignes ?? {};
        for (const article of action.articles ?? []) {
          const repris = article.sans_retour ? 0 : Number(saisies[article.code]?.repris) || 0;
          if (repris > 0) contenants.set(article.libelle, (contenants.get(article.libelle) ?? 0) + repris);
        }
      }
    }
  }

  const stopDe = (u) => stops.find((s) => s.placeId && s.placeId === u.lieu_id) ?? stops.find((s) => s.id === u.arret_id) ?? null;
  // Refusées, à ramener, ou restées à bord après un arrêt en échec.
  const retours = unites.filter((u) => ['retour', 'refuse', 'avarie'].includes(u.statut)
    || (!estUniteFaite(u) && u.statut !== 'manquant' && stopDe(u)?.status === 'failed'));
  const remis = unites.filter((u) => estUniteFaite(u)).length;
  const chiffre = (libelle, valeur, classe = '') => el('div', {}, [
    el('small', { text: libelle }),
    el('b', { className: classe, text: valeur }),
  ]);
  const blocs = [el('div', { className: 'co-chiffres co-carte-bilan' }, [
    chiffre(titreUnite(), `${remis} sur ${unites.length}`, remis === unites.length ? 'is-vert' : ''),
    chiffre('Réserves', String(reserves), reserves ? 'is-ambre' : ''),
    chiffre('Attente à quai', formatAttente(attente)),
  ])];

  if (contenants.size || retours.length) {
    const groupes = new Map();
    for (const u of retours) {
      const stop = stopDe(u);
      const cle = `${u.lieu_id ?? u.arret_id ?? u.id}|${u.statut}`;
      if (!groupes.has(cle)) groupes.set(cle, { stop, liste: [] });
      groupes.get(cle).liste.push(u);
    }
    const codes = unites.map((u) => u.code);
    const n = retours.length;
    const ligne = (nom, detail, quantite) => el('div', { className: 'co-ramener__ligne' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'co-ramener__nom', text: nom }),
        detail ? el('span', { className: 'lv-sub', text: detail }) : null,
      ]),
      el('b', { text: String(quantite) }),
    ]);
    blocs.push(el('div', { className: 'co-ramener' }, [
      el('div', { className: 'co-ramener__tete' }, [
        el('span', { className: 'co-ramener__ico' }, [iconeLv('colis', { taille: 20, couleur: '#fff' })]),
        el('div', {}, [
          el('div', { className: 'co-ramener__titre', text: 'À décharger au dépôt' }),
          el('div', {
            className: 'co-ramener__sous',
            text: [contenants.size ? 'Supports rendus' : null, n ? `${n} ${motUnite(n)} à ramener` : null].filter(Boolean).join(' et '),
          }),
        ]),
      ]),
      ...[...contenants].map(([nom, q]) => ligne(nom, '', q)),
      ...[...groupes.values()].map(({ stop, liste }) => {
        const statut = ['refuse', 'avarie'].includes(liste[0].statut)
          ? etatStatut(liste[0].statut).texte.toLocaleLowerCase('fr-FR') : null;
        const motifs = [...new Set(liste.map((u) => u.motif).filter(Boolean))].join(' · ').toLocaleLowerCase('fr-FR');
        return ligne(
          liste.map((u) => codeCourt(u.code, codes)).join(' · '),
          [stop ? nomArret(stop).nom : 'Destinataire inconnu', [statut, motifs || (stop?.status === 'failed' ? 'échec de livraison' : '')].filter(Boolean).join(', ')].filter(Boolean).join(' · '),
          liste.length,
        );
      }),
    ]));
  }
  zone.replaceChildren(...blocs);
}

/** Bilan E10 spécifique collecte : Enlevées, Au dépôt, Temps total, écarts et arrêts. */
async function afficherBilanCollecte(zone, tour, unites) {
  const { lireChargement } = await import('../livraison/stockage.js');
  const chRetour = await lireChargement(tour.id, 'retour').catch(() => null);
  const enlevees = unites.filter((u) => u.statut === 'collecte');
  const dechargees = enlevees.filter((u) => u.depot_etat === 'decharge').length;
  const ecarts = enlevees.filter((u) => u.depot_etat === 'introuvable' || u.depot_etat === 'remis_tiers');
  const stops = tour.stops ?? [];

  const chiffre = (libelle, valeur, classe = '') => el('div', {}, [
    el('small', { text: libelle }),
    el('b', { className: classe, text: valeur }),
  ]);
  const blocs = [el('div', { className: 'co-chiffres co-carte-bilan' }, [
    chiffre('Enlevées', `${enlevees.length} unité${enlevees.length > 1 ? 's' : ''}`),
    chiffre('Au dépôt', enlevees.length ? `${dechargees} sur ${enlevees.length}` : '—', ecarts.length ? 'is-ambre' : 'is-vert'),
    chiffre('Temps total', formatDuration(tour.totals?.realS)),
  ])];

  // Encadré rouge uniquement s'il y a au moins un écart ; « bureau prévenu » seulement après envoi.
  if (ecarts.length > 0) {
    const introuvables = ecarts.filter((u) => u.depot_etat === 'introuvable');
    const premier = introuvables[0] ?? ecarts[0];
    const stopPrem = stops.find((s) => s.placeId === premier.lieu_id || s.id === premier.arret_id);
    const titre = introuvables.length
      ? `${introuvables.length} unité${introuvables.length > 1 ? 's' : ''} introuvable${introuvables.length > 1 ? 's' : ''}`
      : `${ecarts.length} unité${ecarts.length > 1 ? 's' : ''} remise${ecarts.length > 1 ? 's' : ''} à un tiers`;
    const detail = [
      premier.code,
      stopPrem ? nomArret(stopPrem).nom : null,
      introuvables.length && chRetour?.envoye ? 'bureau prévenu' : null,
    ].filter(Boolean).join(' · ');
    blocs.push(el('div', { className: 'lv-card en-bandeau en-bandeau--danger' }, [
      el('div', {}, [
        el('div', { className: 'en-bandeau__titre', text: titre }),
        el('div', { className: 'lv-sub', text: detail }),
      ]),
    ]));
  }

  // Arrêts : Échec, Partiel, puis « N autres arrêts ».
  const echecsStops = [];
  const partielsStops = [];
  let autresCount = 0;
  for (const s of stops) {
    const duStop = unites.filter((u) => (s.placeId && u.lieu_id === s.placeId) || u.arret_id === s.id);
    const pasPretes = duStop.filter((u) => u.statut === 'manquant').length;
    if (s.status === 'failed') {
      const motif = [s.failReason || s.failureReason, s.note || s.failNote].filter(Boolean).join(' · ');
      echecsStops.push({ stop: s, sous: motif || 'Échec de collecte' });
    } else if (pasPretes > 0) {
      partielsStops.push({ stop: s, sous: `${pasPretes} unité${pasPretes > 1 ? 's' : ''} pas prête${pasPretes > 1 ? 's' : ''}` });
    } else if (s.status === 'done') {
      autresCount += 1;
    }
  }
  const lignesArrets = [
    ...echecsStops.map(({ stop, sous }) => el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-grow' }, [
        el('span', { className: 'pa-fort', text: nomArret(stop).nom }),
        el('span', { className: 'lv-sub co-bloc', text: sous }),
      ]),
      el('span', { className: 'lv-tag t-r', text: 'Échec' }),
    ])),
    ...partielsStops.map(({ stop, sous }) => el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-grow' }, [
        el('span', { className: 'pa-fort', text: nomArret(stop).nom }),
        el('span', { className: 'lv-sub co-bloc', text: sous }),
      ]),
      el('span', { className: 'lv-tag t-o', text: 'Partiel' }),
    ])),
    autresCount > 0 ? el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-grow pa-fort', text: `${autresCount} autre${autresCount > 1 ? 's' : ''} arrêt${autresCount > 1 ? 's' : ''}` }),
      el('span', { className: 'lv-tag t-g', text: 'Enlevés' }),
    ]) : null,
  ].filter(Boolean);

  if (lignesArrets.length) {
    const faits = stops.filter((s) => s.status === 'done').length;
    blocs.push(
      el('div', { className: 'lv-cap' }, [el('span', { text: 'ARRÊTS' }), el('span', { text: `${faits} enlevés sur ${stops.length}` })]),
      el('div', { className: 'lv-card co-carte' }, lignesArrets),
    );
  }
  zone.replaceChildren(...blocs);
}

/** Écran « Tournée terminée » (maquette D8) : durées issues des horodatages du modèle. */
async function afficherRetours(zone, tour) {
  const { chargerUnites } = await import('../livraison/unites.js');
  const unites = (await chargerUnites(tour)).filter((u) => !u.autre_camion);
  const stops = tour.stops ?? [];
  if (estSensCollecte()) {
    await afficherBilanCollecte(zone, tour, unites);
    return;
  }
  if (unites.some((u) => u.zone)) {
    const { afficherBilanBacs } = await import('./bilan-bacs.js');
    await afficherBilanBacs(zone, tour, unites);
    return;
  }
  if (uniteActivite().poids) {
    await afficherBilanPesees(zone, tour, unites);
    return;
  }
  const remis = unites.filter((u) => estUniteFaite(u)).length;
  const faits = stops.filter((s) => s.status === 'done').length;
  const chiffre = (libelle, valeur, classe = '') => el('div', {}, [
    el('small', { text: libelle }),
    el('b', { className: classe, text: valeur }),
  ]);
  const blocs = [el('div', { className: 'co-chiffres co-carte-bilan' }, [
    chiffre(`${titreUnite()} ${accord('remis', 'livrées')}`, `${remis} sur ${unites.length}`, 'is-vert'),
    chiffre('Arrêts faits', `${faits} sur ${stops.length}`),
    chiffre('Temps total', formatDuration(tour.totals?.realS)),
  ])];

  const retours = unites.filter((u) => ['retour', 'refuse', 'avarie'].includes(u.statut));
  if (retours.length > 0) {
    // Une ligne par destinataire et par statut.
    const groupes = new Map();
    for (const u of retours) {
      const stop = stops.find((s) => s.placeId && s.placeId === u.lieu_id) ?? stops.find((s) => s.id === u.arret_id) ?? null;
      const cle = `${u.lieu_id ?? u.arret_id ?? u.id}|${u.statut}`;
      if (!groupes.has(cle)) groupes.set(cle, { stop, statut: u.statut, colis: [] });
      groupes.get(cle).colis.push(u);
    }
    const n = retours.length;
    blocs.push(el('div', { className: 'co-ramener' }, [
      el('div', { className: 'co-ramener__tete' }, [
        el('span', { className: 'co-ramener__ico' }, [iconeLv('colis', { taille: 20, couleur: '#fff' })]),
        el('div', {}, [
          el('div', { className: 'co-ramener__titre', text: `${n} ${motUnite(n)} à ramener` }),
          el('div', { className: 'co-ramener__sous', text: 'Déposez-les au dépôt en rentrant' }),
        ]),
      ]),
      ...[...groupes.values()].map(({ stop, statut, colis }) => {
        const motifs = [...new Set(colis.map((u) => u.motif || (statut === 'retour' && stop?.status === 'failed' ? stop.note : null)).filter(Boolean))];
        const etiquette = statut === 'retour'
          ? (colis.length > 1 ? `${colis.length} à ramener` : 'À ramener')
          : etatStatut(statut).texte;
        return el('div', { className: 'co-ramener__ligne' }, [
          el('div', { className: 'lv-grow' }, [
            el('div', { className: 'co-ramener__nom', text: stop ? nomArret(stop).nom : 'Destinataire inconnu' }),
            el('span', { className: 'co-ramener__codes', text: colis.map((u) => u.code).join(' · ') }),
            motifs.length ? el('span', { className: 'lv-sub', text: ` · ${motifs.join(' · ')}` }) : null,
          ]),
          el('span', { className: `lv-tag ${statut === 'retour' ? 't-o' : 't-r'}`, text: etiquette }),
        ]);
      }),
    ]));
  }
  zone.replaceChildren(...blocs);
}

export function renderSummary(root, state) {
  clear(root);

  if (!state.summaryTour) {
    root.append(el('section', { className: 'sheet summary-sheet pl-sheet' }, [
      el('div', { className: 'sheet-scroll pl-scroll' }, [
        el('p', { className: 'home-sheet__intro', text: 'Aucun récapitulatif à afficher.' }),
      ]),
      el('div', { className: 'sheet-footer pl-footer pl-footer--split' }, [
        secondaryButton('Exporter', {
          iconName: 'downloadTray',
          onClick: () => void exportSummary(),
        }),
        primaryButton('Fermer', { onClick: leaveSummary }),
      ]),
    ]));
    return;
  }

  const tour = recomputeTotals(state.summaryTour);
  const totals = tour.totals;
  // Recette M4e : total des attentes avant créneau (prévision du départ).
  const attenteMin = (tour.prediction?.arrivals ?? [])
    .reduce((somme, detail) => somme + Math.max(0, Math.round(Number(detail.wait_min) || 0)), 0);
  const predictedEnd = tour.prediction?.endAtPredicted;
  // V1.1 L7 : la référence figée au départ est décalée du total des pauses.
  const predictedWithPauses = predictedEnd && tour.totals?.pauseS
    ? Date.parse(predictedEnd) + (Number(tour.totals.pauseS) || 0) * 1000
    : (predictedEnd ? Date.parse(predictedEnd) : null);
  const deltaMin = (predictedWithPauses && tour.endedAt)
    ? Math.round((Date.parse(tour.endedAt) - predictedWithPauses) / 60000)
    : null;
  const day = dayLabel(new Date(tour.endedAt ?? tour.startedAt ?? tour.createdAt));

  const header = sheetHeader({
    title: 'Tournée terminée',
    // V1.1 L8 : « Tournée 1 · lun. 30 nov. · 05:02 → 09:48 » (nom de la tournée type si connu).
    subtitle: `${tour.tourTypeName ?? 'Tournée du jour'} · ${day} · ${clock(tour.startedAt)} → ${clock(tour.endedAt)}`,
    // V1.3.2 : « 05:02 → 10:51 » dans la barre de titre de la fenêtre.
    info: el('span', { className: 'pl-head__info pl-head__info--muted', text: `${clock(tour.startedAt)} → ${clock(tour.endedAt)}` }),
    onClose: leaveSummary,
  });

  // V1.7.0.1 : avec les colis, le bilan des colis passe en tête.
  const avecColis = estOuvert('unites');
  const avecConsignes = estOuvert('consignes');
  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [
    createStats([
      avecColis || avecConsignes ? null : { label: 'Temps total', value: formatDuration(totals.realS) },
      { label: 'Conduite', value: formatDuration(totals.drivingS) },
      { label: 'Sur place', value: formatDuration(totals.onSiteS) },
    ].filter(Boolean)),
    createStats([
      { label: libelleActivite('fait_pluriel', 'Livrées'), value: String(totals.delivered), tone: 'success' },
      { label: 'Échecs', value: String(totals.failed), tone: 'danger' },
      // V1.1 L7/L8 : le temps de pause s'affiche à la place de « Non visités ».
      { label: 'Pauses', value: `${Math.round((Number(totals.pauseS) || 0) / 60)} min` },
    ]),
    el('div', { className: 'pl-endline-card' }, [
      el('div', { className: 'pl-endline' }, [
        el('span', {}, [
          document.createTextNode('Fin réelle '),
          el('b', { text: clock(tour.endedAt) }),
          el('span', { className: 'pl-endline__muted', text: ` · prévue ${clock(predictedEnd)}` }),
        ]),
        deltaMin === null ? null : el('span', {
          className: `pl-endline__pill${deltaMin > 0 ? ' pl-endline__pill--late' : ' pl-endline__pill--early'}`,
          text: `${deltaMin > 0 ? '+' : deltaMin < 0 ? '−' : '±'}${Math.abs(deltaMin)} min`,
        }),
      ]),
      // Recette M4e : attente totale due aux créneaux, sous l'heure de fin.
      attenteMin > 0
        ? el('p', { className: 'pl-endline__wait', text: `dont ${formatAttente(attenteMin)} d’attente (créneau)` })
        : null,
    ]),
  ]);

  if (!state.summaryArchived) {
    content.append(el('div', { className: 'notice notice--warning pl-notice' }, [
      icon('warning', 16),
      el('span', { text: 'Historique indisponible : le récapitulatif reste sur ce téléphone.' }),
      el('button', { type: 'button', className: 'notice__action', text: 'Réessayer', on: { click: () => void retrySummaryArchive() } }),
    ]));
  }

  // V1.1.1 C1 : une seule carte, « Domicile » (le retour au dépôt n'a pas de carte).
  const maison = [sectionTitle('Rentrer à la maison'), homeCard(tour)];
  // Unités pesées : les supports figurent déjà dans l'encadré des unités, pas de doublon.
  if (avecConsignes && !(avecColis && uniteActivite().poids)) {
    const zone = el('div', { className: 'co-retours' });
    content.prepend(zone);
    void afficherDecharge(zone, tour).catch(() => {});
  }
  if (avecColis) {
    // Bilan des colis et domicile d'abord ; les autres chiffres suivent.
    const retours = el('div', { className: 'co-bilan' });
    content.prepend(retours, ...maison);
    void afficherRetours(retours, tour);
  } else {
    content.append(...maison);
  }
  // Activité à zones : ce qui a été repris en tournée, en bas de l'écran.
  if (avecColis) {
    const reprises = el('div', { className: 'co-bilan' });
    content.append(reprises);
    void import('./bilan-bacs.js').then((m) => m.afficherReprises(reprises, tour)).catch(() => {});
  }

  // V1.1 L8 : pied « Exporter » (flèche vers le haut) + « Fermer ».
  const footer = el('div', { className: 'sheet-footer pl-footer pl-footer--split' }, [
    secondaryButton('Exporter', {
      iconName: 'share',
      onClick: () => void exportSummary(),
    }),
    primaryButton('Fermer', { onClick: leaveSummary }),
  ]);

  const sheet = el('section', {
    className: 'sheet summary-sheet pl-sheet',
    attrs: { 'aria-label': 'Récapitulatif de la tournée' },
  }, [header, content, footer, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}

/** Export du récapitulatif : une ligne par arrêt (colonnes de l'historique). */
async function exportSummary() {
  const state = getState();
  const tour = state.summaryTour;
  if (!tour) return;
  const { historyExportTable, exportRowsWithFormatPicker } = await import('../import-actions.js');
  const { getPlaces } = await import('../storage.js');
  const placesById = new Map((await getPlaces()).map((place) => [String(place.id), place]));
  const table = historyExportTable([tour], placesById);
  const name = tour.tourTypeName ?? 'tournee';
  const saved = await exportRowsWithFormatPicker(table, name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'tournee', { showToast: (await import('../ui/toast.js')).showToast });
  if (saved) {
    const { show } = await import('../ui/island.js');
    show({ icon: 'check', title: 'Tournée exportée', duration: 3000 });
  }
}
