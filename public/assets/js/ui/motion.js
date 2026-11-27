// Animations sobrement centralisées : uniquement transform/opacity, jamais au détriment de l'usage.

export function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

/** Retour haptique très court sur les actions principales, sans erreur si l'API manque. */
export function haptic() {
  try {
    navigator.vibrate?.(10);
  } catch {
    // Certains navigateurs refusent la vibration : le retour visuel suffit.
  }
}

/** Applique une classe d'animation le temps d'un appui, puis la retire. */
export function playIconFeedback(button, className, duration) {
  if (!button) return Promise.resolve();
  button.classList.add(className);
  const delay = prefersReducedMotion() ? 80 : duration;
  return wait(delay).then(() => button.classList.remove(className));
}

/**
 * Retour visuel immédiat sur les boutons : haptic sur les actions principales,
 * onde discrète depuis le point de contact sur les boutons pleins.
 */
export function installButtonFeedback() {
  document.addEventListener('pointerdown', (event) => {
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    if (!button || button.disabled) return;

    const label = `${button.getAttribute('aria-label') ?? ''} ${button.textContent ?? ''}`;
    if (/planifier|ajouter|supprimer|actualiser/i.test(label)) haptic();

    if (!button.classList.contains('btn--primary') || prefersReducedMotion()) return;

    const rect = button.getBoundingClientRect();
    button.style.setProperty('--ripple-x', `${event.clientX - rect.left}px`);
    button.style.setProperty('--ripple-y', `${event.clientY - rect.top}px`);
    button.classList.remove('btn--rippling');
    void button.offsetWidth; // Redémarre l'animation si l'appui suivant est rapide.
    button.classList.add('btn--rippling');
    window.setTimeout(() => button.classList.remove('btn--rippling'), 450);
  });
}

/** Compteurs des statistiques de tournée : 0 → valeur en 600 ms. */
export function animateCounters(root) {
  if (!root || prefersReducedMotion()) return;

  root.querySelectorAll('.stat-value').forEach((node) => {
    const match = /^(\D*)(\d+(?:[.,]\d+)?)(\D*)$/.exec(node.textContent.trim());
    if (!match) return;

    const [, prefix, rawValue, suffix] = match;
    const separator = rawValue.includes(',') ? ',' : '.';
    const decimals = rawValue.includes(separator) ? rawValue.split(separator)[1].length : 0;
    const target = Number(rawValue.replace(',', '.'));
    if (!Number.isFinite(target)) return;

    const startedAt = performance.now();
    const step = (now) => {
      const progress = Math.min(1, (now - startedAt) / 600);
      const eased = 1 - (1 - progress) ** 3;
      const value = (target * eased).toFixed(decimals).replace('.', separator);
      node.textContent = prefix + value + suffix;
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

/** Décalage en cascade des lignes d'adresse nouvellement affichées. */
export function markCascade(list) {
  if (!list || prefersReducedMotion()) return;
  list.querySelectorAll('li').forEach((row, index) => {
    row.classList.add('row-enter');
    row.style.animationDelay = `${index * 40}ms`;
  });
}

/** Sortie d'une ligne : glissement vers la gauche puis repli avant suppression. */
export async function animateRemoval(node) {
  if (!node || prefersReducedMotion()) return;
  node.classList.add('row-leave');
  await wait(220);
}
