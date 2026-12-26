// Panneau de signature au doigt (V1.4, Lot 8 §8.7).
// Aucun import vers UI métier lourd : réutilisable dans la feuille de livraison.

import { el } from '../ui/dom.js';
import { iconeLv } from './ui.js';

/**
 * Construit le bloc Nom + Cadre de signature pour la clôture d'une livraison.
 * @param {object} opts
 * @param {string} opts.libelleResponsable Ex. « Responsable du magasin »
 * @param {string} [opts.nomInitial] Nom prérempli depuis l'historique local du point
 * @param {(nom: string) => void} [opts.surChangementNom]
 * @param {(pret: boolean) => void} [opts.surEtatSignature]
 */
export function construireVueSignature({
  libelleResponsable = 'Responsable',
  nomInitial = '',
  surChangementNom = null,
  surEtatSignature = null,
  sansNom = false,
  indiceSignature = null,
} = {}) {
  let nomCourant = String(nomInitial ?? '').trim().slice(0, 120);
  const traces = [];
  let traceEnCours = null;
  let largeurCss = 0;
  let hauteurCss = 0;

  const champNom = el('input', {
    attrs: {
      type: 'text',
      maxlength: '120',
      autocomplete: 'off',
      placeholder: 'Prénom et nom',
      'aria-label': libelleResponsable || 'Nom',
    },
  });
  champNom.style.fontWeight = '600';
  champNom.value = nomCourant;
  champNom.addEventListener('input', () => {
    nomCourant = champNom.value.trim().slice(0, 120);
    surChangementNom?.(nomCourant);
  });

  const ligneNom = el('label', { className: 'lv-field' }, [
    el('span', { className: 'lv-sub', text: 'Nom' }),
    champNom,
  ]);
  ligneNom.style.flex = 'none';
  ligneNom.style.color = '#1C1C1E';
  ligneNom.firstElementChild.style.flex = 'none';

  const canvas = document.createElement('canvas');
  canvas.style.position = 'absolute';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  canvas.style.display = 'block';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Cadre de signature');

  const indice = el('span', { text: indiceSignature || 'Le responsable signe dans le cadre' });
  indice.style.cssText = 'position:absolute;left:14px;bottom:10px;font-size:12px;color:#6C6C70;pointer-events:none';

  const btnEffacer = el('button', {
    type: 'button',
    className: 'lv-chip',
    text: 'Effacer',
    on: {
      click: () => {
        traces.length = 0;
        traceEnCours = null;
        indice.hidden = false;
        redessiner();
        surEtatSignature?.(false);
      },
    },
  });
  btnEffacer.style.cssText = 'position:absolute;right:8px;top:8px;height:28px;z-index:2';

  const cadre = el('div', { className: 'lv-card' }, [canvas, indice, btnEffacer]);
  cadre.style.cssText = 'flex:1 1 0;min-height:160px;position:relative;background:rgba(255,255,255,.88);overflow:hidden';

  function tracerTraces(ctx, liste, traitCouleur, echelle = 1) {
    ctx.save();
    ctx.strokeStyle = traitCouleur;
    ctx.lineWidth = 2.6 * echelle;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const trace of liste) {
      if (trace.length === 0) continue;
      ctx.beginPath();
      if (trace.length === 1) {
        const p = trace[0];
        ctx.moveTo(p.x * echelle, p.y * echelle);
        ctx.lineTo(p.x * echelle + 0.1, p.y * echelle + 0.1);
      } else {
        ctx.moveTo(trace[0].x * echelle, trace[0].y * echelle);
        for (let i = 1; i < trace.length - 1; i += 1) {
          const midX = ((trace[i].x + trace[i + 1].x) / 2) * echelle;
          const midY = ((trace[i].y + trace[i + 1].y) / 2) * echelle;
          ctx.quadraticCurveTo(trace[i].x * echelle, trace[i].y * echelle, midX, midY);
        }
        const dernier = trace[trace.length - 1];
        ctx.lineTo(dernier.x * echelle, dernier.y * echelle);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function redimensionner() {
    const rect = cadre.getBoundingClientRect();
    const w = Math.max(240, Math.round(rect.width));
    const h = Math.max(120, Math.round(rect.height));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (w !== largeurCss || h !== hauteurCss || canvas.width !== Math.round(w * dpr)) {
      largeurCss = w;
      hauteurCss = h;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    redessiner();
  }

  function redessiner() {
    const ctx = canvas.getContext('2d');
    if (!ctx || largeurCss === 0 || hauteurCss === 0) return;
    const dpr = canvas.width / largeurCss;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, largeurCss, hauteurCss);

    // Ligne de base pointillée à 78 % de la hauteur, de 20 px à largeur - 20 px.
    const yBase = Math.round(hauteurCss * 0.78) + 0.5;
    ctx.save();
    ctx.strokeStyle = '#C7C7CC';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(20, yBase);
    ctx.lineTo(Math.max(20, largeurCss - 20), yBase);
    ctx.stroke();
    ctx.restore();

    tracerTraces(ctx, traces, '#1C1C1E', 1);
    ctx.restore();
  }

  function coordPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(rect.width, event.clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, event.clientY - rect.top)),
    };
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button && event.button !== 0) return;
    event.preventDefault();
    try { canvas.setPointerCapture(event.pointerId); } catch {}
    if (largeurCss === 0) redimensionner();
    traceEnCours = [coordPoint(event)];
    traces.push(traceEnCours);
    indice.hidden = true;
    redessiner();
    surEtatSignature?.(true);
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!traceEnCours) return;
    event.preventDefault();
    const pt = coordPoint(event);
    const precedent = traceEnCours[traceEnCours.length - 1];
    if (precedent && Math.hypot(pt.x - precedent.x, pt.y - precedent.y) < 1.5) return;
    traceEnCours.push(pt);
    redessiner();
  });

  const finirTrait = () => {
    traceEnCours = null;
  };
  canvas.addEventListener('pointerup', finirTrait);
  canvas.addEventListener('pointercancel', finirTrait);

  let observer = null;
  if (typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(() => redimensionner());
    observer.observe(cadre);
  }
  requestAnimationFrame(() => redimensionner());

  const cadenas = iconeLv('cadenas', { taille: 16, stroke: '#545458' });
  const mention = el('div', {}, [
    cadenas,
    el('span', {
      className: 'lv-sub',
      text: 'Après validation, la livraison est verrouillée et plus personne ne peut la modifier.',
    }),
  ]);
  mention.style.cssText = 'display:flex;gap:8px;align-items:center;padding:0 4px;flex:none';
  mention.lastElementChild.style.fontSize = '12px';

  const conteneur = el('div', {}, [
    el('div', { className: 'lv-cap' }, [el('span', { text: String(libelleResponsable || 'Responsable').toUpperCase() })]),
    // Nom déjà saisi ailleurs : le cadre seul.
    ...(sansNom ? [] : [ligneNom]),
    el('div', { className: 'lv-cap' }, [el('span', { text: 'SIGNATURE' })]),
    cadre,
    // Signature d'un bac seul : elle ne verrouille pas la livraison.
    ...(sansNom ? [] : [mention]),
  ]);
  conteneur.style.cssText = 'display:flex;flex-direction:column;gap:12px;flex:1 0 auto;min-height:0';

  return {
    element: conteneur,
    obtenirNom: () => champNom.value.trim().slice(0, 120),
    aSignature: () => traces.some((t) => t.length > 0),
    detruire: () => observer?.disconnect(),
    exporterPng: () => new Promise((resolve) => {
      if (!traces.some((t) => t.length > 0)) {
        resolve(null);
        return;
      }
      const wBase = Math.max(1, largeurCss || 600);
      const hBase = Math.max(1, hauteurCss || 340);
      const echelle = Math.min(1000 / wBase, 2);
      const out = document.createElement('canvas');
      out.width = Math.round(wBase * echelle);
      out.height = Math.round(hBase * echelle);
      const octx = out.getContext('2d');
      if (!octx) {
        resolve(null);
        return;
      }
      tracerTraces(octx, traces, '#1C1C1E', echelle);
      out.toBlob((blob) => resolve(blob), 'image/png');
    }),
  };
}
