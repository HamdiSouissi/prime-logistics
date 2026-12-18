// Page Statistiques (V1.5) — formats et graphiques SVG. Aucune donnée n'est injectée via innerHTML.
import { el } from '../ui/dom.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
export const COULEUR_BIEN = '#1B6B2F';
export const COULEUR_ALERTE = '#A61B15';
export const JOURS_LONGS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
export const JOURS_COURTS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

/** Élément SVG avec attributs. */
export function svg(nom, attrs = {}, enfants = []) {
  const n = document.createElementNS(SVG_NS, nom);
  for (const [cle, valeur] of Object.entries(attrs)) n.setAttribute(cle, String(valeur));
  for (const e of enfants) n.append(e);
  return n;
}

export function nombre(v, decimales = 0) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return Number(v).toLocaleString('fr-FR', { maximumFractionDigits: decimales, minimumFractionDigits: 0 });
}

export function pct(v, decimales = 0) {
  return v === null || v === undefined ? '—' : `${nombre(v, decimales)} %`;
}

/** Minutes → « 6 h 12 » ou « 31 min ». */
export function duree(min) {
  if (min === null || min === undefined) return '—';
  const m = Math.round(min);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`;
}

export function ecartMin(min) {
  if (min === null || min === undefined) return '—';
  const m = Math.round(min);
  return `${m > 0 ? '+' : m < 0 ? '−' : ''}${Math.abs(m)} min`;
}

export function dateCourte(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

export function jourDate(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' });
}

/** Évolution : flèche + valeur ; `mieux` = 1 (hausse = bien), -1 (baisse = bien). */
export function evolution(kpi) {
  const d = kpi?.delta;
  if (d === null || d === undefined) return { texte: '—', couleur: '#515154' };
  const unites = { '%': ' %', pt: Math.abs(d) >= 2 ? ' pts' : ' pt', min: ' min', km: ' km' };
  if (d === 0) return { texte: '= stable', couleur: '#515154' };
  const texte = `${d > 0 ? '↑' : '↓'} ${nombre(Math.abs(d), 1)}${unites[kpi.unite] ?? ''}`;
  return { texte, couleur: d * kpi.mieux > 0 ? COULEUR_BIEN : COULEUR_ALERTE };
}

/** Mini-courbe d'une série (valeurs nulles ignorées) ; null s'il y a moins de 2 points. */
export function miniCourbe(serie, couleur) {
  const pts = (serie ?? []).map((v, i) => [i, v]).filter(([, v]) => v !== null && v !== undefined);
  if (pts.length < 2) return null;
  const vals = pts.map(([, v]) => v);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const n = Math.max(1, serie.length - 1);
  const points = pts.map(([i, v]) => `${2 + (54 * i) / n},${hi === lo ? 13 : 22 - (18 * (v - lo)) / (hi - lo)}`).join(' ');
  return svg('svg', { width: 58, height: 26, viewBox: '0 0 58 26', 'aria-hidden': 'true' }, [
    svg('polyline', { points, fill: 'none', stroke: couleur, 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
  ]);
}

/** Courbe de ponctualité jour par jour avec objectif et pire jour. */
export function courbePonctualite({ points, objectif, pire }) {
  const valides = points.filter((p) => p.pct !== null);
  if (valides.length === 0) return null;
  const hi = 100;
  const lo = Math.max(0, Math.floor((Math.min(...valides.map((p) => p.pct), objectif) - 4) / 4) * 4);
  const y = (v) => 20 + ((hi - v) / (hi - lo)) * 90;
  const x = (i) => 36 + (594 * i) / Math.max(1, points.length - 1);
  const segments = [];
  let courant = [];
  points.forEach((p, i) => {
    if (p.pct === null) {
      if (courant.length) segments.push(courant);
      courant = [];
    } else courant.push([x(i), y(p.pct)]);
  });
  if (courant.length) segments.push(courant);
  const chemin = (seg) => seg.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join('');
  const milieu = Math.round((hi + lo) / 2);
  const graduations = [hi, milieu, lo];
  const resume = `Ponctualité entre ${nombre(Math.min(...valides.map((p) => p.pct)))} % et ${nombre(Math.max(...valides.map((p) => p.pct)))} %`;
  const noeud = svg('svg', { role: 'img', 'aria-label': resume, viewBox: '0 0 640 170', class: 'st-courbe' }, [
    svg('defs', {}, [svg('linearGradient', { id: 'st-ar', x1: 0, y1: 0, x2: 0, y2: 1 }, [
      svg('stop', { offset: 0, 'stop-color': '#0E8F9C', 'stop-opacity': '.25' }),
      svg('stop', { offset: 1, 'stop-color': '#0E8F9C', 'stop-opacity': '0' }),
    ])]),
    svg('g', { stroke: 'rgba(0,0,0,.07)' }, graduations.map((g) => svg('path', { d: `M36 ${y(g)}H630` }))),
    svg('g', { 'font-size': 11, fill: '#515154' }, graduations.map((g) => {
      const t = svg('text', { x: 0, y: y(g) + 4 });
      t.textContent = String(g);
      return t;
    })),
    objectif >= lo ? svg('path', { d: `M36 ${y(objectif)}H630`, stroke: '#515154', 'stroke-dasharray': '4 4' }) : svg('g'),
    ...segments.filter((s) => s.length > 1).map((s) => svg('path', { d: `${chemin(s)}V140H${s[0][0].toFixed(1)}Z`, fill: 'url(#st-ar)' })),
    ...segments.map((s) => (s.length > 1
      ? svg('path', { d: chemin(s), fill: 'none', stroke: '#0E8F9C', 'stroke-width': 2.5, 'stroke-linejoin': 'round' })
      : svg('circle', { cx: s[0][0], cy: s[0][1], r: 3, fill: '#0E8F9C' }))),
  ]);
  const reperes = [0, 1 / 3, 2 / 3, 1].map((r) => Math.round(r * (points.length - 1)));
  [...new Set(reperes)].forEach((i, k, arr) => {
    const t = svg('text', { x: k === arr.length - 1 ? 582 : x(i), y: 164, 'font-size': 11, fill: '#515154' });
    t.textContent = dateCourte(points[i].date);
    noeud.append(t);
  });
  if (pire && pire.pct !== null) {
    const i = points.findIndex((p) => p.date === pire.date);
    if (i >= 0) {
      const px = x(i);
      noeud.append(svg('circle', { cx: px, cy: y(pire.pct), r: 5, fill: '#fff', stroke: COULEUR_ALERTE, 'stroke-width': 2.5 }));
      const t = svg('text', { x: px > 480 ? px - 12 : px + 12, y: y(pire.pct) + 14, 'font-size': 11, 'font-weight': 600, fill: COULEUR_ALERTE, 'text-anchor': px > 480 ? 'end' : 'start' });
      t.textContent = `${jourDate(pire.date)} · ${nombre(pire.pct)} %`;
      noeud.append(t);
    }
  }
  return noeud;
}

export const COULEURS_JOURNEE = { sur_place: '#0E8F9C', conduite: '#1D1D1F', chargement: '#F59E0B', pause: '#C7C7CC' };
export const LIBELLES_JOURNEE = { sur_place: 'Sur place', conduite: 'Conduite', chargement: 'Chargement', pause: 'Pause' };

/** Anneau « Où passe la journée » + légende. */
export function anneauJournee(journee) {
  const cles = Object.keys(COULEURS_JOURNEE);
  const total = cles.reduce((s, c) => s + (journee.parts[c]?.minutes ?? 0), 0);
  if (!total) return null;
  let decalage = 0;
  const cercles = cles.map((c) => {
    const part = (100 * (journee.parts[c]?.minutes ?? 0)) / total;
    const noeud = svg('circle', { cx: 21, cy: 21, r: 15.9155, stroke: COULEURS_JOURNEE[c], 'stroke-dasharray': `${part} ${100 - part}`, 'stroke-dashoffset': -decalage });
    decalage += part;
    return noeud;
  });
  const resume = cles.map((c) => `${LIBELLES_JOURNEE[c]} ${journee.parts[c]?.pct ?? 0} %`).join(', ');
  const anneau = svg('svg', { role: 'img', 'aria-label': resume, width: 118, height: 118, viewBox: '0 0 42 42' }, [
    svg('g', { fill: 'none', 'stroke-width': 6, transform: 'rotate(-90 21 21)' }, cercles),
  ]);
  const legende = cles.map((c) => {
    const p = journee.parts[c] ?? {};
    return el('div', { className: 'st-leg' }, [
      el('span', { className: 'st-leg__pastille' }),
      el('span', { text: LIBELLES_JOURNEE[c] }),
      el('b', { className: 'st-leg__val', text: duree(p.minutes) }),
      el('span', { className: 'st-leg__pct', text: p.pct === null || p.pct === undefined ? '' : `${p.pct} %` }),
    ]);
  });
  cles.forEach((c, i) => legende[i].firstChild.style.setProperty('background', COULEURS_JOURNEE[c]));
  return [el('div', { className: 'st-anneau' }, [anneau]), ...legende];
}

/** Grille de chaleur des retards (jours × tranches de 2 h). */
export function grilleRetards(retards) {
  const tranches = [6, 8, 10, 12, 14];
  const cases = retards.cases ?? [];
  if (cases.length === 0) return null;
  const parClef = new Map(cases.map((c) => [`${c.jour}-${c.tranche}`, c]));
  const max = Math.max(1, ...cases.map((c) => c.retards));
  const jours = cases.some((c) => c.jour === 6) ? 7 : 6;
  const grille = el('div', { className: 'st-chaleur' });
  grille.append(el('span'), ...tranches.map((t) => el('span', { className: 'st-chaleur__col', text: `${t} h` })));
  for (let j = 0; j < jours; j++) {
    grille.append(el('span', { text: JOURS_COURTS[j] }));
    for (const t of tranches) {
      const c = parClef.get(`${j}-${t}`);
      const cellule = el('span', { className: 'st-chaleur__case', attrs: { title: c ? `${JOURS_LONGS[j]} ${t} h : ${c.retards} retard${c.retards > 1 ? 's' : ''} sur ${c.passages} passage${c.passages > 1 ? 's' : ''}` : `${JOURS_LONGS[j]} ${t} h : aucun passage` } });
      if (c) cellule.style.setProperty('background', `rgba(166,27,21,${c.retards === 0 ? 0.06 : (0.14 + 0.78 * (c.retards / max)).toFixed(2)})`);
      grille.append(cellule);
    }
  }
  return grille;
}

export function pointNoir(retards) {
  const n = retards.point_noir;
  if (!n) return 'Aucun retard sur la période.';
  return `Point noir : le ${JOURS_LONGS[n.jour]} vers ${n.tranche} h`;
}

/** Barres horizontales : lignes {libelle, valeur, texte}. */
export function barres(lignes, couleur) {
  const max = Math.max(...lignes.map((l) => l.valeur ?? 0), 0);
  return lignes.map((l) => {
    const piste = el('div', { className: 'st-piste' });
    const rempli = el('div', { className: 'st-piste__rempli' });
    rempli.style.setProperty('background', couleur);
    rempli.style.setProperty('width', `${max > 0 ? Math.round(((l.valeur ?? 0) / max) * 100) : 0}%`);
    piste.append(rempli);
    return el('div', { className: 'st-barre' }, [
      el('div', { className: 'st-barre__ligne' }, [el('span', { text: l.libelle }), el('b', { text: l.texte })]),
      piste,
    ]);
  });
}
