import { el, icon } from './dom.js';
import { show } from './island.js';

/** Copie un texte avec un retour utilisateur, quel que soit le navigateur. */
export async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value);
    showToast('Lien copié');
    return true;
  } catch {
    showToast('Copie du lien impossible');
    return false;
  }
}

/**
 * Compatibilité avec les écrans existants : tous les messages passent désormais
 * par la capsule haute, y compris les actions « Annuler » à 5 secondes.
 */
export function showToast(title, options = {}) {
  return show({
    title,
    detail: options.detail ?? '',
    action: options.actionLabel ?? null,
    onAction: options.onAction ?? null,
    // 5 s pour « Annuler », 4 s pour une simple information (raccourcis si d'autres attendent).
    duration: options.duration ?? (options.actionLabel ? 5000 : 4000),
    tone: options.tone ?? 'info',
  });
}

/** Icône de statut réutilisable par les écrans. */
export function statusIcon(kind) {
  const name = kind === 'ok' ? 'check'
    : kind === 'warn' ? 'warning'
      : kind === 'search' ? 'search' : 'cross';
  const holder = el('span', { className: `status-icon status-icon--${kind}` });
  holder.append(icon(name, 16));
  return holder;
}
