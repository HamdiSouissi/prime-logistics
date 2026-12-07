// LOT 3 — Tests format 24 h (affichage + saisie).
// Exécution : node tests/heure-24h.test.mjs
import { formatHeure24 } from '../public/assets/js/ui/format.js';
import {
  creerChampHeure,
  formaterSaisieHeure24,
  normaliserHeure24,
  validerHeure24,
} from '../public/assets/js/ui/heure-24h.js';

let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) {
    failures += 1;
    console.log(`ÉCHEC ${label}${detail ? ` — ${detail}` : ''}`);
    return;
  }
  console.log(`OK ${label}`);
}

// Simuler un environnement en-US.
const prevLang = Object.getOwnPropertyDescriptor(globalThis.navigator ?? {}, 'language');
try {
  if (globalThis.navigator) {
    Object.defineProperty(globalThis.navigator, 'language', { value: 'en-US', configurable: true });
  }
} catch {
  // navigator en lecture seule selon la version de Node.
}

// 1. formatHeure24 en fuseau Europe/Paris (+01:00 en décembre / +02:00 en juillet), jamais AM/PM.
const dMatin = new Date('2026-12-07T04:30:00Z'); // 05:30 Europe/Paris
const dAprem = new Date('2026-12-07T16:45:00Z'); // 17:45 Europe/Paris
const dMinuit = new Date('2026-12-07T23:00:00Z'); // 00:00 Europe/Paris
check('formatHeure24(05:30 Paris) = « 05:30 »', formatHeure24(dMatin) === '05:30', formatHeure24(dMatin));
check('formatHeure24(17:45 Paris) = « 17:45 »', formatHeure24(dAprem) === '17:45', formatHeure24(dAprem));
check('formatHeure24(00:00 Paris) = « 00:00 »', formatHeure24(dMinuit) === '00:00', formatHeure24(dMinuit));

// 2. Fonctions pures de saisie 24 h.
check('formaterSaisieHeure24("0530") = "05:30"', formaterSaisieHeure24('0530') === '05:30', formaterSaisieHeure24('0530'));
check('validerHeure24("25:00") = false', validerHeure24('25:00') === false);
check('validerHeure24("23:59") = true', validerHeure24('23:59') === true);
check('normaliserHeure24("25:00").valide = false', normaliserHeure24('25:00').valide === false);

// 3. Test comportemental du composant creerChampHeure avec un mini DOM stub.
function installDomStub() {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      const attrs = {};
      const classes = new Set();
      const listeners = new Map();
      return {
        tagName: tag.toUpperCase(),
        type: 'text',
        value: '',
        className: '',
        inputMode: '',
        maxLength: 5,
        autocomplete: '',
        placeholder: '',
        id: '',
        classList: {
          add: (...names) => names.forEach((n) => classes.add(n)),
          remove: (...names) => names.forEach((n) => classes.delete(n)),
          contains: (n) => classes.has(n),
        },
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => attrs[k] ?? null,
        addEventListener: (ev, fn) => {
          const arr = listeners.get(ev) ?? [];
          arr.push(fn);
          listeners.set(ev, arr);
        },
        dispatch(ev, detail = {}) {
          for (const fn of listeners.get(ev) ?? []) fn(detail);
        },
      };
    },
  };
  return () => { globalThis.document = prevDoc; };
}

const restoreDom = installDomStub();
try {
  let dernierChange = null;
  const champ = creerChampHeure({
    valeur: '06:00',
    onChange: (v) => { dernierChange = v; },
  });
  check('champ : valeur initiale « 06:00 »', champ.value === '06:00', champ.value);

  // Saisie "0530" -> "05:30"
  champ.value = '0530';
  champ.dispatch('input', { inputType: 'insertText' });
  check('champ : saisie "0530" transformée en "05:30"', champ.value === '05:30', champ.value);
  champ.dispatch('change', {});
  check('champ : change valide "05:30"', dernierChange === '05:30', String(dernierChange));

  // Saisie invalide "25:00" -> retour à "05:30" + is-invalid
  champ.value = '25:00';
  champ.dispatch('blur', {});
  check('champ : "25:00" refusé → retour à "05:30"', champ.value === '05:30', champ.value);
  check('champ : "25:00" ajoute classe is-invalid', champ.classList.contains('is-invalid') === true);
} finally {
  restoreDom();
  if (prevLang && globalThis.navigator) {
    try { Object.defineProperty(globalThis.navigator, 'language', prevLang); } catch {}
  }
}

console.log(`\n${checks} contrôles, ${failures} échec(s)`);
process.exit(failures > 0 ? 1 : 0);
