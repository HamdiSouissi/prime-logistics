// Saisie d'heure 24 h unique (HH:MM) : masque numérique, validation 00:00–23:59, retour à la dernière valeur valide.

const RE_HEURE_24 = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Indique si la chaîne est une heure 24 h valide au format HH:MM. */
export function validerHeure24(texte) {
  return RE_HEURE_24.test(String(texte ?? '').trim());
}

/** Formate la saisie brute en ajoutant automatiquement « : » après 2 chiffres. */
export function formaterSaisieHeure24(raw, estSuppression = false) {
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

/** Normalise une heure saisie au moment de la validation (ex. « 5 » → « 05:00 », « 0530 » → « 05:30 »). */
export function normaliserHeure24(raw) {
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

  const quatreChiffres = s.match(/^(\d{4})$/);
  if (quatreChiffres) {
    const cand = `${s.slice(0, 2)}:${s.slice(2, 4)}`;
    if (RE_HEURE_24.test(cand)) return { valide: true, valeur: cand };
    return { valide: false, valeur: s };
  }

  if (RE_HEURE_24.test(s)) {
    return { valide: true, valeur: s };
  }
  return { valide: false, valeur: s };
}

/**
 * Crée un champ texte 24 h uniforme (remplace <input type="time">).
 * @param {object} [options]
 * @param {string} [options.valeur]
 * @param {(val: string) => void} [options.onChange]
 * @param {(val: string, valide: boolean) => void} [options.onInput]
 * @param {string} [options.id]
 * @param {string} [options.ariaLabel]
 * @param {string} [options.placeholder]
 * @param {boolean} [options.autoriserVide]
 * @param {string} [options.className]
 * @returns {HTMLInputElement}
 */
export function creerChampHeure({
  valeur = '',
  onChange = null,
  onInput = null,
  id = '',
  ariaLabel = 'Heure',
  placeholder = 'HH:MM',
  autoriserVide = false,
  className = 'pt-input pt-input--time num',
} = {}) {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = className;
  input.inputMode = 'numeric';
  input.maxLength = 5;
  input.autocomplete = 'off';
  input.placeholder = placeholder;
  input.setAttribute('aria-label', ariaLabel);
  if (id) input.id = id;

  const initiale = String(valeur ?? '').trim();
  const normInit = normaliserHeure24(initiale);
  let derniereValide = normInit.valide ? normInit.valeur : (autoriserVide ? '' : '');
  input.value = normInit.valide ? normInit.valeur : (autoriserVide ? '' : initiale);

  let errTimer = 0;
  const signalerInvalide = () => {
    input.classList.add('is-invalid');
    if (errTimer) globalThis.clearTimeout(errTimer);
    errTimer = globalThis.setTimeout(() => {
      errTimer = 0;
      input.classList.remove('is-invalid');
    }, 900);
  };

  const validerEtAppliquer = () => {
    const brut = input.value.trim();
    if (brut === '' && autoriserVide) {
      input.classList.remove('is-invalid');
      if (derniereValide !== '') {
        derniereValide = '';
        onChange?.('');
      }
      return;
    }
    const norm = normaliserHeure24(brut);
    if (norm.valide) {
      input.classList.remove('is-invalid');
      input.value = norm.valeur;
      if (derniereValide !== norm.valeur) {
        derniereValide = norm.valeur;
        onChange?.(norm.valeur);
      }
      return;
    }
    // Valeur invalide (ex. 25:00) : retour à la dernière valeur valide + rouge bref.
    input.value = derniereValide;
    signalerInvalide();
    onInput?.(derniereValide, validerHeure24(derniereValide) || (autoriserVide && derniereValide === ''));
  };

  input.addEventListener('input', (event) => {
    const estSuppression = event?.inputType === 'deleteContentBackward';
    const formate = formaterSaisieHeure24(input.value, estSuppression);
    if (input.value !== formate) input.value = formate;
    input.classList.remove('is-invalid');
    const ok = validerHeure24(input.value) || (autoriserVide && input.value === '');
    onInput?.(input.value, ok);
  });

  input.addEventListener('change', validerEtAppliquer);
  input.addEventListener('blur', validerEtAppliquer);

  return input;
}
