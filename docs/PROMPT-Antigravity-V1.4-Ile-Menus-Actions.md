# Prime Logistics — V1.4 · Menus d'actions « ⋯ » du Planning dans l'île de notifications (ordinateur)

Branche `v1.4`, dossier `C:\laragon\www\prime-logistics-v1.1`. Respecte `AGENTS.md`. **Aucun test, aucun `git push`, un seul commit.** N'invente rien : le code fourni se recopie tel quel ; en cas de doute, arrête-toi et pose UNE question courte.
À faire **après** le correctif `docs/PROMPT-Antigravity-V1.4-Tournees-Suppression-Correctif.md`.

## Le problème
Sur ordinateur, le menu « ⋯ » d'une tournée du Planning (titre « Tournée 3 », sous-titre « Sans chauffeur · dimanche 13 décembre », lignes « Affecter », « Retirer de ce jour », « Retirer tous les dimanches », bouton « Annuler ») s'affiche encore dans l'ancienne alerte centrée : `ouvrirAlerte()` reçoit un `corps`, donc il n'est pas envoyé vers l'île. Même chose pour le menu « ⋯ » d'une tournée affectée (« Modifier », « Renommer », « Voir les points », « Supprimer du planning ») et pour le menu « Exporter » de l'Historique (3 boutons).

## Ce qu'on veut (ordinateur uniquement, mobile et chauffeur inchangés)
Ces menus s'ouvrent **dans l'île**, avec la même matière et les mêmes animations que la confirmation :
- en haut, centrés : l'icône d'alerte 44 px (crayon), le titre (15 px, 700), le sous-titre (12,5 px, `#5E5E63`) ;
- dessous, la **liste des actions** : une pilule pleine largeur par action, 36 px de haut, coins 18 px, espacées de 6 px, fond blanc translucide, texte 13,5 px semi-gras **bleu `#0066CC`** (rouge **`#D70015`** pour une action destructrice), icône 17 px à gauche du libellé, l'ensemble centré ;
- en bas, le bouton « Annuler » gris pleine largeur (34 px) ;
- Échap = Annuler ; Tab passe d'un bouton à l'autre ; le focus démarre sur « Annuler » ;
- un clic sur une action ferme le menu puis lance l'action (si l'action ouvre une confirmation, celle-ci s'ouvre ensuite dans l'île).

---

## 1. `public/assets/js/ui/ile-bureau.js`

### 1.1 `creerItem(o)` : ajoute ces 3 propriétés dans l'objet renvoyé, juste après `message: o.message ?? null,`
```js
    sousTitre: o.sousTitre ? String(o.sousTitre) : '',
    menu: Array.isArray(o.menu) && o.menu.length > 0 ? o.menu : null,
    empile: Boolean(o.empile),
```

### 1.2 `construireConfirmation(item)` : remplace tout le `return el('div', { className: 'ile__contenu ile__contenu--confirmation' … ]);` final par :
```js
  const menu = item.menu
    ? el('div', { className: 'ile__menu' }, item.menu.map((action) => {
      const bouton = el('button', {
        type: 'button',
        className: `ile__menu-item${action.danger ? ' ile__menu-item--danger' : ''}`,
      }, [
        action.icone ? el('span', { className: 'ile__menu-ic', attrs: { 'aria-hidden': 'true' } }, [action.icone]) : null,
        el('span', { text: action.libelle ?? '' }),
      ]);
      bouton.addEventListener('click', () => action.onClick?.());
      return bouton;
    }))
    : null;
  const empiler = item.empile || item.boutons.length > 2;
  return el('div', { className: 'ile__contenu ile__contenu--confirmation', style: { width: `${VARIANTES.confirmation.largeur}px` } }, [
    creerIconeAlerte(item.icone, 44),
    el('h2', { className: 'ile__conf-titre', attrs: { id: titreId } }, noeuds(item.titre)),
    item.sousTitre ? el('p', { className: 'ile__conf-message', text: item.sousTitre }) : null,
    messageNoeuds.length > 0 ? el('p', { className: 'ile__conf-message' }, messageNoeuds) : null,
    menu,
    boutons.length > 0 ? el('div', { className: `ile__conf-actions${empiler ? ' ile__conf-actions--pile' : ''}` }, boutons) : null,
  ]);
```

### 1.3 `confirmerIle(...)` : remplace sa première ligne (la signature) et la création de l'item par :
```js
export function confirmerIle({ icone = 'warning', titre, message = null, sousTitre = '', menu = null, empile = false, boutons = [], onFermer = null, restaurerFocus: rendreFocus = null } = {}) {
  const item = creerItem({ type: 'confirmation', icone, titre, message, sousTitre, menu, empile, boutons, restaurerFocus: rendreFocus });
```
(le reste de la fonction ne change pas).

### 1.4 Nouvelle fonction, à ajouter juste après `confirmerIleBooleen(...)`
```js
/**
 * Menu d'actions dans l'île (menus « ⋯ ») : icône, titre, sous-titre, une pilule par action, puis Annuler.
 * actions : [{ libelle, icone?: Node, danger?: boolean, onClick }]
 * @returns {{ fermer: () => void }}
 */
export function menuIle({ icone = 'pencil', titre, sousTitre = '', actions = [], libelleAnnuler = 'Annuler' } = {}) {
  let api = null;
  const menu = actions.filter(Boolean).map((action) => ({
    libelle: action.libelle,
    icone: action.icone ?? null,
    danger: Boolean(action.danger),
    onClick: () => {
      api?.fermer();
      action.onClick?.();
    },
  }));
  api = confirmerIle({ icone, titre, sousTitre, menu, boutons: [{ libelle: libelleAnnuler, role: 'cancel' }] });
  return api;
}
```

## 2. `public/assets/css/ile-bureau.css` : ajoute à la fin, avant le bloc `@media (prefers-reduced-motion: reduce)`
```css
/* Menus d'actions (⋯) dans l'île. */
.ile__menu {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  margin-top: 10px;
}
.ile__menu-item {
  height: 36px;
  border: 0;
  border-radius: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 600;
  color: #0066CC;
  background: rgba(255, 255, 255, .55);
  box-shadow: inset 0 0 0 .5px rgba(0, 0, 0, .06);
  cursor: pointer;
  transition: background .15s ease, transform .2s cubic-bezier(.3, 1.4, .5, 1);
}
.ile__menu-item:hover { background: rgba(255, 255, 255, .85); }
.ile__menu-item:active { transform: scale(.97); }
.ile__menu-item:focus-visible { outline: 2px solid #0A84FF; outline-offset: 2px; }
.ile__menu-item--danger { color: #D70015; }
.ile__menu-ic { display: flex; width: 17px; height: 17px; }
.ile__menu-ic svg { width: 17px; height: 17px; }
.ile__conf-actions--pile { flex-direction: column; }
.ile__conf-actions--pile .ile__btn { flex: none; width: 100%; }
```
Les icônes de `creerIconeActionMenu()` utilisent `currentColor` : elles prennent automatiquement la couleur du libellé (bleu ou rouge), rien d'autre à ajouter.

## 3. `public/assets/js/ui/lg-alert.js` : toutes les alertes **sans `corps`** vont dans l'île
Remplace la condition ajoutée au début de `ouvrirAlerte` :
```js
  if (ileBureauActive() && (corps === null || corps === undefined) && boutons.length >= 1 && boutons.length <= 2) {
    return confirmerIle({ icone, titre, message, boutons, onFermer, restaurerFocus });
  }
```
par :
```js
  if (ileBureauActive() && (corps === null || corps === undefined) && boutons.length >= 1) {
    return confirmerIle({ icone, titre, message, boutons, onFermer, restaurerFocus, empile: actionsAlign === 'stack' });
  }
```
(conséquence voulue : le menu « Exporter » de l'Historique, 3 boutons empilés, passe aussi dans l'île).

## 4. `public/assets/js/screens/planning.js` : les deux menus « ⋯ »
Ajoute l'import `import { ileBureauActive, menuIle } from '../ui/ile-bureau.js';`.

Dans **`ouvrirActionsSansChauffeur(tourtype, dateIso, rowEl)`** et dans **`ouvrirActionsAffectationPlanning(tourtype, affectation, dateIso, dureeS)`**, réorganise sans rien changer aux libellés, icônes, ordres ni actions :
1. Décris d'abord les actions dans un tableau `actions` d'objets `{ libelle, type, danger, onClick }` où `type` est le nom d'icône déjà passé à `creerLigne` (`'person-plus'`, `'minus-circle'`, `'repeat'`, `'pencil'`, `'rename'`, `'points'`, `'trash'`) et `onClick` est le code actuel de l'action **sans** la ligne `alerte?.fermer(true);` (garde le `.filter(Boolean)` pour « Renommer » qui n'existe que pour une tournée libre).
2. Puis, avant toute construction de `corps` :
```js
  if (ileBureauActive()) {
    menuIle({
      icone: 'pencil',
      titre: tourtype.nom,
      sousTitre,
      actions: actions.map((a) => ({ libelle: a.libelle, danger: a.danger, icone: creerIconeActionMenu(a.type), onClick: a.onClick })),
    });
    return;
  }
```
3. Le chemin mobile reste **identique à l'écran** : `lignes = actions.map((a) => creerLigne(a.libelle, a.type, () => { alerte?.fermer(true); a.onClick(); }, a.danger));` puis le `corps` et l'`ouvrirAlerte` existants, sans autre changement.

## 5. Version
`$assetVersion` (`public/index.php`), `ASSET_VERSION` et `VERSION` (`public/sw.js`) : +1.

## 6. Contrôle (navigateur intégré, une fois, admin, fenêtre ≥ 1280 × 800)
1. Planning → « ⋯ » d'une tournée sans chauffeur → le menu s'ouvre dans l'île (verre clair, centré dans la barre de menus) : crayon, « Tournée 3 », « Sans chauffeur · … », pilules « Affecter » (bleu), « Retirer de ce jour » et « Retirer tous les dimanches » (rouge), « Annuler ».
2. « Retirer tous les dimanches » → le menu se ferme et la confirmation « Retirer Tournée 3 tous les dimanches ? » s'ouvre dans l'île.
3. « ⋯ » d'une tournée affectée → « Modifier », « Voir les points », « Supprimer du planning » (rouge), « Renommer » seulement pour une tournée libre.
4. Historique → « Exporter » → 3 boutons empilés dans l'île.
5. Fenêtre à 390 px de large : les menus « ⋯ » gardent l'ancienne présentation.
6. Échap ferme chaque menu ; console sans erreur.

## Commit
`feat(ile): menus d'actions du Planning et alertes empilées dans l'île de notifications`
Compte rendu court : fichiers modifiés, résultat des 6 contrôles, tout écart.
