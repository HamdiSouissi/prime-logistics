import { el, icon } from './dom.js';

let activeTimer = null;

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

/** Affiche un message discret avec une action facultative « Annuler ». */
export function showToast(message, options = {}) {
  const root = document.getElementById('toast-root');
  if (!root) return;

  root.replaceChildren();
  if (activeTimer !== null) clearTimeout(activeTimer);

  const actionLabel = options.actionLabel ?? null;
  const separator = options.separator ?? '';
  const onAction = options.onAction ?? null;
  const duration = options.duration ?? 5000;

  const toast = el('div', { className: 'toast', attrs: { role: 'status' } }, [
    el('span', { text: message }),
  ]);

  if (actionLabel && typeof onAction === 'function') {
    if (separator !== '') toast.append(document.createTextNode(' ' + separator + ' '));
    toast.append(el('button', {
      type: 'button',
      text: actionLabel,
      on: {
        click: () => {
          root.replaceChildren();
          if (activeTimer !== null) clearTimeout(activeTimer);
          onAction();
        },
      },
    }));
  }

  root.append(toast);
  activeTimer = setTimeout(() => root.replaceChildren(), duration);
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
