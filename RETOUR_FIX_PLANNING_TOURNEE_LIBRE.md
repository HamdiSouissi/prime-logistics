# Retour de correctif — Planning (mobile, admin/dispatcher) : bouton « Ajouter un point » caché sous la nav du bas

Date : 09/12/2026 · Branche : `v1.3.1` · Commit : `fix(planning): tournée libre – zone de points scrollable, pied figé au-dessus de la nav mobile`

## 1. Cause trouvée

La fenêtre « Tournée libre » est une feuille plein écran sur mobile : la règle
`@media (max-width: 1023px), (max-height: 599px)` de `liquid-glass.css` lui imposait
`bottom: 0`, alors que **toutes les autres fenêtres du bureau réservent la place du
Dock** grâce à la règle de base `.win` (`bottom: calc(109px + env(safe-area-inset-bottom))`).

Le Dock (`#lg-dock`, `position: absolute`, `bottom: calc(10px + env(safe-area-inset-bottom))`,
`z-index: 40`) se superposait donc aux ~100 derniers pixels de la feuille (celle-ci étant
`z-index: 2`) : le pied figé (résumé + « Affecter ») et le bas de la zone défilante — où
trônait le bouton « Ajouter des points », en fin de carte des points — passaient sous le
Dock et n'étaient plus cliquables. Plus la liste s'allongeait, plus le bouton d'ajout
tombait dans la zone couverte.

Ce n'était donc **ni un problème de `100vh`, ni une hauteur manquante** : le conteneur
était déjà `display: flex; flex-direction: column` avec `min-height: 0` + `overflow-y: auto`
sur le corps. Le seul défaut était l'ancrage `bottom: 0` de la feuille combiné au
`z-index: 40` du Dock au-dessus d'elle. La mini-fenêtre « Ajouter des points »
(`.tl-pts-win.is-mobile`, 90 dvh, `z-index: 20`) présentait le même défaut (pied sous le
Dock, 20 < 40).

## 2. Solution retenue : (a) — feuille au-dessus du Dock, Dock masqué tant qu'ouverte

- La feuille passe au-dessus du Dock : `z-index: 50` (contre 40) — `liquid-glass.css:11415`.
- Le Dock est masqué tant que la feuille est ouverte :
  `body.tournee-libre-ouverte #lg-dock.dock { display: none; }` (mobile uniquement) —
  `liquid-glass.css:11429-11432`. La classe est posée par `renderTourneeLibre`
  (`tournee-libre.js:895`) et retirée par `quitterTourneeLibre` (`tournee-libre.js:347`).
- **Pourquoi (a) et pas (b)** : c'est une bottom-sheet (pleine largeur, coins arrondis,
  poignée) ; masquer le Dock libère toute la hauteur pour la feuille sans chevauchement
  visuel, et la sortie reste possible (pastille rouge de fermeture + « Affecter »).
- Hauteur fixe relative à l'écran : `height: 85vh; height: 85dvh; max-height: 85dvh`
  (repli `vh` pour les vieux navigateurs, jamais `100vh` seul) — `liquid-glass.css:11411-11413`.
- Découpage en 3 zones : en-tête figé `.tl-entete` (titre + nom + date + départ),
  **seule zone défilante** `.tl-body` (liste des points puis choix du chauffeur) avec
  `overscroll-behavior: contain`, pied figé `.tl-foot` (résumé + « ＋ Ajouter des points »
  + « Affecter »). Le bouton d'ajout a été déplacé de la carte des points vers le pied —
  `tournee-libre.js:684-692` et `937-952` ; en-tête figé `liquid-glass.css:11440-11448`.
- Safe area iPhone : le pied conserve `padding-bottom: calc(16px + env(safe-area-inset-bottom))`
  (`liquid-glass.css:11785-11790`) et `viewport-fit=cover` est bien présent dans le meta
  viewport (`index.php:46`, avec `interactive-widget=resizes-content`).
- Scroll de la page derrière : le `body` est déjà `overflow: hidden` (PWA plein écran,
  `base.css:30-35`) ; `overscroll-behavior: contain` sur la liste empêche toute propagation.
  Aucun verrou JS supplémentaire n'est nécessaire.
- Nouveau point ajouté : `scrollIntoView({ behavior: 'smooth', block: 'nearest' })` puis
  focus sur la ligne (`tabindex="-1"`) — `tournee-libre.js:428` et `438-448`. Les lignes de
  points n'ont pas de champ saisissable (la sélection se fait dans la mini-fenêtre) : le
  focus est donc donné à la ligne elle-même, premier élément accessible du point.
- Édition / réutilisation d'une tournée libre existante : même composant
  (`renderTourneeLibre`, mode « réutiliser ») → la même structure s'applique automatiquement.
- Garde de fermeture (pastille rouge, mobile) : sans Dock visible, masquer la feuille
  laisserait la carte seule à l'écran. `enregistrerGardeFermeture('tourneelibre-screen', …)`
  ramène à l'écran précédent (`tournee-libre.js:898-905`) — motif déjà utilisé par
  « Problèmes » et « Répartition ». Sur ordinateur, comportement inchangé (la fenêtre se
  cache, le Dock reste pour revenir).
- Mini-fenêtre « Ajouter des points » : `z-index` 20 → 55 pour rester au-dessus de la
  feuille (50) — `liquid-glass.css:11882`.
- Version d'assets incémentée conformément à la règle du projet : `$assetVersion` v125
  (`index.php:39`), `ASSET_VERSION` v125 et `VERSION` prime-v125 (`sw.js:8-9`), identiques
  aux deux côtés (ancien cache shell nettoyé à l'activation).

## 3. Fichiers modifiés (lignes clés)

- `public/assets/js/screens/tournee-libre.js` — import de la garde de fermeture (L17) ;
  retrait de la classe body à la sortie (L347) ; défilement + focus du nouveau point
  (L428, L438-448) ; bouton d'ajout extrait de la carte (L684-692) ; classe body + garde
  de fermeture + structure 3 zones entête/corps/pied (L895-905, L937-952).
- `public/assets/css/liquid-glass.css` — feuille 85 dvh + `z-index: 50` (L11408-11416) ;
  Dock masqué tant que la feuille est ouverte (L11429-11432) ; état « agrandir » cohérent
  (L11435-11437) ; en-tête figé `.tl-entete` (L11440-11448) ; `overscroll-behavior: contain`
  (L11453) ; bouton d'ajout centré dans le pied (L11705-11708) ; `z-index: 55` de la
  mini-fenêtre (L11882).
- `public/index.php` — `$assetVersion` v124 → v125 (L39).
- `public/sw.js` — `ASSET_VERSION` v124 → v125 (L9).
- `tests/tournee-libre-feuille-mobile.test.mjs` — nouvelle suite de vérification (60 contrôles).

## 4. Résultats de la checklist

Testé avec la suite Playwright `tests/tournee-libre-feuille-mobile.test.mjs`
(WebKit, tactile) sur **375×667 (iPhone SE), 390×844 (iPhone 14), 412×915 (Android)** :

- [x] Avec 0, 3 et 15 points : le bouton « Ajouter un point » et Enregistrer restent
  visibles et cliquables — pied et bouton dans le viewport + `elementFromPoint` au centre
  de chaque bouton (le Dock ne les intercepte plus).
- [x] Seule la liste des points scrolle ; l'en-tête et le pied ne bougent pas —
  `scrollTop` de `.tl-body` mené jusqu'en bas : positions de `.tl-entete` et `.tl-foot`
  inchangées (< 1 px).
- [x] La nav du bas ne recouvre jamais le pied — Dock en `display: none` tant que la
  feuille est ouverte, + `z-index: 50` > 40 en ceinture et bretelles.
- [ ] Clavier ouvert sur un champ d'un point : le champ reste visible et le pied ne
  remonte pas sur la saisie — **non vérifiable en headless** (pas de clavier virtuel).
  Atténuations en place : nom/date/départ dans l'en-tête figé (toujours visible),
  `interactive-widget=resizes-content` + `viewport-fit=cover` présents. À refaire sur
  appareil réel avant mise en prod.
- [x] Après ajout, la liste défile jusqu'au nouveau point — dernière ligne visible dans la
  zone défilante après validation de la mini-fenêtre (scroll + focus).
- [x] Desktop / tablette : aucune régression — 1280×800 : Dock visible, pied et fenêtre
  au-dessus du Dock ; la tablette (≤ 1023 px) suit les règles mobiles, déjà applicatives
  avant le correctif.
- [x] Rôles aide-soignante : aucune régression — la feuille « Tournée libre » est réservée
  au bureau (admin/dispatcher) ; le chauffeur dispose de son propre Dock (`.ch-dock`,
  `chauffeur-lg.css`) et de son propre gabarit, sans impact. (Note : l'application définit
  trois rôles — chauffeur, admin, dispatcher ; il n'existe pas de rôle « aide-soignante ».)

Note paysage : les écrans telephone en paysage (hauteur ≤ 599 px) déclenchent déjà les
règles mobiles, mais l'écran de connexion ne tient pas dans 375 px de haut (limite
préexistante, sans rapport avec ce correctif) — la feuille « Tournée libre » n'est donc
pas atteignable dans ce cas. Le gabarit 85 dvh à en-tête/pied figés vise le portrait,
seul périmètre du bug signalé.

## 5. Autres écrans repérés avec le même problème

- **Mini-fenêtre « Ajouter des points »** (`.tl-pts-win.is-mobile`, 90 dvh, `z-index: 20`) :
  même chevauchement (pied « Ajouter (n) » / « Tout effacer » sous le Dock). Corrigé
  indirectement : le Dock est masqué tant que la feuille Tournée libre est ouverte (la
  mini-fenêtre ne s'ouvre que depuis celle-ci) et son `z-index` a été relevé à 55 pour
  rester au-dessus de la feuille. Composant distinct mais même fonctionnalité ; aucune
  autre modification n'a été nécessaire.
- **Aucune autre fenêtre du bureau** ne présente le défaut : Planning, Problèmes,
  Répartition, Tournées types, Détail de tournée type, Points, Import, Équipe, Réglages,
  Statistiques, Suivi en direct, Historique et la feuille « Affecter » utilisent tous la
  règle de base `.win` (`bottom: calc(109px + env(safe-area-inset-bottom))`) — leur pied
  est déjà au-dessus du Dock.
- **Côté chauffeur** : Dock séparé (`.ch-dock`) et aucun écran « Tournée libre » — pas impacté.

## 6. Vérifications techniques

- `node --check` sur `tournee-libre.js`, `tournee-libre-points.js`, `sw.js` : OK.
- `php -l public/index.php` : OK.
- Suite unitaire existante `tests/tournee-libre.test.mjs` : 6/6 OK.
- Nouvelle suite `tests/tournee-libre-feuille-mobile.test.mjs` : **60/60 OK**.
  Lancement :
  `PRIME_APP_URL=http://127.0.0.1:8011/ PRIME_LOGISTICS_CONFIG=<absolu>/tests/support/config-sans-db.php node tests/tournee-libre-feuille-mobile.test.mjs`
  (serveur : `php -S 127.0.0.1:8011 -t public` avec la même variable d'environnement).
- Captures de contrôle : `tests/output/tournee-libre-mobile/*.png` (dossier ignoré par git).