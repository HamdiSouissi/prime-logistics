// Fenêtre centrée « Heure de départ » (chauffeur & bureau).
import { el } from './dom.js';
import { ouvrirPanneau } from './lg-panel.js';

const RE_HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
const RACCOURCIS = ['05:00', '05:30', '06:00'];

function formaterSaisieHeure(raw, estSuppression = false) {
  const texte = String(raw ?? '');
  if (!estSuppression) {
    const court = texte.trim().match(/^(\d):(\d{0,2})$/);
    if (court) return `0${court[1]}:${court[2]}`;
  }
  const digits = texte.replace(/\D/g, '').slice(0, 4);
  if (digits.length === 0) return '';
  if (estSuppression) {
    return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
  }
  if (digits.length === 1) {
    return Number(digits) >= 3 ? `0${digits}:` : digits;
  }
  if (digits.length === 2) {
    return `${digits}:`;
  }
  return `${digits.slice(0, 2)}:${digits.slice(2, 4)}`;
}

function normaliserHeureBlur(raw) {
  const s = String(raw ?? '').trim();
  if (s === '') return { valide: false, valeur: '' };
  const heureSeule = s.match(/^(\d{1,2}):?$/);
  if (heureSeule) {
    const h = Number(heureSeule[1]);
    if (h >= 0 && h <= 23) {
      return { valide: true, valeur: `${String(h).padStart(2, '0')}:00` };
    }
    return { valide: false, valeur: s };
  }
  const court = s.match(/^(\d):(\d{2})$/);
  if (court) {
    const h = Number(court[1]);
    const m = Number(court[2]);
    if (h >= 0 && h <= 9 && m >= 0 && m <= 59) {
      return { valide: true, valeur: `0${h}:${court[2]}` };
    }
    return { valide: false, valeur: s };
  }
  if (RE_HEURE.test(s)) {
    return { valide: true, valeur: s };
  }
  return { valide: false, valeur: s };
}

function decalerHeure(raw, deltaMin, defautMinutes = 300) {
  const norm = normaliserHeureBlur(raw);
  let total = defautMinutes;
  if (norm.valide && norm.valeur !== '') {
    const [hh, mm] = norm.valeur.split(':').map(Number);
    total = hh * 60 + mm;
  }
  const next = ((total + deltaMin) % 1440 + 1440) % 1440;
  const h = String(Math.floor(next / 60)).padStart(2, '0');
  const m = String(next % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function maintenantHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Ouvre la fenêtre centrée « Heure de départ » (340 px).
 * @param {{
 *   titre?: string,
 *   valeur?: string,
 *   calculerFinPrevue?: ((hhmm: string) => string|null)|null,
 *   aide?: string,
 *   onValider?: (hhmm: string) => void|Promise<void>,
 * }} options
 */
export function ouvrirHeureDepart({
  titre = 'Heure de départ',
  valeur = '05:00',
  calculerFinPrevue = null,
  aide = '',
  onValider,
} = {}) {
  const valeurInitiale = RE_HEURE.test(String(valeur ?? '')) ? String(valeur) : '05:00';
  let input = null;
  let hintNode = null;
  let erreurNode = null;
  let pastilleMaintenantActive = false;
  const pastillesFixes = new Map();
  let btnMaintenant = null;

  const lireValide = () => {
    const val = String(input?.value ?? '').trim();
    return RE_HEURE.test(val) ? val : null;
  };

  const majInterface = (api) => {
    const heureValide = lireValide();
    const valeurCourante = String(input?.value ?? '').trim();
    api?.majAction({ desactive: !heureValide });

    if (btnMaintenant) {
      btnMaintenant.classList.toggle('is-active', pastilleMaintenantActive);
      btnMaintenant.setAttribute('aria-pressed', String(pastilleMaintenantActive));
    }
    for (const [heure, btn] of pastillesFixes.entries()) {
      const actif = !pastilleMaintenantActive && valeurCourante === heure;
      btn.classList.toggle('is-active', actif);
      btn.setAttribute('aria-pressed', String(actif));
    }

    if (hintNode) {
      let texteAide = aide;
      if (typeof calculerFinPrevue === 'function' && heureValide) {
        const fin = calculerFinPrevue(heureValide);
        if (fin) texteAide = fin;
      }
      hintNode.textContent = texteAide;
      hintNode.hidden = !texteAide;
    }
  };

  const validerEtFermer = async (api) => {
    const norm = normaliserHeureBlur(input?.value);
    if (!norm.valide) {
      if (erreurNode) {
        erreurNode.textContent = 'Choisissez une heure valide (ex. 05:30).';
        erreurNode.hidden = false;
      }
      input?.classList.add('is-invalid');
      input?.focus();
      return;
    }
    input.value = norm.valeur;
    input.classList.remove('is-invalid');
    if (erreurNode) erreurNode.hidden = true;
    await onValider?.(norm.valeur);
    api.fermer();
  };

  ouvrirPanneau({
    titre,
    largeur: 340,
    action: {
      libelle: 'Valider',
      role: 'default',
      onClick: (api) => validerEtFermer(api),
    },
    construire(corps, api) {
      input = el('input', {
        className: 'lg-depart__input',
        attrs: {
          type: 'text',
          inputmode: 'numeric',
          maxlength: '5',
          autocomplete: 'off',
          placeholder: '05:00',
          value: valeurInitiale,
          'aria-label': 'Heure de départ (HH:MM)',
        },
      });

      const appliquerHeure = (hhmm, { depuisMaintenant = false } = {}) => {
        pastilleMaintenantActive = depuisMaintenant;
        input.value = hhmm;
        input.classList.remove('is-invalid');
        if (erreurNode) erreurNode.hidden = true;
        majInterface(api);
      };

      input.addEventListener('input', (event) => {
        pastilleMaintenantActive = false;
        const estSuppression = Boolean(event?.inputType?.startsWith('delete'));
        input.value = formaterSaisieHeure(input.value, estSuppression);
        input.classList.remove('is-invalid');
        if (erreurNode) erreurNode.hidden = true;
        majInterface(api);
      });

      input.addEventListener('blur', () => {
        const norm = normaliserHeureBlur(input.value);
        if (norm.valide) {
          input.value = norm.valeur;
          input.classList.remove('is-invalid');
          if (erreurNode) erreurNode.hidden = true;
        }
        majInterface(api);
      });

      input.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          const pas = event.shiftKey ? 60 : 15;
          const delta = event.key === 'ArrowUp' ? pas : -pas;
          appliquerHeure(decalerHeure(input.value, delta, 300));
          return;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          void validerEtFermer(api);
        }
      });

      btnMaintenant = el('button', {
        className: 'lg-depart__pill',
        attrs: { type: 'button', 'aria-pressed': 'false' },
        text: 'Maintenant',
        on: {
          click: () => appliquerHeure(maintenantHHMM(), { depuisMaintenant: true }),
        },
      });

      const pillsRow = el('div', {
        className: 'lg-depart__pills',
        attrs: { role: 'group', 'aria-label': 'Raccourcis d’heure de départ' },
      }, [
        btnMaintenant,
        ...RACCOURCIS.map((heure) => {
          const btn = el('button', {
            className: 'lg-depart__pill',
            attrs: { type: 'button', 'aria-pressed': 'false' },
            text: heure,
            on: { click: () => appliquerHeure(heure) },
          });
          pastillesFixes.set(heure, btn);
          return btn;
        }),
      ]);

      hintNode = el('p', { className: 'lg-depart__hint' });
      erreurNode = el('p', { className: 'lg-panel__error', attrs: { role: 'alert' } });
      erreurNode.hidden = true;

      corps.append(
        el('div', { className: 'lg-depart' }, [
          input,
          pillsRow,
          hintNode,
          erreurNode,
        ]),
      );

      majInterface(api);
      window.setTimeout(() => {
        input?.focus({ preventScroll: true });
        input?.select();
      }, 40);
    },
  });
}
