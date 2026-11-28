// Fermeture des superpositions : interaction coupée immédiatement, retrait au
// transitionend ou, si l'animation est interrompue, après un délai de secours.

const LEAVE_SELECTOR = '.dialog-backdrop, .action-backdrop, .action-sheet';
const LEAVE_FALLBACK_MS = 400;

/** Retire le contenu d'une superposition sans jamais laisser de couche invisible active. */
export function closeOverlay(root, finalize) {
  const layers = root ? [...root.querySelectorAll(LEAVE_SELECTOR)] : [];
  if (layers.length === 0) {
    finalize();
    return;
  }

  let done = false;
  let timer = 0;

  const finish = () => {
    if (done) return;
    done = true;
    window.clearTimeout(timer);
    for (const layer of layers) layer.removeEventListener('transitionend', onTransitionEnd);
    finalize();
  };

  const onTransitionEnd = (event) => {
    if (event.propertyName === 'opacity') finish();
  };

  for (const layer of layers) layer.addEventListener('transitionend', onTransitionEnd);
  for (const layer of layers) layer.classList.add('is-leaving');
  timer = window.setTimeout(finish, LEAVE_FALLBACK_MS);
}
