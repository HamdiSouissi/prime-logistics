// Liste réorganisable partagée (« Tournée prête » et « Tournée en cours ») :
// glisser par la poignée ⠿ au doigt ou à la souris, flèches haut/bas au clavier.
import { el, icon } from './dom.js';
import { moveItem } from '../tour-reorder.js';

const DRAG_EDGE = 44;
const AUTO_SCROLL_STEP = 8;

/** Poignée ⠿ (44 px) d'une ligne déplaçable. */
export function gripButton(name, index, total) {
  return el('button', {
    className: 'pl-grip',
    attrs: {
      type: 'button',
      'aria-label': `Déplacer ${name}, position ${index + 1} sur ${total}. Flèches haut et bas pour déplacer.`,
    },
  }, [icon('grip', 20, { stroke: 3.6 })]);
}

/** Glisser-déposer par la poignée (pointeur) + flèches du clavier sur la poignée. */
export function attachDrag(list, scroller, { getOrder, apply }) {
  const rows = () => Array.from(list.querySelectorAll('.pl-order--editable'));

  list.addEventListener('keydown', (event) => {
    const handle = event.target.closest('.pl-grip');
    if (!handle || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const row = handle.closest('.pl-order--editable');
    const from = Number(row.dataset.index);
    const to = event.key === 'ArrowUp' ? from - 1 : from + 1;
    const order = getOrder();
    if (to < 0 || to >= order.length) return;
    apply(moveItem(order, from, to), scroller);
    requestAnimationFrame(() => {
      document.querySelector(`.pl-order--editable[data-index="${to}"] .pl-grip`)?.focus();
    });
  });

  list.addEventListener('pointerdown', (event) => {
    const handle = event.target.closest('.pl-grip');
    if (!handle || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    event.stopPropagation();
    const all = rows();
    const row = handle.closest('.pl-order--editable');
    const from = all.indexOf(row);
    if (from < 0) return;

    const tops = all.map((node) => node.offsetTop);
    const heights = all.map((node) => node.offsetHeight);
    const startY = event.clientY;
    const startScroll = scroller.scrollTop;
    const minDy = tops[0] - tops[from];
    const maxDy = tops[all.length - 1] + heights[all.length - 1] - (tops[from] + heights[from]);
    let target = from;
    let lastY = event.clientY;
    let frame = 0;

    handle.setPointerCapture?.(event.pointerId);
    list.classList.add('is-dragging');
    row.classList.add('is-lifted');
    navigator.vibrate?.(8);

    const layout = () => {
      const dy = Math.max(minDy, Math.min(maxDy, lastY - startY + (scroller.scrollTop - startScroll)));
      row.style.transform = `translateY(${dy}px) scale(1.02)`;
      const center = tops[from] + heights[from] / 2 + dy;
      target = from;
      all.forEach((node, index) => {
        if (index === from) return;
        const mid = tops[index] + heights[index] / 2;
        if (index > from && center > mid) target = Math.max(target, index);
        if (index < from && center < mid) target = Math.min(target, index);
      });
      all.forEach((node, index) => {
        if (index === from) return;
        let shift = 0;
        if (index > from && index <= target) shift = -heights[from];
        if (index < from && index >= target) shift = heights[from];
        node.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };

    const autoScroll = () => {
      const rect = scroller.getBoundingClientRect();
      let step = 0;
      if (lastY < rect.top + DRAG_EDGE) step = -AUTO_SCROLL_STEP;
      else if (lastY > rect.bottom - DRAG_EDGE) step = AUTO_SCROLL_STEP;
      if (step) {
        scroller.scrollTop += step;
        layout();
      }
      frame = requestAnimationFrame(autoScroll);
    };
    frame = requestAnimationFrame(autoScroll);

    const move = (moveEvent) => {
      if (moveEvent.pointerId !== event.pointerId) return;
      moveEvent.preventDefault();
      lastY = moveEvent.clientY;
      layout();
    };
    const end = (endEvent) => {
      if (endEvent.pointerId !== event.pointerId) return;
      cancelAnimationFrame(frame);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      list.classList.remove('is-dragging');
      row.classList.remove('is-lifted');
      all.forEach((node) => { node.style.transform = ''; });
      if (endEvent.type !== 'pointercancel' && target !== from) {
        apply(moveItem(getOrder(), from, target), scroller);
      }
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
}

