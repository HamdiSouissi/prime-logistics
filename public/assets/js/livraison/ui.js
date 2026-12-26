// V1.4 — Composants DOM communs et gestion de feuilles modales (préfixe lv-).
import { el } from '../ui/dom.js';
import { trapFocus } from '../ui/focus-trap.js';
import { libelleTypePoint, motUnite, titreUnite, uniteActivite } from '../activite-config.js';

// Constantes SVG validées (§3.2) — uniquement des chaînes internes, jamais de données externes.
const SVG_CAMERA = '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>';
const SVG_COCHE = '<path d="M5 12.5l4.5 4L19 7"/>';
const SVG_CADENAS = '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>';
const SVG_LOUPE = '<path d="M20 20l-4-4"/><circle cx="11" cy="11" r="7"/>';
const SVG_SCANNER = '<path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3"/><path d="M8 9v6M11 9v6M14 9v6M16 9v6"/>';
const SVG_PLUS = '<path d="M12 5v14M5 12h14"/>';
const SVG_MOINS = '<path d="M5 12h14"/>';
const SVG_GRIP = '<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>';
const SVG_POINTS = '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>';
const SVG_OEIL = '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="3"/>';
const SVG_HORLOGE = '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>';
const SVG_POUBELLE = '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>';
const SVG_COPIE = '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>';
const SVG_THERMO = '<path d="M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0z"/>';
const SVG_STYLO = '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>';
const SVG_LISTE = '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>';
const SVG_FERMER = '<path d="M6 6l12 12M18 6L6 18"/>';
const SVG_CHEVRON_DROIT = '<path d="M9 5l7 7-7 7"/>';
const SVG_CHEVRON_BAS = '<path d="M6 9l6 6 6-6"/>';
const SVG_CHEVRON_GAUCHE = '<path d="M15 5l-7 7 7 7"/>';
const SVG_REPRENDRE = '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>';
const SVG_EXCEL = '<path d="M6 3h9l4 4v14H6z"/><path d="M12 10v7M9 14l3 3 3-3"/>';
const SVG_FLECHE_HAUT = '<path d="M12 19V5M6 11l6-6 6 6"/>';
const SVG_PAUSE = '<path d="M9 6v12M15 6v12"/>';
const SVG_ALERTE = '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5h.01"/>';

const SVG_ENTREPOT = '<path d="M3 20V8l9-4 9 4v12M7 20v-8h10v8M7 16h10"/>';
const SVG_COLIS = '<path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10"/>';

export function iconeLv(type, { taille = 16, couleur = 'currentColor', epaisseur = null, ariaLabel = null } = {}) {
  const gabarit = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  gabarit.setAttribute('viewBox', '0 0 24 24');
  gabarit.setAttribute('width', String(taille));
  gabarit.setAttribute('height', String(taille));
  gabarit.setAttribute('fill', 'none');
  gabarit.setAttribute('stroke', couleur);
  gabarit.setAttribute('stroke-linecap', 'round');
  gabarit.setAttribute('stroke-linejoin', 'round');
  if (ariaLabel) {
    gabarit.setAttribute('role', 'img');
    gabarit.setAttribute('aria-label', ariaLabel);
  } else {
    gabarit.setAttribute('aria-hidden', 'true');
  }

  let corps = '';
  let sw = epaisseur ?? 2;
  switch (type) {
    case 'camera': corps = SVG_CAMERA; sw = epaisseur ?? 1.9; break;
    case 'coche':
    case 'check': corps = SVG_COCHE; sw = epaisseur ?? 3.5; break;
    case 'cadenas': corps = SVG_CADENAS; sw = epaisseur ?? 2.2; break;
    case 'loupe': corps = SVG_LOUPE; sw = epaisseur ?? 2.2; break;
    case 'scanner': corps = SVG_SCANNER; sw = epaisseur ?? 2; break;
    case 'plus': corps = SVG_PLUS; sw = epaisseur ?? 2.6; break;
    case 'moins': corps = SVG_MOINS; sw = epaisseur ?? 2.6; break;
    case 'grip': corps = SVG_GRIP; sw = epaisseur ?? 2; break;
    case 'points': corps = SVG_POINTS; sw = epaisseur ?? 2; break;
    case 'oeil': corps = SVG_OEIL; sw = epaisseur ?? 2; break;
    case 'horloge': corps = SVG_HORLOGE; sw = epaisseur ?? 2; break;
    case 'poubelle': corps = SVG_POUBELLE; sw = epaisseur ?? 2; break;
    case 'copie': corps = SVG_COPIE; sw = epaisseur ?? 2; break;
    case 'thermo': corps = SVG_THERMO; sw = epaisseur ?? 2; break;
    case 'stylo': corps = SVG_STYLO; sw = epaisseur ?? 2; break;
    case 'liste': corps = SVG_LISTE; sw = epaisseur ?? 2; break;
    case 'fermer': corps = SVG_FERMER; sw = epaisseur ?? 2.8; break;
    case 'chevron-droit': corps = SVG_CHEVRON_DROIT; sw = epaisseur ?? 2.6; break;
    case 'chevron-bas': corps = SVG_CHEVRON_BAS; sw = epaisseur ?? 2.6; break;
    case 'chevron-gauche': corps = SVG_CHEVRON_GAUCHE; sw = epaisseur ?? 2.6; break;
    case 'reprendre': corps = SVG_REPRENDRE; sw = epaisseur ?? 2.2; break;
    case 'excel': corps = SVG_EXCEL; sw = epaisseur ?? 2.2; break;
    case 'fleche-haut': corps = SVG_FLECHE_HAUT; sw = epaisseur ?? 2.4; break;
    case 'pause': corps = SVG_PAUSE; sw = epaisseur ?? 2.4; break;
    case 'alerte': corps = SVG_ALERTE; sw = epaisseur ?? 2.2; break;
    case 'colis': corps = SVG_COLIS; sw = epaisseur ?? 2; break;
    case 'entrepot': corps = SVG_ENTREPOT; sw = epaisseur ?? 2; break;
    default: corps = '';
  }
  gabarit.setAttribute('stroke-width', String(sw));
  gabarit.innerHTML = corps; // constante SVG interne uniquement
  return gabarit;
}

/** Formate un code-barres 13 chiffres en groupes 1-3-3-3-3. */
export function formaterCode(code) {
  const brut = String(code ?? '').replace(/\s+/g, '');
  if (/^\d{13}$/.test(brut)) {
    return `${brut[0]} ${brut.slice(1, 4)} ${brut.slice(4, 7)} ${brut.slice(7, 10)} ${brut.slice(10, 13)}`;
  }
  return brut;
}

export function normaliserCode(code) {
  // Espaces et caractères de contrôle retirés : les codes GS1 des DataMatrix se comparent bruts.
  return String(code ?? '').replace(/[\s\u0000-\u001F\u007F-\u009F]+/g, '');
}

export function formaterTemp(temp) {
  if (temp === null || temp === undefined || temp === '' || Number.isNaN(Number(temp))) return '';
  return `${Number(temp).toFixed(1).replace('.', ',')} °C`;
}

export function formaterHeure(valeur) {
  if (!valeur) return '';
  if (/^\d{2}:\d{2}/.test(String(valeur)) && !String(valeur).includes('T') && !String(valeur).includes('-')) {
    return String(valeur).slice(0, 5);
  }
  const d = new Date(String(valeur).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function enteteFeuille(titre, { tag = null, fermer = false } = {}) {
  const barre = el('div', { className: 'lv-tb' }, [
    el('h1', { text: titre }),
    tag || null,
  ]);
  if (fermer) {
    const btn = el('button', {
      type: 'button',
      className: 'lv-xbtn',
      attrs: { 'aria-label': 'Fermer' },
      on: { click: () => (typeof fermer === 'function' ? fermer() : fermerFeuille()) },
    }, [iconeLv('fermer', { taille: 12, couleur: '#1C1C1E', epaisseur: 2.8 })]);
    barre.append(btn);
  }
  return barre;
}

export function badgeNumero(point, taille = null) {
  const num = point?.numero ? String(point.numero).trim() : '';
  const estBoutique = (point?.type ?? 'magasin') === 'boutique';
  const texte = num || (estBoutique ? 'B' : '—');
  const classes = ['lv-num'];
  if (estBoutique) classes.push('gris');
  if (taille === 'grand' || taille === 'prep') classes.push(taille);
  return el('span', { className: classes.join(' '), text: texte });
}

/** Petite icône au trait (24 × 24) pour les pastilles. */
function iconePastille(chemin) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '16', height: '16', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', chemin);
  svg.append(p);
  return svg;
}

/**
 * V1.5 : pastilles du point sous le titre de la livraison — numéro du magasin et nombre de cagettes.
 * `cagettes` = null : non renseigné (pastille grise).
 */
export function pastillesPoint({ numero = null, type = 'magasin', cagettes = null, colis = null } = {}) {
  const num = numero ? String(numero).trim() : '';
  const texteNum = num || (type === 'boutique' ? libelleTypePoint('boutique') : '');
  const n = Number.isFinite(Number(cagettes)) && cagettes !== null && cagettes !== '' ? Number(cagettes) : null;
  return el('div', { className: 'lv-pastilles' }, [
    texteNum ? el('span', { className: 'lv-pastille' }, [
      iconePastille('M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-5h4v5'),
      el('span', { text: num ? `N° ${num}` : texteNum }),
    ]) : null,
    // V1.7.0.1 : avec des colis, leur nombre remplace les cagettes.
    colis !== null ? el('span', { className: 'lv-pastille lv-pastille--cag' }, [
      iconePastille('M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10'),
      el('span', { text: `${colis} ${motUnite(colis)}` }),
    ]) : el('span', { className: `lv-pastille lv-pastille--cag${n === null ? ' lv-pastille--vide' : ''}` }, [
      iconePastille('M3 8l9-4 9 4v9l-9 4-9-4zM3 8l9 4 9-4M12 12v9'),
      el('span', { text: n === null ? `${titreUnite()} non ${uniteActivite().nature === 'colis' ? 'renseignés' : 'renseignées'}` : `${n} ${motUnite(n)}` }),
    ]),
  ]);
}

export function entetePoint(point, sousTitre = '', { pastilles = null } = {}) {
  if (pastilles) {
    // V1.5 : titre et adresse, puis pastilles N° et cagettes (feuille de livraison ouverte).
    return el('div', { style: { padding: '0 4px' } }, [
      el('div', { className: 'lv-ttl', style: { fontSize: '18px', fontWeight: '700' }, text: String(point?.nom ?? '') }),
      sousTitre ? el('div', { className: 'lv-sub', text: sousTitre }) : null,
      pastillesPoint({ numero: point?.numero, type: point?.type, cagettes: pastilles.cagettes, colis: pastilles.colis ?? null }),
    ]);
  }
  return el('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', padding: '0 4px' } }, [
    badgeNumero(point, 'grand'),
    el('div', { className: 'lv-grow' }, [
      el('div', { className: 'lv-ttl', style: { fontSize: '18px', fontWeight: '700' }, text: String(point?.nom ?? '') }),
      sousTitre ? el('div', { className: 'lv-sub', text: sousTitre }) : null,
    ]),
  ]);
}

/** V1.7.0.1 — En-tête d'un arrêt avec colis : numéro, nom, ligne grise et pastille « N colis ». */
export function enteteColis({ numero, nom, sous = '', nombre = 0, pastille = null }) {
  return el('div', { className: 'co-entete' }, [
    el('span', { className: 'co-rond', text: String(numero ?? '') }),
    el('div', { className: 'lv-grow' }, [
      el('div', { className: 'co-entete__nom', text: String(nom ?? '') }),
      sous ? el('div', { className: 'lv-sub', text: sous }) : null,
    ]),
    pastille === false
      ? null
      : el('span', { className: 'co-pastille' }, [
        iconeLv('colis', { taille: 15, couleur: '#0A4A9E' }),
        el('span', { text: pastille ?? `${nombre} ${motUnite(nombre)}` }),
      ]),
  ]);
}

let ecouteBarreActivee = false;

/**
 * Réduit la taille de police (11 px → 9 px par pas de 0,5 px) des libellés d'étapes
 * si l'un d'eux dépasse en largeur, en appliquant la plus petite taille à toutes les cases.
 */
export function ajusterBarreEtapes(barre) {
  if (!barre || !barre.isConnected || barre.clientWidth === 0) return;
  const noms = [...barre.querySelectorAll('.lv-st__nom')];
  if (noms.length === 0) return;

  let tailleCommune = 11;
  for (const nom of noms) {
    let taille = 11;
    nom.style.fontSize = '11px';
    nom.style.textOverflow = 'clip';
    while (nom.scrollWidth > nom.clientWidth && taille > 9) {
      taille = Math.max(9, +(taille - 0.5).toFixed(1));
      nom.style.fontSize = `${taille}px`;
    }
    if (taille < tailleCommune) tailleCommune = taille;
  }

  for (const nom of noms) {
    nom.style.fontSize = `${tailleCommune}px`;
    nom.style.textOverflow = tailleCommune <= 9 && nom.scrollWidth > nom.clientWidth
      ? 'ellipsis'
      : 'clip';
  }
}

function activerEcouteBarre() {
  if (ecouteBarreActivee) return;
  ecouteBarreActivee = true;
  let rafId = 0;
  const planifier = () => {
    if (rafId) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = 0;
      document.querySelectorAll('.lv-steps').forEach((b) => ajusterBarreEtapes(b));
    });
  };
  window.addEventListener('resize', planifier);
  window.addEventListener('orientationchange', planifier);
}

export function barreEtapes(definition, etats, etapeAffichee, surClic) {
  const etapes = definition?.etapes || [];
  const nb = Math.max(2, Math.min(6, etapes.length || 4));
  const barre = el('div', {
    className: `lv-steps s${nb}`,
    attrs: { role: 'list' },
  });

  for (const etape of etapes) {
    const etat = etats[etape.code] || 'verrouillee';
    const affichee = etape.code === etapeAffichee;
    const classes = ['lv-st'];
    if (affichee) {
      classes.push('on');
    } else if (etat === 'validee') {
      classes.push('ok');
    } else if (etat === 'verrouillee') {
      classes.push('lock');
    }

    const lettre = el('b', {}, [document.createTextNode(etape.code)]);
    if (etat === 'validee') {
      lettre.append(iconeLv('coche', {
        taille: 12,
        couleur: affichee ? '#fff' : '#1E6B32',
        epaisseur: 3.2,
        ariaLabel: 'validée',
      }));
    }

    const btn = el('button', {
      type: 'button',
      className: classes.join(' '),
      attrs: {
        role: 'listitem',
        'aria-label': `${etape.code} · ${etape.nom}${etat === 'validee' ? ' (validée)' : ''}`,
        ...(etat === 'verrouillee' ? { disabled: 'disabled' } : {}),
        ...(affichee ? { 'aria-current': 'step' } : {}),
      },
      on: etat !== 'verrouillee' && surClic ? { click: () => surClic(etape.code) } : {},
    }, [
      lettre,
      el('span', { className: 'lv-st__nom', text: etape.nom }),
    ]);
    barre.append(btn);
  }
  activerEcouteBarre();
  window.requestAnimationFrame(() => ajusterBarreEtapes(barre));
  return barre;
}

export function tuilePhoto({
  libelle = '',
  sousLibelle = '',
  media = null,
  src = null,
  temperature = null,
  heure = '',
  enAttente = false,
  vide = false,
  tailleIcone = null,
  grande = false,
  compact = false,
  surClic = null,
  surSupprimer = null,
} = {}) {
  const estVide = vide || !media;
  const classes = ['lv-shot'];
  if (grande) classes.push('is-grande');
  if (estVide) classes.push('empty');
  else classes.push('has-img');
  if (enAttente && !estVide) classes.push('wait');

  const attrs = {};
  if (compact && libelle) attrs['aria-label'] = libelle;
  const btn = el('button', {
    type: 'button',
    className: classes.join(' '),
    attrs,
    on: surClic ? { click: surClic } : {},
  });

  if (estVide) {
    const iconeTaille = tailleIcone ?? (grande ? 34 : 26);
    btn.append(iconeLv('camera', { taille: iconeTaille, couleur: '#3A3A3C', epaisseur: 1.9 }));
    if (!compact && libelle) {
      const span = el('span', { className: grande ? 'lv-shot__ttl' : '' });
      const parties = String(libelle).split('<br>');
      parties.forEach((p, idx) => {
        if (idx > 0) span.append(document.createElement('br'));
        span.append(document.createTextNode(p));
      });
      btn.append(span);
    }
    if (!compact && grande && sousLibelle) {
      btn.append(el('span', { className: 'lv-shot__sub', text: sousLibelle }));
    }
    return btn;
  }

  if (src) {
    // Perf : la vignette demande la miniature (taille=mini) ; la visionneuse garde la photo entière.
    const vignette = /^api\/\?action=medias\.get&/.test(src) ? `${src}&taille=mini` : src;
    btn.append(el('img', { attrs: { src: vignette, alt: '', loading: 'lazy', decoding: 'async' } }));
  }

  if (!compact) {
    const okStyle = grande
      ? { width: '28px', height: '28px', borderRadius: '14px', top: '12px', right: '12px' }
      : undefined;
    btn.append(el('span', { className: 'ok', style: okStyle }, [
      iconeLv('coche', { taille: grande ? 15 : 11, couleur: '#fff', epaisseur: 3.5 }),
    ]));

    const tempTxt = formaterTemp(temperature);
    if (tempTxt) {
      btn.append(el('span', {
        className: 'big',
        style: grande ? { fontSize: '44px', top: '36%' } : undefined,
        text: tempTxt,
      }));
    }

    if (libelle) {
      btn.append(el('span', { text: String(libelle).replace(/<br>/g, ' ') }));
    }
    if (heure) {
      btn.append(el('span', {
        className: 'lv-shot__heure',
        style: { opacity: grande ? '1' : '.8', fontSize: grande ? '12px' : '10px', fontWeight: grande ? '500' : '600' },
        text: heure,
      }));
    }
  }

  if (!surSupprimer) return btn;

  // Photo prise + suppression possible : la tuile est enveloppée pour poser le bouton
  // « Supprimer » à côté du bouton de la photo (un bouton ne peut pas en contenir un autre).
  const taille = grande ? 32 : (compact ? 20 : 24);
  const suppr = el('button', {
    type: 'button',
    className: `lv-shot__suppr${grande ? ' is-grande' : ''}${compact ? ' is-compact' : ''}`,
    style: { width: `${taille}px`, height: `${taille}px`, borderRadius: `${taille / 2}px` },
    attrs: { 'aria-label': libelle ? `Supprimer la photo · ${String(libelle).replace(/<br>/g, ' ')}` : 'Supprimer la photo' },
    on: {
      click: async (e) => {
        e.stopPropagation();
        if (await confirmerSuppressionPhoto()) surSupprimer();
      },
    },
  }, [svgPoubelle(grande ? 16 : (compact ? 11 : 13))]);
  return el('div', { className: `lv-shot-wrap${grande ? ' is-grande' : ''}${compact ? ' is-compact' : ''}` }, [btn, suppr]);
}

function svgPoubelle(taille) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', String(taille));
  s.setAttribute('height', String(taille));
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', '#fff');
  s.setAttribute('stroke-width', '2.4');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>';
  return s;
}

/** Boîte de confirmation Apple en verre. Résout true si l'utilisateur confirme. */
export function confirmerAction({
  titre,
  texte = '',
  labelConfirmer = 'Confirmer',
  labelAnnuler = 'Annuler',
  danger = true,
} = {}) {
  return new Promise((resolve) => {
    const voile = el('div', { className: 'lv-confirm-voile' });
    let releaseFocus = null;
    const fin = (ok) => {
      releaseFocus?.();
      document.removeEventListener('keydown', surTouche, true);
      voile.remove();
      boite.remove();
      resolve(ok);
    };
    function surTouche(e) {
      if (e.key === 'Escape') { e.preventDefault(); fin(false); }
    }
    const boite = el('section', {
      className: 'lv-confirm lv-glass',
      attrs: { role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'lv-confirm-titre', 'aria-describedby': 'lv-confirm-texte' },
    }, [
      el('h2', { className: 'lv-confirm__titre', attrs: { id: 'lv-confirm-titre' }, text: titre || 'Confirmer ?' }),
      texte ? el('p', { className: 'lv-confirm__texte', attrs: { id: 'lv-confirm-texte' }, text: texte }) : null,
      el('div', { className: 'lv-confirm__actions' }, [
        el('button', { type: 'button', className: 'lv-pill w', text: labelAnnuler, on: { click: () => fin(false) } }),
        el('button', {
          type: 'button',
          className: `lv-pill ${danger ? 'lv-pill--danger' : 'k'}`,
          text: labelConfirmer,
          on: { click: () => fin(true) },
        }),
      ]),
    ]);
    voile.addEventListener('click', () => fin(false));
    document.body.append(voile, boite);
    document.addEventListener('keydown', surTouche, true);
    try { releaseFocus = trapFocusLocal(boite); } catch { releaseFocus = null; }
    boite.querySelector('button')?.focus();
  });
}

/** Petit popup de verre « Supprimer cette photo ? ». Résout true si l'utilisateur confirme. */
export function confirmerSuppressionPhoto() {
  return confirmerAction({
    titre: 'Supprimer cette photo ?',
    texte: 'Elle sera retirée. Vous pourrez en prendre une autre.',
    labelConfirmer: 'Supprimer',
    labelAnnuler: 'Annuler',
    danger: true,
  });
}

/** Piège de focus minimal (Tab reste dans la boîte). */
function trapFocusLocal(boite) {
  const surTab = (e) => {
    if (e.key !== 'Tab') return;
    const btns = [...boite.querySelectorAll('button')];
    if (!btns.length) return;
    const i = btns.indexOf(document.activeElement);
    const n = e.shiftKey ? (i <= 0 ? btns.length - 1 : i - 1) : (i === btns.length - 1 ? 0 : i + 1);
    e.preventDefault();
    btns[n].focus();
  };
  boite.addEventListener('keydown', surTab);
  return () => boite.removeEventListener('keydown', surTab);
}

export function compteur(valeur, { min = 0, surChange, alerte = false, actif = false } = {}) {
  const estVide = valeur === null || valeur === undefined;
  const classes = ['lv-stp'];
  if (estVide) classes.push('vide');
  if (alerte) classes.push('alerte');
  if (actif) classes.push('actif');

  const span = el('span', { text: estVide ? '–' : String(valeur) });

  const btnMoins = el('button', {
    type: 'button',
    text: '−',
    attrs: { 'aria-label': 'Moins' },
    on: {
      click: (e) => {
        e.stopPropagation();
        if (estVide) {
          surChange?.(min);
        } else {
          const next = Math.max(min, Number(valeur) - 1);
          surChange?.(next);
        }
      },
    },
  });

  const btnPlus = el('button', {
    type: 'button',
    text: '+',
    attrs: { 'aria-label': 'Plus' },
    on: {
      click: (e) => {
        e.stopPropagation();
        if (estVide) {
          surChange?.(1);
        } else {
          surChange?.(Number(valeur) + 1);
        }
      },
    },
  });

  return el('div', { className: classes.join(' ') }, [btnMoins, span, btnPlus]);
}

// Pile des feuilles ouvertes (pour feuilles empilées et focus trap).
const pileFeuilles = [];

function synchroniserEtatFeuilles() {
  document.body.classList.toggle('lv-feuille-ouverte', pileFeuilles.length > 0);
}

export function ouvrirFeuille(contenu, { label = 'Feuille', fermable = false, surFermer = null } = {}) {
  const niveau = pileFeuilles.length;
  const zDim = 480 + niveau * 2;
  const zSheet = 481 + niveau * 2;

  const dim = el('div', { className: 'lv-dim', style: { zIndex: String(zDim) } });
  const sheet = el('section', {
    className: 'lv-sheet lv-glass',
    style: { zIndex: String(zSheet) },
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': label },
  });

  if (Array.isArray(contenu)) {
    sheet.append(...contenu.filter(Boolean));
  } else if (contenu) {
    sheet.append(contenu);
  }

  document.body.append(dim, sheet);

  const entree = { dim, sheet, fermable, surFermer, releaseFocus: null };
  pileFeuilles.push(entree);
  synchroniserEtatFeuilles();

  if (fermable) {
    dim.addEventListener('click', () => fermerFeuille(entree));
    sheet.addEventListener('dialogclose', () => fermerFeuille(entree));
  } else {
    sheet.addEventListener('dialogclose', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
  }

  entree.releaseFocus = trapFocus(sheet);
  return entree;
}

export function fermerFeuille(cible = null) {
  if (pileFeuilles.length === 0) return;
  const idx = cible ? pileFeuilles.indexOf(cible) : pileFeuilles.length - 1;
  if (idx === -1) return;
  const [entree] = pileFeuilles.splice(idx, 1);
  synchroniserEtatFeuilles();
  entree.releaseFocus?.();
  entree.sheet.remove();
  entree.dim.remove();
  entree.surFermer?.();
}

export function fermerToutesFeuilles() {
  while (pileFeuilles.length > 0) {
    fermerFeuille();
  }
}

export function aFeuilleOuverte() {
  return pileFeuilles.length > 0;
}

function estContexteBureau() {
  const b = document.getElementById('bureau-root');
  return Boolean(b && !b.hidden) && window.innerWidth > 720;
}

/**
 * Fenêtre de choix de l'application (remplace window.confirm).
 * Fermer la fenêtre (croix, Échap ou clic sur le fond) résout avec null.
 *
 * @param {{titre: string, message?: string, boutons: Array<{valeur: string, texte: string, ton?: 'principal'|'secondaire'|'danger'}>}} opts
 * @returns {Promise<string|null>}
 */
export function demanderChoix({ titre, message = '', boutons = [] }) {
  return new Promise((resolve) => {
    let resolu = false;
    let entree = null;
    const finir = (val) => {
      if (resolu) return;
      resolu = true;
      resolve(val);
    };
    const entete = enteteFeuille(titre, { fermer: () => fermerFeuille(entree) });
    const corps = el('div', { className: 'lv-body' }, [
      message ? el('div', { className: 'lv-sub', text: message }) : null,
    ]);
    const pied = el('div', { className: 'lv-foot' }, boutons.map((b) => el('button', {
      type: 'button',
      className: b.ton === 'secondaire' ? 'lv-pill w' : (b.ton === 'danger' ? 'lv-pill w red' : 'lv-pill k'),
      text: b.texte,
      on: {
        click: () => {
          finir(b.valeur);
          fermerFeuille(entree);
        },
      },
    })));
    entree = ouvrirFeuille([entete, corps, pied], {
      label: titre,
      fermable: true,
      surFermer: () => finir(null),
    });
    entree.sheet.classList.add(estContexteBureau() ? 'co-modale' : 'co-feuille');
  });
}

/**
 * Fenêtre de saisie texte de l'application (remplace window.prompt).
 * Fermer ou annuler résout avec null.
 *
 * @param {{titre: string, message?: string, label?: string, valeur?: string, placeholder?: string, type?: string, maxlength?: number, texteValider?: string, valider?: (v: string) => string|null}} opts
 * @returns {Promise<string|null>}
 */
export function demanderTexte({
  titre,
  message = '',
  label = '',
  valeur = '',
  placeholder = '',
  type = 'text',
  maxlength = 200,
  texteValider = 'Valider',
  valider = null,
}) {
  return new Promise((resolve) => {
    let resolu = false;
    let entree = null;
    const finir = (val) => {
      if (resolu) return;
      resolu = true;
      resolve(val);
    };

    const input = el('input', {
      className: 'co-champ',
      attrs: {
        type,
        maxlength: String(maxlength),
        placeholder,
        ...(type === 'email' ? { inputmode: 'email', autocomplete: 'email' } : {}),
      },
    });
    input.value = String(valeur ?? '');
    const erreurEl = el('div', { className: 'en-erreur-champ' });
    const btnOk = el('button', { type: 'button', className: 'lv-pill k', text: texteValider });

    const maj = () => {
      const v = input.value.trim();
      const err = valider ? valider(v) : (v === '' ? 'Champ requis.' : null);
      erreurEl.textContent = v !== '' && err ? err : '';
      btnOk.disabled = Boolean(err);
      btnOk.className = `lv-pill ${btnOk.disabled ? 'off' : 'k'}`;
    };
    const soumettre = () => {
      const v = input.value.trim();
      const err = valider ? valider(v) : (v === '' ? 'Champ requis.' : null);
      if (err) {
        erreurEl.textContent = err;
        return;
      }
      finir(v);
      fermerFeuille(entree);
    };
    input.addEventListener('input', maj);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !btnOk.disabled) {
        e.preventDefault();
        soumettre();
      }
    });
    btnOk.addEventListener('click', soumettre);
    maj();

    const entete = enteteFeuille(titre, { fermer: () => fermerFeuille(entree) });
    const corps = el('div', { className: 'lv-body' }, [
      message ? el('div', { className: 'lv-sub', text: message }) : null,
      el('label', { className: 'co-bloc' }, [
        label ? el('span', { className: 'en-lbl', text: label }) : null,
        input,
        erreurEl,
      ]),
    ]);
    const pied = el('div', { className: 'lv-foot' }, [
      el('button', { type: 'button', className: 'lv-pill w', text: 'Annuler', on: { click: () => fermerFeuille(entree) } }),
      btnOk,
    ]);
    entree = ouvrirFeuille([entete, corps, pied], {
      label: titre,
      fermable: true,
      surFermer: () => finir(null),
    });
    entree.sheet.classList.add(estContexteBureau() ? 'co-modale' : 'co-feuille');
    window.setTimeout(() => input.focus(), 20);
  });
}
