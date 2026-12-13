# Prime Logistics — V1.4 · Île de notifications unique (bureau admin / dispatcher, ordinateur)

Tu travailles dans `C:\laragon\www\prime-logistics-v1.1`, branche `v1.4`. Lis d'abord `AGENTS.md` et respecte toutes ses règles.

Règles de ce lot (obligatoires) :
- **Aucun test** : tu n'écris, ne modifies et ne lances aucun test (phase de tests à la fin de la version).
- **Aucun `git push`**. Un seul commit à la fin : `V1.4 — île de notifications unique sur le bureau`.
- **Côté chauffeur : aucun changement visuel ni de comportement.** La capsule chauffeur `ui/island.js` reste identique sur téléphone.
- **Admin / dispatcher sur mobile (écran < 1024 px de large ou < 600 px de haut) : aucun changement.** L'île ne s'applique qu'à l'ordinateur.
- **N'invente rien** : ni texte, ni couleur, ni taille, ni durée, ni animation, ni comportement qui ne sont pas écrits ici. Le code fourni dans ce document se recopie **tel quel**. En cas de doute, arrête-toi et pose UNE question courte.
- Version des fichiers servis +1 : `$assetVersion` dans `public/index.php` ET `ASSET_VERSION` dans `public/sw.js` passent de `v154` à `v155` (si la valeur actuelle est différente, ajoute simplement +1 et garde les deux identiques).

---

## 0. Ce qu'on construit (lis tout avant de coder)

Sur ordinateur, pour l'admin et le dispatcher, **toutes les popups de notification sont remplacées par UNE SEULE « île »** : une capsule en verre clair (Liquid Glass transparent), **centrée horizontalement, posée à 5 px du haut de l'écran, au milieu de la barre de menus** (barre de 32 px), qui déborde vers le bas.

- Elle **naît de la barre de menus** : petite pilule invisible 150 × 28 px qui s'étire jusqu'à sa taille avec un léger rebond (ressort).
- D'un message au suivant, elle **ne se referme pas** : le texte s'efface, la capsule change de taille avec le même ressort, le nouveau texte apparaît.
- En partant, le texte s'efface puis la capsule **rétrécit et remonte dans la barre de menus**.
- Il n'y a **jamais plus d'une île** à l'écran, et plus aucune notification en haut à droite ni au centre.

### Ce que l'île remplace (sur ordinateur uniquement)
| Avant | Fichier | Après |
|---|---|---|
| Carte de notification en haut à droite `notifierBureau()` | `liquid-glass.js` | île |
| Toasts `showToast()` et capsule `show()` envoyés vers le bureau (`versBureau`) | `ui/toast.js`, `ui/island.js` | île |
| Capsule d'activité centrée `afficherCapsuleActivite()` | `ui/lg-activity.js` | île (variante Chargement) |
| Alertes centrées **simples** `ouvrirAlerte()` (sans `corps`, 1 ou 2 boutons) | `ui/lg-alert.js` | île (variante Confirmation) |
| Dialogue `confirmDialog()` | `ui/dialog.js` | île (variante Confirmation) |
| *(nouveau)* Événements en direct : échec de livraison, retard, tournée terminée | `menubar.js` | île (variante Événement) |

### Ce qui NE change PAS
- `ouvrirAlerte()` **avec** un `corps` (ex. renommer une tournée libre, listes de `tourtype.js`, erreurs de `planning.js`) ou **avec 3 boutons ou plus** : alerte centrée actuelle, inchangée.
- `ouvrirAlerteConflitHoraire()` (`ui/conflit-horaire.js`, avec sa mini-frise) : inchangée.
- Les fenêtres, feuilles, menus et panneaux de la barre de menus, dont le panneau « Notifications » de la cloche (liste) : inchangés.
- Le mode chauffeur et le mode mobile admin/dispatcher : inchangés.

---

## 1. Les 7 variantes (tailles et durées exactes)

| Variante (`type`) | Largeur × hauteur | Durée seule | Contenu, de gauche à droite |
|---|---|---|---|
| `info` | 380 × 56 | 2 600 ms | icône ronde bleue « i » · titre (+ détail) · bouton × |
| `succes` | 340 × 56 | 2 200 ms | icône ronde verte coche · titre (+ détail) · bouton × |
| `erreur` | 430 × 56, **64 si détail** | 4 500 ms | icône ronde rouge « ! » · titre (+ détail) · bouton × |
| `action` | 440 × 56 | 5 000 ms | icône du ton · titre (+ détail) · anneau de compte à rebours orange · bouton texte bleu (ex. « Annuler ») ; si durée = 0 : pas d'anneau, et bouton × en plus |
| `chargement` | 340 × 56 | jusqu'à la fin | icône ronde gris foncé avec arc blanc qui tourne · titre (+ détail) · rien à droite |
| `evenement` | 480 × 72 | 6 000 ms | carré arrondi 34 px à la couleur de la tournée avec son code (« T2 ») · titre + détail · « il y a 1 min » · bouton bleu plein « Voir » |
| `confirmation` | 440 × hauteur du contenu (≈ 184) | jusqu'au choix | colonne centrée : icône d'alerte 44 px · titre · message · 2 boutons pleine largeur |

Couleurs des icônes rondes (34 px, symbole blanc) : info `#0A84FF`, succès `#30D158`, erreur `#FF453A`, neutre `#8E8E93` (corbeille), chargement `#3A3A3C`.

---

## 2. Créer `public/assets/css/ile-bureau.css` (recopier tel quel)

```css
/* Île de notifications — bureau (admin / dispatcher, ordinateur). Design validé le 13/12/2026. */
#ile-bureau-root {
  position: fixed;
  top: 5px;
  left: 50%;
  width: 0;
  height: 0;
  z-index: 1200;
  pointer-events: none;
}

.ile {
  position: absolute;
  top: 0;
  left: 0;
  box-sizing: border-box;
  width: 380px;
  height: 56px;
  border-radius: 28px;
  overflow: hidden;
  pointer-events: auto;
  color: #1D1D1F;
  font-family: inherit;
  transform-origin: 50% 0;
  transform: translateX(-50%) translateY(0) scale(1);
  opacity: 1;
  background: linear-gradient(135deg, rgba(255, 255, 255, .34), rgba(255, 255, 255, .10) 55%, rgba(255, 255, 255, .22));
  -webkit-backdrop-filter: blur(7px) saturate(190%) brightness(1.08);
  backdrop-filter: blur(7px) saturate(190%) brightness(1.08);
  box-shadow:
    inset 1.5px 1.5px 1px rgba(255, 255, 255, .95),
    inset -1px -1px 1px rgba(255, 255, 255, .45),
    inset 0 0 22px rgba(255, 255, 255, .35),
    0 0 0 .5px rgba(0, 0, 0, .12),
    0 16px 40px rgba(0, 0, 0, .16),
    0 2px 6px rgba(0, 0, 0, .08);
  transition:
    width .56s cubic-bezier(.32, 1.32, .42, 1),
    height .56s cubic-bezier(.32, 1.32, .42, 1),
    border-radius .5s cubic-bezier(.32, 1.32, .42, 1),
    transform .52s cubic-bezier(.32, 1.32, .42, 1),
    opacity .18s ease;
}

/* Pilule de départ / d'arrivée, cachée dans la barre de menus. */
.ile.is-ferme {
  width: 150px !important;
  height: 28px !important;
  border-radius: 14px !important;
  opacity: 0;
  transform: translateX(-50%) translateY(-14px) scale(.55, .6);
  pointer-events: none;
}

/* Disparition : rétrécit en accélérant et remonte. */
.ile.is-sortie {
  transition:
    width .34s cubic-bezier(.55, 0, .7, .2),
    height .34s cubic-bezier(.55, 0, .7, .2),
    border-radius .3s ease,
    transform .34s cubic-bezier(.55, 0, .7, .2),
    opacity .26s ease .08s;
}

.ile.is-survol:not(.ile--confirmation) {
  transform: translateX(-50%) translateY(0) scale(1.03);
}

.ile__contenu {
  position: absolute;
  top: 0;
  left: 0;
  box-sizing: border-box;
  height: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 10px 0 12px;
  opacity: 1;
  filter: blur(0);
  transform: scale(1);
  transition: opacity .26s ease, filter .26s ease, transform .3s cubic-bezier(.3, 1.3, .5, 1);
}

.ile__contenu.is-cache {
  opacity: 0;
  filter: blur(6px);
  transform: scale(.96);
  transition-duration: .12s, .12s, .12s;
}

.ile__icone {
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: 17px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 13px;
  font-weight: 700;
}
.ile__icone--info { background: #0A84FF; }
.ile__icone--succes { background: #30D158; }
.ile__icone--erreur { background: #FF453A; }
.ile__icone--neutre { background: #8E8E93; }
.ile__icone--chargement { background: #3A3A3C; }
.ile__icone--tournee { border-radius: 9px; } /* fond = couleur de la tournée, en style en ligne */

.ile__textes {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ile__titre {
  font-size: 14px;
  font-weight: 600;
  color: #1D1D1F;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ile__detail {
  font-size: 12.5px;
  color: #5E5E63;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ile__heure {
  flex: none;
  font-size: 12px;
  color: #6E6E73;
  font-variant-numeric: tabular-nums;
}

.ile__btn {
  flex: none;
  height: 30px;
  padding: 0 14px;
  border: 0;
  border-radius: 15px;
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  background: rgba(0, 0, 0, .06);
  color: #1D1D1F;
  transition: transform .2s cubic-bezier(.3, 1.4, .5, 1), background .2s ease;
}
.ile__btn:hover { background: rgba(0, 0, 0, .10); }
.ile__btn:active { transform: scale(.94); }
.ile__btn--lien { color: #0A84FF; }
.ile__btn--bleu { background: #0A84FF; color: #fff; }
.ile__btn--bleu:hover { background: #0077ED; }
.ile__btn--rouge { background: #FF453A; color: #fff; }
.ile__btn--rouge:hover { background: #F0362B; }

.ile__fermer {
  flex: none;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 13px;
  background: rgba(0, 0, 0, .06);
  color: #6E6E73;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.ile__fermer:hover { background: rgba(0, 0, 0, .10); }
.ile__btn:focus-visible,
.ile__fermer:focus-visible {
  outline: 2px solid #0A84FF;
  outline-offset: 2px;
}

.ile__anneau {
  flex: none;
  width: 26px;
  height: 26px;
  transform: rotate(-90deg);
}
.ile__anneau-piste { stroke: rgba(0, 0, 0, .10); }
.ile__anneau-reste { stroke: #FF9F0A; stroke-linecap: round; }
.ile.is-survol .ile__anneau-reste { animation-play-state: paused; }

@keyframes ile-anneau { from { stroke-dashoffset: 0; } to { stroke-dashoffset: 69.12; } }
@keyframes ile-tourne { to { transform: rotate(360deg); } }
.ile__spinner { animation: ile-tourne .9s linear infinite; }

/* Confirmation */
.ile--confirmation { border-radius: 30px; }
.ile__contenu--confirmation {
  height: auto;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  padding: 18px 18px 16px;
  text-align: center;
}
.ile__contenu--confirmation .tt-alert__icon { flex: none; margin: 0; }
.ile__conf-titre {
  margin: 4px 0 0;
  font-size: 15px;
  font-weight: 700;
  color: #1D1D1F;
}
.ile__conf-message {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.4;
  color: #5E5E63;
}
.ile__conf-actions {
  display: flex;
  gap: 8px;
  width: 100%;
  margin-top: 8px;
}
.ile__conf-actions .ile__btn {
  flex: 1;
  height: 34px;
  border-radius: 17px;
}

/* Pastille « +N » : messages en attente, à 8 px à droite de l'île. */
.ile-plus {
  position: absolute;
  top: 16px;
  height: 24px;
  padding: 0 9px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  font-size: 12px;
  font-weight: 600;
  color: #1D1D1F;
  white-space: nowrap;
  pointer-events: none;
  background: rgba(255, 255, 255, .7);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  backdrop-filter: blur(20px) saturate(180%);
  box-shadow: 0 0 0 .5px rgba(0, 0, 0, .08), 0 4px 12px rgba(0, 0, 0, .12);
}
.ile-plus[hidden] { display: none; }

/* Léger voile sous une confirmation. */
.ile-voile {
  position: fixed;
  inset: 0;
  z-index: 1190;
  background: rgba(0, 0, 0, .10);
  opacity: 0;
  pointer-events: none;
  transition: opacity .3s ease;
}
.ile-voile.is-visible {
  opacity: 1;
  pointer-events: auto;
}

@media (prefers-reduced-motion: reduce) {
  .ile,
  .ile.is-sortie,
  .ile__contenu,
  .ile-voile { transition: opacity .15s ease !important; }
  .ile.is-ferme { transform: translateX(-50%); }
  .ile.is-survol:not(.ile--confirmation) { transform: translateX(-50%); }
  .ile__contenu.is-cache { filter: none; transform: none; }
  .ile__spinner { animation-duration: 1.8s; }
}
```

Branche le fichier :
- `public/index.php` : juste après la ligne `<link rel="stylesheet" href="assets/css/menubar.css?v=...">`, ajoute la même ligne pour `assets/css/ile-bureau.css`.
- `public/sw.js` : dans `SHELL_ASSETS`, juste après `'/assets/css/menubar.css',`, ajoute `'/assets/css/ile-bureau.css',` puis, à côté des autres modules `ui/`, `'/assets/js/ui/ile-bureau.js',` (même format que les entrées voisines).

---

## 3. Créer `public/assets/js/ui/ile-bureau.js` (recopier tel quel)

```js
// Île de notifications du bureau (admin / dispatcher, ordinateur) — design validé le 13/12/2026.
// Une seule capsule de verre clair, centrée dans la barre de menus, remplace sur ordinateur :
// notifierBureau(), les toasts / show() envoyés au bureau, afficherCapsuleActivite(),
// les alertes simples ouvrirAlerte() (sans corps, 1 ou 2 boutons) et confirmDialog().
import { el } from './dom.js';
import { creerIconeAlerte } from './lg-alert.js';

const DESKTOP_QUERY = '(min-width: 1024px) and (min-height: 600px)';

const VARIANTES = {
  info: { largeur: 380, hauteur: 56, duree: 2600 },
  succes: { largeur: 340, hauteur: 56, duree: 2200 },
  erreur: { largeur: 430, hauteur: 56, duree: 4500 },
  action: { largeur: 440, hauteur: 56, duree: 5000 },
  chargement: { largeur: 340, hauteur: 56, duree: 0 },
  evenement: { largeur: 480, hauteur: 72, duree: 6000 },
  confirmation: { largeur: 440, hauteur: 184, duree: 0 },
};

const DUREE_EN_FILE = 1400;
const DUREE_EN_FILE_ACTION = 2600;
const DUREE_REPRISE_SURVOL = 1500;
const MIN_VISIBLE = 900;
const CEDE_PLACE = 250;
const PERIME_APRES = 10000;
const APPARITION_TEXTE = 140;
const ECHANGE = 150;
const SORTIE_TEXTE = 110;
const SORTIE = 340;
const GLISSER_FERMER = 24;

const SVG = {
  info: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" aria-hidden="true"><path d="M12 11v6M12 7h.01"/></svg>',
  succes: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  erreur: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" aria-hidden="true"><path d="M12 6v8M12 18h.01"/></svg>',
  neutre: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6.5 7l1 12.5h9L17.5 7"/></svg>',
  chargement: '<svg class="ile__spinner" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 3a9 9 0 1 1-9 9"/></svg>',
  fermer: '<svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8"/></svg>',
};

let racine = null;
let ile = null;
let plus = null;
let voile = null;
let actif = null; // { item, contenu, enEchange }
let file = [];
let minuteur = 0;
let minuteurSortie = 0;
let fermeture = false;
let survol = false;
let compteur = 0;

/** L'île remplace les popups : admin ou dispatcher, sur un écran d'ordinateur. */
export function ileBureauActive() {
  return Boolean(document.body?.classList.contains('role-bureau'))
    && Boolean(window.matchMedia?.(DESKTOP_QUERY).matches);
}

function mouvementReduit() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function attente(ms) {
  return new Promise((resolve) => { window.setTimeout(resolve, ms); });
}

function noeuds(valeur) {
  if (valeur === null || valeur === undefined) return [];
  if (Array.isArray(valeur)) return valeur.filter((n) => n !== null && n !== undefined && n !== false);
  if (typeof valeur === 'string' || typeof valeur === 'number') return [document.createTextNode(String(valeur))];
  return [valeur];
}

function monter() {
  if (racine?.isConnected) return;
  racine = el('div', { attrs: { id: 'ile-bureau-root' } });
  ile = el('div', { className: 'ile is-ferme' });
  plus = el('span', { className: 'ile-plus', attrs: { 'aria-hidden': 'true', hidden: true } });
  voile = el('div', { className: 'ile-voile', attrs: { 'aria-hidden': 'true' } });
  racine.append(ile, plus);
  document.body.append(voile, racine);

  ile.addEventListener('mouseenter', () => {
    survol = true;
    ile.classList.add('is-survol');
    arreterMinuteur();
    if (actif?.item) actif.item.resteAuSurvol = actif.item.duree - (Date.now() - actif.item.afficheLe);
  });
  ile.addEventListener('mouseleave', () => {
    survol = false;
    ile.classList.remove('is-survol');
    if (!actif || actif.enEchange || fermeture || actif.item.duree <= 0) return;
    const item = actif.item;
    if (item.type === 'action') {
      const reste = Math.max(DUREE_REPRISE_SURVOL, item.resteAuSurvol ?? DUREE_REPRISE_SURVOL);
      item.afficheLe = Date.now() - (item.duree - reste);
      programmer();
      return;
    }
    minuteur = window.setTimeout(() => avancer(), DUREE_REPRISE_SURVOL);
  });
  attacherGlisser();
  document.addEventListener('keydown', surTouche, true);
}

function surTouche(event) {
  if (!actif || actif.enEchange || fermeture) return;
  const item = actif.item;
  if (event.key === 'Escape') {
    if (item.type === 'confirmation') {
      event.preventDefault();
      event.stopPropagation();
      item.annuler();
      return;
    }
    if (item.type === 'chargement') return;
    item.ferme = true;
    avancer(false);
    return;
  }
  if (event.key === 'Tab' && item.type === 'confirmation') {
    const boutons = [...ile.querySelectorAll('button')];
    if (boutons.length === 0) return;
    const i = boutons.indexOf(document.activeElement);
    event.preventDefault();
    const suivant = event.shiftKey ? (i <= 0 ? boutons.length - 1 : i - 1) : (i + 1) % boutons.length;
    boutons[suivant].focus();
  }
}

/** Glisser vers le haut = fermer ; simple clic hors bouton = onTap. */
function attacherGlisser() {
  let departY = null;
  let pointeur = null;
  ile.addEventListener('pointerdown', (event) => {
    if (event.target.closest('button') || actif?.item.type === 'confirmation') return;
    departY = event.clientY;
    pointeur = event.pointerId;
    ile.setPointerCapture?.(pointeur);
  });
  ile.addEventListener('pointermove', (event) => {
    if (departY === null || event.pointerId !== pointeur) return;
    ile.style.translate = `0 ${Math.min(0, event.clientY - departY)}px`;
  });
  const fin = (event) => {
    if (departY === null || event.pointerId !== pointeur) return;
    const dy = event.clientY - departY;
    departY = null;
    ile.style.translate = '';
    if (!actif || actif.enEchange || fermeture) return;
    const item = actif.item;
    if (dy < -GLISSER_FERMER && item.type !== 'chargement') {
      item.ferme = true;
      avancer(false);
    } else if (Math.abs(dy) < 6 && typeof item.onTap === 'function') {
      const rappel = item.onTap;
      item.ferme = true;
      avancer(false, true);
      rappel();
    }
  };
  ile.addEventListener('pointerup', fin);
  ile.addEventListener('pointercancel', fin);
}

function creerItem(o) {
  const type = VARIANTES[o.type] ? o.type : 'info';
  const tonParDefaut = { info: 'info', succes: 'succes', erreur: 'erreur', action: 'neutre', chargement: 'chargement', evenement: 'info', confirmation: 'info' };
  const action = o.action && o.action.libelle && typeof o.action.onClick === 'function' ? o.action : null;
  const fort = type === 'erreur' || type === 'confirmation' || (type === 'evenement' && o.important === true);
  return {
    type,
    ton: ['info', 'succes', 'erreur', 'neutre', 'chargement'].includes(o.ton) ? o.ton : tonParDefaut[type],
    titre: o.titre ?? '',
    detail: o.detail ? String(o.detail) : '',
    duree: Number.isFinite(o.duree) ? Math.max(0, o.duree) : VARIANTES[type].duree,
    action,
    tournee: o.tournee ?? null,
    heure: o.heure ? String(o.heure) : '',
    onTap: typeof o.onTap === 'function' ? o.onTap : null,
    onFermer: typeof o.onFermer === 'function' ? o.onFermer : null,
    quand: typeof o.quand === 'function' ? o.quand : null,
    role: fort ? 'alert' : 'status',
    // Confirmation uniquement :
    icone: o.icone ?? 'warning',
    message: o.message ?? null,
    boutons: Array.isArray(o.boutons) ? o.boutons : [],
    restaurerFocus: typeof o.restaurerFocus === 'function' ? o.restaurerFocus : null,
    annuler: () => {},
    focusAvant: null,
    creeLe: Date.now(),
    afficheLe: 0,
    ferme: false,
  };
}

function boutonFermer(item) {
  const bouton = el('button', {
    type: 'button',
    className: 'ile__fermer',
    attrs: { 'aria-label': 'Fermer la notification' },
    on: { click: () => { item.ferme = true; avancer(false); } },
  });
  bouton.innerHTML = SVG.fermer;
  return bouton;
}

function construireLigne(item) {
  const { largeur } = VARIANTES[item.type];
  let icone;
  if (item.type === 'evenement') {
    icone = el('span', {
      className: 'ile__icone ile__icone--tournee',
      style: { background: item.tournee?.couleur || '#0A84FF' },
      attrs: { 'aria-hidden': 'true' },
      text: item.tournee?.code || '',
    });
  } else {
    icone = el('span', { className: `ile__icone ile__icone--${item.ton}`, attrs: { 'aria-hidden': 'true' } });
    icone.innerHTML = SVG[item.ton] ?? SVG.info;
  }

  const textes = el('div', { className: 'ile__textes' }, [
    el('div', { className: 'ile__titre', text: item.titre }),
    item.detail ? el('div', { className: 'ile__detail', text: item.detail }) : null,
  ]);

  const droite = [];
  if (item.type === 'action' && item.action) {
    if (item.duree > 0) {
      const anneau = el('span', { attrs: { 'aria-hidden': 'true' }, style: { display: 'flex' } });
      anneau.innerHTML = `<svg class="ile__anneau" viewBox="0 0 26 26"><circle class="ile__anneau-piste" cx="13" cy="13" r="11" fill="none" stroke-width="2.5"/><circle class="ile__anneau-reste" cx="13" cy="13" r="11" fill="none" stroke-width="2.5" stroke-dasharray="69.12" style="animation: ile-anneau ${Number(item.duree)}ms linear forwards"/></svg>`;
      droite.push(anneau);
    }
    droite.push(el('button', {
      type: 'button',
      className: 'ile__btn ile__btn--lien',
      text: item.action.libelle,
      on: { click: () => { const rappel = item.action.onClick; item.ferme = true; avancer(false, true); rappel(); } },
    }));
    if (item.duree === 0) droite.push(boutonFermer(item));
  } else if (item.type === 'evenement') {
    if (item.heure) droite.push(el('span', { className: 'ile__heure', text: item.heure }));
    if (item.action) {
      droite.push(el('button', {
        type: 'button',
        className: 'ile__btn ile__btn--bleu',
        text: item.action.libelle,
        on: { click: () => { const rappel = item.action.onClick; item.ferme = true; avancer(false, true); rappel(); } },
      }));
    }
  } else if (item.type !== 'chargement') {
    droite.push(boutonFermer(item));
  }

  return el('div', { className: 'ile__contenu', style: { width: `${largeur}px` } }, [icone, textes, ...droite]);
}

function classeBoutonConfirmation(role) {
  if (role === 'destructive' || role === 'destructive-text') return 'ile__btn ile__btn--rouge';
  if (role === 'default' || role === 'system-bold' || role === 'system') return 'ile__btn ile__btn--bleu';
  return 'ile__btn';
}

function construireConfirmation(item) {
  const titreId = `ile-conf-titre-${++compteur}`;
  item.titreId = titreId;
  const boutons = item.boutons.map((cfg) => {
    const node = el('button', {
      type: 'button',
      className: classeBoutonConfirmation(cfg.role),
      text: cfg.libelle ?? '',
      attrs: cfg.ariaLabel ? { 'aria-label': cfg.ariaLabel } : {},
    });
    node.addEventListener('click', () => { void item.declencher(cfg, node); });
    return node;
  });
  const messageNoeuds = noeuds(item.message);
  return el('div', { className: 'ile__contenu ile__contenu--confirmation', style: { width: `${VARIANTES.confirmation.largeur}px` } }, [
    creerIconeAlerte(item.icone, 44),
    el('h2', { className: 'ile__conf-titre', attrs: { id: titreId } }, noeuds(item.titre)),
    messageNoeuds.length > 0 ? el('p', { className: 'ile__conf-message' }, messageNoeuds) : null,
    boutons.length > 0 ? el('div', { className: 'ile__conf-actions' }, boutons) : null,
  ]);
}

function construire(item) {
  return item.type === 'confirmation' ? construireConfirmation(item) : construireLigne(item);
}

function appliquerAria(item) {
  ile.removeAttribute('aria-modal');
  ile.removeAttribute('aria-labelledby');
  if (item.type === 'confirmation') {
    ile.setAttribute('role', 'alertdialog');
    ile.setAttribute('aria-modal', 'true');
    ile.setAttribute('aria-labelledby', item.titreId);
    ile.removeAttribute('aria-live');
    return;
  }
  ile.setAttribute('role', item.role);
  ile.setAttribute('aria-live', item.role === 'alert' ? 'assertive' : 'polite');
}

function appliquerTaille(item, contenu) {
  const v = VARIANTES[item.type];
  let hauteur = v.hauteur;
  if (item.type === 'erreur' && item.detail) hauteur = 64;
  if (item.type === 'confirmation') hauteur = Math.max(150, Math.ceil(contenu.offsetHeight));
  ile.style.width = `${v.largeur}px`;
  ile.style.height = `${hauteur}px`;
  ile.style.borderRadius = item.type === 'confirmation' ? '30px' : `${hauteur / 2}px`;
  ile.classList.toggle('ile--confirmation', item.type === 'confirmation');
  plus.style.left = `${v.largeur / 2 + 8}px`;
}

function majPlus() {
  if (!plus) return;
  const nombre = file.filter((it) => !it.ferme).length;
  plus.textContent = `+${nombre}`;
  plus.hidden = nombre === 0 || !actif || fermeture;
}

function majVoile() {
  voile?.classList.toggle('is-visible', Boolean(actif && !fermeture && actif.item.type === 'confirmation'));
}

function apresAffichage(item) {
  if (item.type !== 'confirmation') return;
  item.focusAvant = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const annuler = ile.querySelector('.ile__conf-actions .ile__btn:not(.ile__btn--rouge):not(.ile__btn--bleu)');
  (annuler ?? ile.querySelector('button'))?.focus({ preventScroll: true });
}

function restaurerFocus(item) {
  if (item.type !== 'confirmation') return;
  if (item.restaurerFocus) { item.restaurerFocus(); return; }
  if (item.focusAvant?.isConnected) item.focusAvant.focus({ preventScroll: true });
}

function arreterMinuteur() {
  if (minuteur) window.clearTimeout(minuteur);
  minuteur = 0;
}

function presenter(item) {
  monter();
  arreterMinuteur();
  if (minuteurSortie) window.clearTimeout(minuteurSortie);
  minuteurSortie = 0;
  fermeture = false;
  item.afficheLe = Date.now();
  const contenu = construire(item);
  contenu.classList.add('is-cache');
  ile.classList.remove('is-sortie');
  ile.classList.add('is-ferme');
  ile.replaceChildren(contenu);
  appliquerAria(item);
  void ile.offsetWidth;
  appliquerTaille(item, contenu);
  ile.classList.remove('is-ferme');
  actif = { item, contenu, enEchange: false };
  window.setTimeout(() => contenu.classList.remove('is-cache'), mouvementReduit() ? 0 : APPARITION_TEXTE);
  majVoile();
  majPlus();
  apresAffichage(item);
  programmer();
}

/** Remplace le contenu dans l'île déjà ouverte (pas de fermeture entre deux messages). */
function echanger(item) {
  arreterMinuteur();
  actif.contenu?.classList.add('is-cache');
  actif = { item, contenu: null, enEchange: true };
  window.setTimeout(() => {
    item.afficheLe = Date.now();
    const contenu = construire(item);
    contenu.classList.add('is-cache');
    ile.replaceChildren(contenu);
    appliquerAria(item);
    appliquerTaille(item, contenu);
    actif = { item, contenu, enEchange: false };
    void contenu.offsetWidth;
    contenu.classList.remove('is-cache');
    majVoile();
    majPlus();
    apresAffichage(item);
    programmer();
  }, mouvementReduit() ? 0 : ECHANGE);
}

function prochain() {
  const maintenant = Date.now();
  file = file.filter((it) => !it.ferme
    && !(['info', 'succes'].includes(it.type) && maintenant - it.creeLe > PERIME_APRES)
    && !(it.quand && !it.quand()));
  if (file.length === 0) return null;
  const iConfirmation = file.findIndex((it) => it.type === 'confirmation');
  return file.splice(iConfirmation >= 0 ? iConfirmation : 0, 1)[0];
}

/**
 * Passe au message suivant, ou referme l'île s'il n'y en a pas.
 * @param {boolean} remettre remet le message actuel (persistant) en fin de file
 * @param {boolean} sansOnFermer n'appelle pas onFermer (une action a été choisie)
 */
function avancer(remettre = false, sansOnFermer = false) {
  if (!actif || actif.enEchange || fermeture) return;
  arreterMinuteur();
  const courant = actif.item;
  if (remettre && !courant.ferme) {
    file.push(courant);
  } else {
    courant.ferme = true;
    if (!sansOnFermer) courant.onFermer?.();
  }
  restaurerFocus(courant);
  const suivant = prochain();
  if (suivant) {
    echanger(suivant);
    return;
  }
  refermer();
}

function refermer() {
  fermeture = true;
  actif?.contenu?.classList.add('is-cache');
  majVoile();
  majPlus();
  const fin = () => {
    ile.classList.remove('is-sortie');
    ile.replaceChildren();
    actif = null;
    fermeture = false;
    survol = false;
    ile.classList.remove('is-survol');
    majPlus();
    const tardif = prochain();
    if (tardif) presenter(tardif);
  };
  if (mouvementReduit()) {
    ile.classList.add('is-ferme');
    fin();
    return;
  }
  minuteurSortie = window.setTimeout(() => {
    ile.classList.add('is-sortie', 'is-ferme');
    minuteurSortie = window.setTimeout(() => { minuteurSortie = 0; fin(); }, SORTIE);
  }, SORTIE_TEXTE);
}

/** Programme la fin du message affiché (raccourcie quand d'autres attendent). */
function programmer() {
  arreterMinuteur();
  if (!actif || actif.enEchange || fermeture) return;
  const item = actif.item;
  majPlus();
  if (item.type === 'confirmation') return;
  const enAttente = file.filter((it) => !it.ferme);
  if (item.duree <= 0) {
    // Persistant (chargement, hors ligne…) : cède la place aux messages courts puis revient.
    if (enAttente.some((it) => it.duree > 0 || it.type === 'confirmation')) {
      minuteur = window.setTimeout(() => avancer(true), Math.max(0, CEDE_PLACE - (Date.now() - item.afficheLe)));
    }
    return;
  }
  if (survol) return;
  const ecoule = Date.now() - item.afficheLe;
  let reste = item.duree - ecoule;
  if (enAttente.length > 0) {
    const cible = item.type === 'action' ? DUREE_EN_FILE_ACTION : DUREE_EN_FILE;
    reste = Math.max(MIN_VISIBLE - ecoule, Math.min(item.duree, cible) - ecoule);
  }
  minuteur = window.setTimeout(() => avancer(false), Math.max(0, reste));
}

function memeMessage(a, b) {
  return Boolean(a && b) && a.type === b.type && a.titre === b.titre && a.detail === b.detail && a.type !== 'confirmation';
}

function ajouter(item) {
  const fermerCe = () => {
    if (item.ferme) return;
    item.ferme = true;
    if (actif?.item === item && !actif.enEchange) avancer(false, true);
    else {
      file = file.filter((it) => it !== item);
      majPlus();
    }
  };

  if (!actif && !fermeture) {
    presenter(item);
    return fermerCe;
  }
  if (item.quand && !item.quand()) return () => {};
  if (actif && memeMessage(actif.item, item)) {
    if (actif.item.duree > 0) {
      actif.item.afficheLe = Date.now();
      programmer();
    }
    return () => {};
  }
  if (file.some((it) => !it.ferme && memeMessage(it, item))) return () => {};

  if (item.type === 'confirmation') {
    // Une confirmation passe devant tout : les informations et succès en attente sont abandonnés.
    file = file.filter((it) => !['info', 'succes'].includes(it.type));
    const iDerniereConf = file.map((it) => it.type).lastIndexOf('confirmation');
    file.splice(iDerniereConf + 1, 0, item);
    if (actif && !actif.enEchange && !fermeture && actif.item.type !== 'confirmation') {
      avancer(actif.item.duree <= 0);
    }
    majPlus();
    return fermerCe;
  }
  file.push(item);
  programmer();
  return fermerCe;
}

/** Remplace un message (affiché ou en attente) par un autre, dans la même capsule. */
function remplacer(ancien, nouveau) {
  ancien.ferme = true;
  if (actif?.item === ancien && !actif.enEchange && !fermeture) {
    echanger(nouveau);
    return;
  }
  const i = file.indexOf(ancien);
  if (i >= 0) file.splice(i, 1, nouveau);
  else ajouter(nouveau);
}

/**
 * Affiche un message dans l'île.
 * @param {{type?:'info'|'succes'|'erreur'|'action'|'chargement'|'evenement', titre:string, detail?:string,
 *   duree?:number, ton?:'info'|'succes'|'erreur'|'neutre', action?:{libelle:string,onClick:Function},
 *   tournee?:{code:string,couleur:string}, heure?:string, important?:boolean,
 *   onTap?:Function, onFermer?:Function, quand?:Function}} options
 * @returns {Function} ferme ce message (affiché ou en attente)
 */
export function notifierIle(options = {}) {
  return ajouter(creerItem(options));
}

/**
 * Confirmation dans l'île (même contrat que ouvrirAlerte sans corps).
 * boutons : [{ libelle, role: 'cancel'|'default'|'destructive'|..., onClick({ fermer, bouton }) }]
 * onClick qui renvoie false = l'île reste ouverte.
 * @returns {{ fermer: () => void }}
 */
export function confirmerIle({ icone = 'warning', titre, message = null, boutons = [], onFermer = null, restaurerFocus: rendreFocus = null } = {}) {
  const item = creerItem({ type: 'confirmation', icone, titre, message, boutons, restaurerFocus: rendreFocus });
  let fini = false;
  const fermerConf = () => {
    if (fini) return;
    fini = true;
    onFermer?.();
    if (actif?.item === item && !actif.enEchange) {
      item.ferme = true;
      avancer(false, true);
    } else {
      item.ferme = true;
      file = file.filter((it) => it !== item);
      majPlus();
    }
  };
  item.declencher = async (cfg, node) => {
    if (fini) return;
    let fermeManuellement = false;
    const fermerWrap = () => { fermeManuellement = true; fermerConf(); };
    const resultat = await cfg?.onClick?.({ fermer: fermerWrap, bouton: node ?? null });
    if (resultat !== false && !fermeManuellement && !fini) fermerConf();
  };
  item.annuler = () => {
    const cfgAnnuler = boutons.find((b) => b.role === 'cancel');
    if (cfgAnnuler) void item.declencher(cfgAnnuler, null);
    else fermerConf();
  };
  ajouter(item);
  return { fermer: () => fermerConf() };
}

/** Version promesse, pour remplacer confirmDialog() : résout true si l'on confirme. */
export function confirmerIleBooleen({ titre, message, libelleConfirmer = 'Confirmer', libelleAnnuler = 'Annuler', danger = false }) {
  return new Promise((resolve) => {
    let reponse = false;
    confirmerIle({
      icone: danger ? 'warning' : 'info',
      titre,
      message,
      boutons: [
        { libelle: libelleAnnuler, role: 'cancel', onClick: () => { reponse = false; } },
        { libelle: libelleConfirmer, role: danger ? 'destructive' : 'default', onClick: () => { reponse = true; } },
      ],
      onFermer: () => resolve(reponse),
    });
  });
}

/**
 * Chargement dans l'île : même contrat que afficherCapsuleActivite() (succes(), fermer()).
 * N'apparaît qu'après delaiMs (150 ms) ; reste au moins dureeMinMs (400 ms) une fois visible.
 */
export function activiteIle({ titre = 'Chargement…', detail = '', delaiMs = 150, dureeMinMs = 400 } = {}) {
  let item = null;
  let fermerItem = null;
  let annule = false;
  let fini = false;
  const minuteurApparition = window.setTimeout(() => {
    if (annule) return;
    item = creerItem({ type: 'chargement', titre, detail });
    fermerItem = ajouter(item);
  }, delaiMs);
  const attendreMinimum = async () => {
    if (!item) return;
    const ecoule = Date.now() - (item.afficheLe || Date.now());
    if (ecoule < dureeMinMs) await attente(dureeMinMs - ecoule);
  };
  return {
    async succes(texteSucces = 'Terminé', dureeSuccesMs = VARIANTES.succes.duree) {
      if (fini) return;
      fini = true;
      if (!item) {
        annule = true;
        window.clearTimeout(minuteurApparition);
        return;
      }
      await attendreMinimum();
      remplacer(item, creerItem({ type: 'succes', titre: texteSucces, duree: Math.max(VARIANTES.succes.duree, Number(dureeSuccesMs) || 0) }));
    },
    async erreur(texteErreur = 'Une erreur est survenue', detailErreur = '') {
      if (fini) return;
      fini = true;
      if (!item) {
        annule = true;
        window.clearTimeout(minuteurApparition);
        notifierIle({ type: 'erreur', titre: texteErreur, detail: detailErreur });
        return;
      }
      await attendreMinimum();
      remplacer(item, creerItem({ type: 'erreur', titre: texteErreur, detail: detailErreur }));
    },
    async fermer() {
      if (fini) return;
      fini = true;
      if (!item) {
        annule = true;
        window.clearTimeout(minuteurApparition);
        return;
      }
      await attendreMinimum();
      fermerItem?.();
    },
  };
}

/** Vide l'île et la file sans rien déclencher (déconnexion, sortie du mode bureau). */
export function viderIle() {
  arreterMinuteur();
  if (minuteurSortie) window.clearTimeout(minuteurSortie);
  minuteurSortie = 0;
  file = [];
  actif = null;
  fermeture = false;
  survol = false;
  if (ile) {
    ile.replaceChildren();
    ile.className = 'ile is-ferme';
  }
  voile?.classList.remove('is-visible');
  if (plus) plus.hidden = true;
}
```

---

## 4. Brancher les anciennes popups sur l'île (sur ordinateur uniquement)

Partout ci-dessous, le test est **`ileBureauActive()`** (importé de `./ui/ile-bureau.js` ou `./ile-bureau.js` selon le dossier). Quand il est faux, **le code actuel s'exécute sans aucun changement**.

### 4.1 `public/assets/js/ui/lg-alert.js`
1. Ajoute `export` devant `function creerIconeAlerte(type, taille = 52)` (rien d'autre ne change dans cette fonction).
2. Ajoute en haut : `import { ileBureauActive, confirmerIle } from './ile-bureau.js';`
3. Au tout début du corps de `ouvrirAlerte({...})`, avant toute autre ligne :
```js
  if (ileBureauActive() && (corps === null || corps === undefined) && boutons.length >= 1 && boutons.length <= 2) {
    return confirmerIle({ icone, titre, message, boutons, onFermer, restaurerFocus });
  }
```
Les paramètres `iconeTaille`, `largeur`, `actionsAlign`, `variante`, `fermerSurBackdropSansAction` et `onAvantEntree` sont ignorés dans ce cas (l'île a sa propre mise en page et sa propre gestion du clavier : Échap = bouton `cancel`, Tab passe d'un bouton à l'autre).

### 4.2 `public/assets/js/ui/dialog.js`
Ajoute l'import `import { ileBureauActive, confirmerIleBooleen } from './ile-bureau.js';` et au début de `confirmDialog(...)` :
```js
  if (ileBureauActive()) {
    return confirmerIleBooleen({ titre: title, message, libelleConfirmer: confirmLabel, libelleAnnuler: cancelLabel, danger });
  }
```

### 4.3 `public/assets/js/ui/lg-activity.js`
Ajoute l'import `import { ileBureauActive, activiteIle } from './ile-bureau.js';` et au début de `afficherCapsuleActivite({...})` :
```js
  if (ileBureauActive()) {
    return activiteIle({ titre, detail, delaiMs, dureeMinMs });
  }
```
Si un appelant utilise une autre méthode que `succes()` et `fermer()` sur l'objet renvoyé, ajoute-la à `activiteIle` avec le même nom et le même comportement visible (dans l'île), et signale-le dans le compte rendu.

### 4.4 `public/assets/js/liquid-glass.js` — `notifierBureau()`
Ajoute l'import `import { ileBureauActive, notifierIle } from './ui/ile-bureau.js';` et au début de `notifierBureau(message, {...})` :
```js
  if (ileBureauActive()) {
    const estDanger = ton === 'danger' || ton === 'warning';
    const tonIle = estDanger ? 'erreur' : ton === 'success' ? 'succes' : 'info';
    const avecAction = Boolean(actionLabel && typeof onAction === 'function');
    return notifierIle({
      type: avecAction ? 'action' : tonIle,
      ton: avecAction ? tonIle : undefined,
      titre: String(message ?? ''),
      detail: detail ? String(detail) : '',
      duree: Number(duree) === 0 ? 0 : (avecAction ? Math.max(1000, Number(duree) || 5000) : Math.max(1000, Number(duree) || 2200)),
      action: avecAction ? { libelle: String(actionLabel), onClick: () => { void onAction(); } } : null,
    });
  }
```
Le reste de `notifierBureau` (carte `.lg-notification`) ne sert plus que sur mobile admin/dispatcher : ne le supprime pas.

Dans `synchroniserDomChauffeur(masquer)` : quand `masquer` est **faux** (on quitte le mode bureau), appelle `viderIle()` (à importer aussi). À la déconnexion, appelle aussi `viderIle()` à l'endroit où le bureau est démonté (cherche avec `rg -n "logout\|deconnex" public/assets/js/auth.js public/assets/js/liquid-glass.js`).

### 4.5 `public/assets/js/ui/island.js` — vers l'île sur ordinateur
Ne modifie **pas** la fonction `versBureau(item)` existante (elle reste utilisée sur mobile admin/dispatcher). Ajoute l'import `import { notifierIle, ileBureauActive } from './ile-bureau.js';` puis, juste au-dessus de `versBureau`, cette nouvelle fonction :
```js
/** Ordinateur (admin / dispatcher) : le message part dans l'île de notifications. */
function versIle(item) {
  const erreur = item.role === 'alert' || item.icon === 'warning' || item.tone === 'error';
  const ton = erreur ? 'erreur' : item.tone === 'success' ? 'succes' : 'info';
  const type = item.spinner ? 'chargement' : item.action ? 'action' : ton;
  return notifierIle({
    type,
    ton: type === 'action' ? ton : undefined,
    titre: item.title,
    detail: item.detail,
    duree: item.spinner ? 0 : item.duration,
    action: item.action ? { libelle: item.action.label, onClick: item.action.onClick } : null,
    onTap: item.onTap,
    onFermer: item.onDismiss,
    quand: item.when,
  });
}
```
Dans `show(options)`, remplace uniquement la ligne `return versBureau(item);` (dans le bloc `if (document.body?.classList.contains('role-bureau') && document.getElementById('bureau-root'))`) par :
```js
    return ileBureauActive() ? versIle(item) : versBureau(item);
```
`showToast()` (`ui/toast.js`) passe par `show()` : **aucun changement** dans `toast.js`.

### 4.6 Nouveau : événements en direct dans l'île — `public/assets/js/menubar.js`
Dans le gestionnaire `abonnerLive(({ data, recuLe }) => { ... })`, autour de la ligne `etatNotifs = enregistrerDepuisLive(uid, data?.tours, premierChargementNotif);` :
```js
    const idsAvant = new Set((lireNotifs(uid).items ?? []).map((it) => it.id));
    const premier = premierChargementNotif;
    etatNotifs = enregistrerDepuisLive(uid, data?.tours, premierChargementNotif);
    premierChargementNotif = false;
    if (!premier && !alertesCoupees()) {
      annoncerNouvellesNotifs(etatNotifs.items.filter((it) => !idsAvant.has(it.id) && !it.lu), data?.tours, uid);
    }
```
(supprime l'ancienne ligne `premierChargementNotif = false;` qui suit, pour ne pas la doubler ; importe `lireNotifs` et `alertesCoupees` depuis `./menubar-notifs.js` s'ils ne le sont pas déjà.)

Ajoute dans `menubar.js` :
```js
/** Montre dans l'île les nouveaux événements en direct (3 au plus, du plus ancien au plus récent). */
function annoncerNouvellesNotifs(nouvelles, tours, uid) {
  if (!ileBureauActive() || nouvelles.length === 0) return;
  for (const item of nouvelles.slice(0, 3).reverse()) {
    const tour = (Array.isArray(tours) ? tours : []).find((t) => String(t?.id ?? '') === item.tourId) ?? null;
    notifierIle({
      type: 'evenement',
      important: item.type === 'echec' || item.type === 'retard',
      duree: item.type === 'terminee' ? 4000 : 6000,
      tournee: {
        code: nomCourtTournee(tour?.tournee_type?.nom),
        couleur: couleurTournee(tour?.tournee_type?.nom),
      },
      titre: item.titre,
      detail: item.detail,
      heure: formaterIlYa(Date.now() - item.creeLe),
      action: {
        libelle: 'Voir',
        onClick: () => {
          etatNotifs = marquerNotifLue(uid, item.id);
          majBadgeNotifs();
          actionSuiviEnDirect(item.tourId || null);
        },
      },
    });
  }
}
```
Imports à vérifier/ajouter dans `menubar.js` : `notifierIle`, `ileBureauActive` (`./ui/ile-bureau.js`), `nomCourtTournee` (`./menubar-donnees.js`), `couleurTournee` (`./bureau-format.js`). `formaterIlYa`, `marquerNotifLue`, `majBadgeNotifs` et `actionSuiviEnDirect` existent déjà dans `menubar.js` : réutilise-les, ne les réécris pas. Les titres et détails sont **ceux déjà calculés** par `calculerNouvellesNotifs()` (ex. « Échec de livraison · T2 », « Franprix … — Absent ») : n'en invente pas d'autres. « Couper les alertes pendant 1 h » coupe uniquement ces événements, pas les autres messages.

### 4.7 Ce que tu ne touches pas
`ui/conflit-horaire.js`, les alertes `ouvrirAlerte()` avec `corps` ou 3+ boutons, `ui/toast.js`, `notifications.js` (chauffeur), `clarte.css`, `components.css`, les écrans chauffeur.

---

## 5. Vérifications à faire toi-même (sans test automatisé)

Ouvre l'appli en admin sur ordinateur (fenêtre ≥ 1280 × 800) avec le navigateur intégré, seulement pour ce contrôle final :
1. Une action qui affichait une notification en haut à droite (ex. enregistrer un point) → l'île apparaît **au centre, dans la barre de menus**, en verre clair transparent (on voit la carte à travers), avec le rebond, puis remonte dans la barre.
2. Plus aucune carte `.lg-notification` en haut à droite et plus aucune capsule `.lg-act-overlay` au centre sur ordinateur (`document.querySelectorAll('.lg-notification, .lg-act-overlay').length === 0` pendant et après une action).
3. Une suppression avec confirmation simple → la confirmation s'ouvre **dans l'île** (440 px, 2 boutons pleine largeur, voile léger), Échap = Annuler, le focus est sur « Annuler ».
4. Trois messages d'affilée → un seul message à la fois, la capsule change de forme sans se fermer, pastille « +2 » puis « +1 ».
5. Survol → l'île grossit légèrement et ne se ferme pas ; en sortant elle se ferme 1,5 s après.
6. Fenêtre réduite à moins de 1024 px de large → comportement mobile admin actuel, inchangé. Compte chauffeur → aucun changement.
7. Console du navigateur : aucune erreur.

## 6. Compte rendu (court) puis commit
- Liste des fichiers modifiés et créés.
- Liste des appels `ouvrirAlerte()` qui **restent** en alerte centrée (fichier + ligne + raison : `corps` ou nombre de boutons).
- Tout écart par rapport à ce document, avec la raison.
- Commit unique : `V1.4 — île de notifications unique sur le bureau`. Pas de push.
