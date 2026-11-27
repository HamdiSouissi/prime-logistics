// Animations sobrement centralisées : uniquement transform/opacity, jamais au détriment de l'usage.

export function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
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
