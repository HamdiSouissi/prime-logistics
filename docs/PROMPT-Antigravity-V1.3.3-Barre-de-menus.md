# Prime Logistics — V1.3.3 « Barre de menus macOS » du bureau (admin / dispatcher, ordinateur)

Tu travailles dans `C:\laragon\www\prime-logistics-v1.1`. Lis d'abord `AGENTS.md` et respecte-le (économie de tokens, `config/config.php` interdit, base de TEST uniquement, un commit par lot). **Une seule exception à `AGENTS.md`, autorisée par Hamdi pour l'étape 0 uniquement : tu pousses la branche `v1.3` sur GitHub.** Après l'étape 0, plus aucun `git push`.

Tu suis ce document **pas à pas, dans l'ordre**. **Tu n'inventes rien** : ni élément, ni couleur, ni texte, ni taille, ni icône, ni fonctionnalité en dehors de ce qui est écrit ici. Chaque valeur (px, couleur, texte) est à reprendre **exactement**. Si une instruction ne correspond pas au code que tu trouves (nom différent, ligne déplacée), tu cherches avec `rg`, tu appliques le sens de l'instruction et tu le notes dans ton compte rendu. Si tu bloques sur une décision métier : tu t'arrêtes et tu poses UNE question courte.

Référence visuelle (validée le 12/12/2026) : maquette https://claude.ai/artifact/CmLARCRgAJZ55omWHDRN6i — tu ne peux pas la lire : **tout ce qu'elle contient est décrit ci-dessous, mot à mot.**

---

## Étape 0 — Pousser l'existant, puis ouvrir la V1.3.3

Dans PowerShell, à la racine du projet :

1. `git branch --show-current` → doit afficher `v1.3`. Sinon : tu t'arrêtes et tu me le dis.
2. `git status --short` → note la liste dans ton compte rendu.
3. S'il y a des changements non commités, ajoute-les **sauf** les fichiers interdits :
   ```powershell
   git add -A -- . ':!config/config.php' ':!storage' ':!graphify-out' ':!*.log' ':!*.zip'
   git diff --cached --stat
   ```
   Vérifie que `config/config.php` n'apparaît PAS dans `git diff --cached --stat` (sinon `git restore --staged config/config.php`). Puis :
   `git commit -m "chore: travaux V1.3.x en cours avant la 1.3.3"`
   (Ce document, `docs/PROMPT-Antigravity-V1.3.3-Barre-de-menus.md`, fait partie de ce commit.)
4. `git push origin v1.3`. Si le push est refusé (non fast-forward, authentification…) : **jamais de `--force`**, tu t'arrêtes et tu me copies le message d'erreur.
5. `git switch -c v1.3.3` (nouvelle branche à partir de `v1.3`). Cette branche ne sera PAS poussée : Hamdi le fera.
6. Versions :
   - `public/index.php` : `$assetVersion` = valeur actuelle + 1 (actuellement `v132` → `v133`).
   - `public/sw.js` : `ASSET_VERSION` = la même valeur, `VERSION = 'prime-v133'` (même numéro).
   - Crée `public/assets/js/version.js` contenant uniquement :
     ```js
     // Version affichée dans « À propos de Prime Logistics » (barre de menus du bureau).
     export const VERSION_APPLI = '1.3.3';
     ```
     et ajoute `'/assets/js/version.js'` à `SHELL_ASSETS` dans `public/sw.js`.
   - `CHANGELOG.md` : nouvelle section en haut `## [1.3.3] — 2026-12-12` avec une ligne « Barre de menus macOS du bureau (admin / dispatcher, ordinateur). Cache `prime-v133` / `v133`. » (tu la compléteras au lot 9).
   Commit : `chore: ouverture de la version 1.3.3`.

---

## Ce qu'on construit (vue d'ensemble)

Sur **ordinateur uniquement** (`(min-width: 1024px) and (min-height: 600px)`, la même requête que `DESKTOP_QUERY` de `lg-windows.js`), pour **admin et dispatcher** (`body.role-bureau`), une barre fixe de 32 px en haut de l'écran, en verre, façon barre de menus macOS :

- **à gauche** : 8 menus déroulants (Prime Logistics · Fichier · Planning · Tournées · Points · Affichage · Fenêtre · Aide) qui déclenchent des actions **qui existent déjà** dans l'application ;
- **à droite** : Direct · Livrés du jour · Échecs · Trafic · Météo · Synchro · filet · Notifications · Recherche · Pastille utilisateur · Date et heure.

Jamais sur mobile, jamais côté chauffeur, jamais sur l'écran de connexion, jamais pendant « Voir en tant que ». Rien ne change sur le mobile admin/dispatcher.

**Règle absolue des menus : aucune nouvelle fonctionnalité métier derrière un menu.** Une entrée dont l'action n'existe pas dans le code est affichée **grisée et inactive** (voir lot 1). Les seules nouveautés autorisées sont listées ici : les fenêtres « À propos », « Raccourcis clavier » et « Nouveautés », le plein écran, « Centrer sur le dépôt », « Centrer la carte sur les retards », « Remettre les fenêtres à leur place », « Couper les alertes pendant 1 h », la météo (lot 6) et le centre de notifications de la barre (lot 7).

### Nouveaux fichiers

| Fichier | Rôle |
|---|---|
| `public/assets/css/menubar.css` | Tout le style de la barre (rien dans `liquid-glass.css`, sauf les décalages du lot 8). Lié dans `public/index.php` juste APRÈS `liquid-glass.css`, ajouté à `SHELL_ASSETS`. |
| `public/assets/js/menubar.js` | Construction du DOM, ouverture/fermeture, clavier, raccourcis, actions des menus. Export : `initBarreMenus()`, `majBarreMenus(state)`. |
| `public/assets/js/menubar-donnees.js` | Données de la barre : fonctions PURES de calcul (testables) + abonnement aux données `live.today`. |
| `public/assets/js/menubar-notifs.js` | Centre de notifications de la barre (dérivé de `live.today`, mémorisé en local). |
| `public/assets/js/version.js` | Étape 0. |
| `src/Api/Metier/Meteo.php` | Action serveur `meteo.depot` (lot 6). |

Tous les nouveaux JS dans `SHELL_ASSETS`. Interface en français, noms de code en anglais ou français comme le reste du dossier, commentaires en français, `textContent` pour toute donnée externe (noms de points, chauffeurs, motifs). Les SVG de ce document sont des constantes du code : `innerHTML` autorisé UNIQUEMENT pour ces constantes, comme `GLYPHES` dans `liquid-glass.js`.

---

## Lot 1 — Inventaire des actions existantes (avant tout code)

Pour chaque entrée de menu du tableau du lot 4, trouve avec `rg` la fonction ou le gestionnaire **déjà existant** qui fait cette action (exemples déjà repérés : `openPlanning()` et `changerSemaine(delta)` dans `planning-actions.js`, `openTourTypes()` dans `tourtype-actions.js`, `ouvrirHistorique()` dans `screens/historique.js`, `setState({ screen: SCREENS.X })` comme le Dock dans `liquid-glass.js`, le bouton « Publier le planning » dans `screens/planning.js` (fonction locale `publier`), le champ `#lg-points-search` dans `screens/points.js`, `exportRowsWithFormatPicker` dans `import-actions.js`, `apresDeconnexion()` dans `auth.js` et le bouton de déconnexion des Réglages).

Règles :
- Si l'action existe sous forme de fonction locale d'un écran (ex. `publier` dans `planning.js`), tu l'**exportes** telle quelle (même code, sans la modifier) et la barre l'appelle. Si elle a besoin d'un écran ouvert, la barre ouvre d'abord cet écran puis appelle l'action au rendu suivant (`requestAnimationFrame`).
- Si l'action n'existe nulle part : l'entrée reste affichée, **grisée** (`aria-disabled="true"`), sans effet. Tu ne la crées pas.
- Droits : une entrée dont l'écran ou l'action est refusé au rôle connecté (même règle que le Dock, `planningAutorise()`, `src/Security/Roles.php`) est **masquée** (pas grisée).

Écris le résultat dans ton compte rendu sous forme de tableau « Entrée → fonction utilisée / grisée / masquée ». Pas de commit pour ce lot (aucun fichier modifié), sauf les exports de fonctions existantes que tu fais au lot 4.

---

## Lot 2 — La barre et le comportement des menus (sans les données)

### 2.1 Montage

- `initBarreMenus()` est appelée une fois à la fin de `initLiquidGlass()` (`liquid-glass.js`). Elle crée un `<nav id="pl-menubar" class="pl-menubar" aria-label="Barre de menus">` et l'insère en **premier enfant** de `#bureau-root` (ainsi la barre disparaît avec `#bureau-root` hors bureau).
- `majBarreMenus(state)` est appelée à la fin de `majModeBureau(state)`. Elle met à jour : écran actif (menu Fenêtre), visibilité, compteurs. Elle masque la barre (`hidden`) quand un aperçu « Voir en tant que » est actif (`getApercu()` dans `auth.js` non nul).
- CSS : `.pl-menubar { display: none; }` puis, dans `@media (min-width: 1024px) and (min-height: 600px)`, `body.role-bureau .pl-menubar:not([hidden]) { display: flex; }`.

### 2.2 La barre

- `position: fixed; top: 0; left: 0; right: 0; height: 32px; padding: 0 10px; box-sizing: border-box;`
- `display: flex; align-items: center; justify-content: space-between;`
- Fond : `background: rgba(246,246,248,.58); backdrop-filter: blur(24px) saturate(180%); -webkit-backdrop-filter: blur(24px) saturate(180%); box-shadow: 0 .5px 0 rgba(0,0,0,.12);`
- Police : `-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif` (la même que `liquid-glass.css`), couleur `#1D1D1F`, `-webkit-font-smoothing: antialiased`.
- Partie gauche : `<div class="pl-mb-gauche" role="menubar">`, flex, `gap: 0`, `font-size: 13px`.
- Partie droite : `<div class="pl-mb-droite">`, flex, `align-items: center`, `gap: 2px`, `font-size: 12.5px`, `font-variant-numeric: tabular-nums`.
- **z-index** : cherche avec `rg -n "z-index" public/assets/css/liquid-glass.css` celui des feuilles modales / alertes (`#dialog-root`, `.lg-alert`, feuilles en verre). La barre doit être **au-dessus de tout** (fenêtres, Dock, notifications, contrôles de carte) **sauf** ces feuilles modales. Note les valeurs choisies dans le compte rendu.

### 2.3 Un élément de la barre (`.pl-mi`)

Tout élément cliquable de la barre (titre de menu, éléments de droite) est un vrai `<button type="button" class="pl-mi">` :
- `all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 7px; border-radius: 7px; white-space: nowrap; cursor: default;`
- Survol : `background: rgba(255,255,255,.55)`.
- Focus clavier : `:focus-visible { outline: 2px solid #0A84FF; outline-offset: 1px; }`.
- **Élément ouvert = « lentille »** (classe `is-open`) : `background: linear-gradient(180deg, rgba(255,255,255,.95), rgba(255,255,255,.66)); box-shadow: inset 0 1px 1px #fff, 0 1px 4px rgba(0,0,0,.14);`
- Titres de menus : `aria-haspopup="menu"`, `aria-expanded="true|false"`, `font-weight: 400` ; le premier (« Prime Logistics ») en `font-weight: 700`.

### 2.4 L'icône de l'appli (devant « Prime Logistics »)

Carré 16 × 16 px, `border-radius: 5px`, `background: linear-gradient(180deg, #FF6B6B, #B3141F)`, centré dedans cette épingle blanche :
```html
<svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="#fff"><path d="M12 22s-7-6.3-7-12a7 7 0 0 1 14 0c0 5.7-7 12-7 12z"/></svg>
```
Écart de 6 px entre l'icône et le texte (le `gap` du bouton).

### 2.5 Le panneau d'un menu déroulant (`.pl-menu`)

- `<div class="pl-menu pl-verre" role="menu" aria-label="<titre du menu>">`, `position: absolute; top: 30px; left: 0;` par rapport au titre (le titre est dans un conteneur `position: relative`).
- `min-width: 290px; border-radius: 11px; padding: 5px; box-sizing: border-box; font-size: 13px; font-weight: 400;`
- Classe commune `.pl-verre` (aussi pour tous les panneaux de droite) :
  `background: linear-gradient(160deg, rgba(250,250,252,.82), rgba(240,240,245,.7)); backdrop-filter: blur(30px) saturate(200%); -webkit-backdrop-filter: blur(30px) saturate(200%); box-shadow: inset 0 1px 1px rgba(255,255,255,.95), inset 0 0 0 .5px rgba(255,255,255,.7), 0 18px 50px rgba(0,0,0,.2), 0 0 0 .5px rgba(0,0,0,.1);`
- **Ligne d'entrée** : `<button type="button" class="pl-mi pl-menu__item" role="menuitem">`, `display: flex; width: 100%; height: 26px; gap: 0; padding: 0 9px 0 4px;` contenant dans l'ordre :
  1. colonne de coche : `<span class="pl-menu__coche">` `width: 18px; text-align: center; font-size: 12px;` → contient `✓` pour une option active, vide sinon ;
  2. libellé : `<span class="pl-menu__libelle">` `flex: 1` ;
  3. raccourci : `<span class="pl-menu__raccourci">` `color: #6E6E73; padding-left: 24px; letter-spacing: .04em;` (vide s'il n'y en a pas).
- Survol / ligne active au clavier : `background: rgba(255,255,255,.55)` (même effet que `.pl-mi:hover`).
- **Entrée grisée** : `aria-disabled="true"`, `color: rgba(0,0,0,.28)`, raccourci aussi à `rgba(0,0,0,.28)`, aucun survol, ignorée par les flèches, clic sans effet.
- **Séparateur** : `<div class="pl-menu__sep" role="separator">` `height: .5px; background: rgba(0,0,0,.13); margin: 5px 9px;`
- Si le panneau dépasse à droite de l'écran, il est décalé vers la gauche pour rester à 8 px du bord (même règle pour tous les panneaux de droite).

### 2.6 Comportement (identique à macOS)

- **Un seul panneau ouvert à la fois** dans toute la barre (menus de gauche ET panneaux de droite : Direct, Notifications, Utilisateur).
- Clic sur un titre fermé → ouvre ; clic sur le titre ouvert → ferme.
- Quand un menu est ouvert, **survoler un autre titre de menu l'ouvre** immédiatement (et ferme le précédent).
- Clic n'importe où ailleurs (y compris sur la carte) ou **Échap** → ferme, le focus revient sur le titre.
- Clavier dans un menu ouvert : **↑ / ↓** passent à l'entrée précédente / suivante (en sautant séparateurs et entrées grisées, en bouclant), **↩ (Entrée)** ou Espace choisit, **← / →** ouvrent le menu voisin (en bouclant). Entrée ou Espace sur un titre fermé ouvre le menu et met le focus sur la première entrée active.
- Choisir une entrée : le panneau se ferme d'abord, puis l'action est lancée.
- Pas d'animation d'ouverture (macOS ouvre sans fondu) ; fermeture immédiate.

Commit : `feat(barre-menus): structure et comportement de la barre`.

---

## Lot 3 — Raccourcis clavier

- Un seul écouteur `keydown` sur `document`, installé par `initBarreMenus()`, actif seulement si la barre est visible.
- Inactif si une feuille modale / alerte est ouverte (le même test que celui utilisé par les fenêtres pour Échap : cherche-le avec `rg -n "Escape" public/assets/js`).
- Si le focus est dans un champ (`input`, `textarea`, `select`, `[contenteditable]`) : seuls **⌘K** et **Échap** sont traités.
- Modificateur : sur Mac (`navigator.userAgentData?.platform` ou `navigator.platform` contient `Mac`) **⌘** = `metaKey` ; ailleurs **Ctrl** = `ctrlKey`. ⇧ = Maj, ⌥ = Alt, ⌃ = Ctrl (Mac).
- **Affichage des raccourcis dans les menus** : sur Mac exactement comme dans le tableau du lot 4 (`⌘N`, `⇧⌘N`, `⌥⌘R`, `⌃⌘F`…). Sur Windows / Linux, même raccourci écrit `Ctrl+N`, `Maj+Ctrl+N`, `Alt+Ctrl+R`, `Ctrl+,`, `Ctrl+←`, `Ctrl+/`, et **`F11`** pour le plein écran.
- Un raccourci reconnu fait `event.preventDefault()` puis lance la même action que l'entrée de menu (une entrée grisée ou masquée = raccourci ignoré). Certains raccourcis sont réservés par le navigateur (Ctrl+N, Ctrl+T, Ctrl+W, Ctrl+1…8) : s'ils ne remontent pas jusqu'à la page, c'est normal, **ne change pas** les raccourcis ; l'entrée de menu fonctionne au clic.

Commit avec le lot 4.

---

## Lot 4 — Contenu exact des menus de gauche

`—` = séparateur. « Grisée si absente » = règle du lot 1.

**Prime Logistics** (gras, avec l'icône du 2.4)
| Libellé | Raccourci | Action |
|---|---|---|
| À propos de Prime Logistics | | Ouvre la fenêtre « À propos » (4.1) |
| — | | |
| Réglages… | ⌘, | Écran Réglages (`SCREENS.SETTINGS`, comme le Dock) |
| — | | |
| Se déconnecter | ⇧⌘Q | Même action que le bouton de déconnexion des Réglages |

**Fichier**
| Libellé | Raccourci | Action |
|---|---|---|
| Nouvelle tournée libre | ⌘N | Même action que le bouton « Tournée libre » du Planning (grisée si absente) |
| Nouveau point | ⇧⌘N | Même action que le bouton d'ajout de l'écran Points |
| — | | |
| Importer Excel / CSV… | ⌘I | Comme l'icône Importer du Dock |
| Exporter les points… | | Export existant des points (grisée si absent) |
| Exporter le planning… | | Export existant du planning (grisée si absent) |
| — | | |
| Imprimer la feuille de route… | ⌘P | Grisée si aucune impression n'existe |

**Planning**
| Libellé | Raccourci | Action |
|---|---|---|
| Aujourd'hui | ⌘T | Ouvre le Planning sur la semaine en cours |
| Semaine précédente | ⌘← | `changerSemaine(-1)` (ouvre le Planning d'abord si besoin) |
| Semaine suivante | ⌘→ | `changerSemaine(1)` (idem) |
| — | | |
| Répartir automatiquement… | ⌥⌘R | Comme l'icône Répartir du Dock |
| Régler les problèmes (N) | | Ouvre la fenêtre des problèmes (même action que le bouton « Régler le problème »). N = compteur `problemes` de `bureau.compteurs` (le même que la pastille rouge du Dock). N = 0 → libellé « Régler les problèmes » sans parenthèses, entrée grisée. |
| — | | |
| Publier le planning | ⇧⌘P | Même fonction que le bouton « Publier le planning » (exportée) |

**Tournées**
| Libellé | Raccourci | Action |
|---|---|---|
| Tournées types | ⌘3 | `openTourTypes()` / icône Tournées du Dock |
| Nouvelle tournée type… | | Même action que le bouton de création de l'écran Tournées types |
| Tournées libres | | Vue existante des tournées libres (grisée si absente) |
| — | | |
| Historique | ⌘Y | `ouvrirHistorique()` |

**Points**
| Libellé | Raccourci | Action |
|---|---|---|
| Tous les points | ⌘4 | Écran Points |
| Ajouter un point… | | Même action que « Nouveau point » |
| — | | |
| Rechercher… | ⌘K | Ouvre l'écran Points puis met le focus dans `#lg-points-search` (texte sélectionné) |

**Affichage**
| Libellé | Raccourci | Action |
|---|---|---|
| Plan | | Choix exclusif avec Trafic, ✓ sur le choix actif. Grisés tous les deux si la bascule Plan/Trafic n'existe pas sur la carte du bureau. |
| Trafic | | idem |
| — | | |
| Afficher tous les points | | ✓ si actif. Bascule existante ; sinon ✓ affiché et entrée grisée. |
| Afficher les tracés des tournées | | idem |
| Centrer sur le dépôt | ⌘0 | `getMapInstance().flyTo([depotLat, depotLng], 13, { duration: .6 })` avec le dépôt de `getEntreprise()` ; grisée sans dépôt. `prefers-reduced-motion` → `setView` sans animation. |
| — | | |
| Plein écran | ⌃⌘F (Windows : F11) | `document.documentElement.requestFullscreen()` ; en plein écran le libellé devient « Quitter le plein écran » et appelle `document.exitFullscreen()`. Grisée si l'API n'existe pas. |

**Fenêtre**
| Libellé | Raccourci | Action |
|---|---|---|
| Réduire | ⌘M | Déclenche la pastille JAUNE de la fenêtre active (même code que le clic, `click()` sur le bouton) |
| Agrandir | | Déclenche la pastille VERTE de la fenêtre active |
| Remettre les fenêtres à leur place | | Dans `lg-windows.js`, exporte `reinitialiserFenetres()` : supprime la géométrie mémorisée (`STORAGE_KEY`) et réapplique la géométrie par défaut (x 16, y 44, largeur 392) à la fenêtre ouverte, sans animation si `prefers-reduced-motion`. |
| — | | |
| *liste des fenêtres* | | Une entrée par fenêtre du bureau visible ou réduite (`#bureau-root > .win`, non `hidden`), libellé = son `aria-label` (ex. « Suivi en direct », « Planning de la semaine »), **✓ sur la fenêtre active** (écran courant). Clic = la mettre au premier plan (même action que son icône du Dock). Aucune fenêtre : une entrée grisée « Aucune fenêtre ». |
| | | Fenêtre active = celle de `state.screen`. Réduire / Agrandir grisées s'il n'y en a pas. |

**Aide**
| Libellé | Raccourci | Action |
|---|---|---|
| Raccourcis clavier | ⌘/ | Fenêtre « Raccourcis clavier » (4.2) |
| Guide de démarrage | | Grisée (aucun guide n'existe) |
| Nouveautés de la version | | Fenêtre « Nouveautés » (4.3) |
| — | | |
| Contacter le support | | Grisée (aucune adresse de support n'est définie) |

### 4.1 / 4.2 / 4.3 — Les trois petites fenêtres de la barre

Toutes les trois : panneau `.pl-verre`, centré à l'écran (`position: fixed; left: 50%; top: 50%; transform: translate(-50%,-50%)`), `border-radius: 14px`, `padding: 20px`, au-dessus de la barre, `role="dialog" aria-modal="true"` avec `aria-labelledby` sur le titre, focus piégé avec `ui/focus-trap.js`, fermeture par Échap, clic en dehors ou bouton « Fermer ». Bouton « Fermer » en bas à droite : pilule noire `height: 32px; padding: 0 16px; border-radius: 999px; background: #1D1D1F; color: #fff; font-size: 13px; font-weight: 600;`. Pas de voile sombre derrière.

- **4.1 À propos** — largeur 320 px, contenu centré, de haut en bas (écarts 6 px) : icône 64 × 64 px `border-radius: 15px` même dégradé rouge que 2.4 avec l'épingle blanche en 36 px ; « Prime Logistics » 17 px 700 ; « Version 1.3.3 (v133) » 12.5 px `#6E6E73` (texte construit avec `VERSION_APPLI` et `$assetVersion` lu dans l'URL d'un script `?v=` ou passé par `document.body.dataset` s'il existe déjà) ; « Développé par Prime Vision Solutions · 2026 » 12 px `#6E6E73` ; puis le bouton « Fermer » centré (marge haute 14 px).
- **4.2 Raccourcis clavier** — largeur 460 px, titre « Raccourcis clavier » 15 px 700, puis un bloc par menu (Prime Logistics, Fichier, Planning, Tournées, Points, Affichage, Aide, plus « Barre » avec ⌘K Rechercher et ⌘2 Ouvrir le Suivi en direct et ⇧⌘R Centrer la carte sur les retards) : nom du menu 11 px 600 `#6E6E73` en majuscules, puis lignes 13 px de 26 px de haut « libellé … raccourci » (raccourci aligné à droite, `#6E6E73`, écrit selon le système comme au lot 3). Seules les entrées non grisées et non masquées. Corps défilant si plus haut que `calc(100vh - 160px)`.
- **4.3 Nouveautés** — largeur 360 px, titre « Nouveautés de la version 1.3.3 » 15 px 700, puis 3 lignes 13 px avec une puce `•` :
  « Barre de menus façon macOS avec raccourcis clavier. » · « Suivi en direct, livraisons, échecs, trafic et météo visibles en permanence. » · « Centre de notifications du bureau. » ; puis « Fermer ».

Commit : `feat(barre-menus): menus, raccourcis et fenêtres d'aide`.

---

## Lot 5 — Données en direct de la barre (Direct, Livrés, Échecs, Trafic)

### 5.1 Source des données : aucun nouvel appel

- La barre utilise **uniquement l'action existante `live.today`** (même réponse que le Suivi en direct : `tours[]` avec `statut` `en_cours | pas_partie | terminee`, `en_pause`, `pause_depuis`, `compteurs {total, livres, echecs, sautes}`, `ecart_min`, `depart_prevu`, `chauffeur {nom}`, `tournee_type {nom}`, `position`, `plan`, `arrets[]`).
- Dans `menubar-donnees.js` :
  - `publierLive(data)` : enregistre la dernière réponse + l'heure de réception, prévient les abonnés.
  - `abonnerLive(callback)` → renvoie une fonction de désabonnement.
  - `demarrerLiveBarre()` / `arreterLiveBarre()` : appel `apiRequest('live.today')` toutes les **30 s**, SEULEMENT si la barre est visible, `document.visibilityState === 'visible'` **et que le Suivi en direct n'est pas déjà en train d'interroger le serveur** ; appel immédiat au retour au premier plan.
- Dans `live-direct.js` : après un `live.today` réussi dans `chargerEnDirect`, ajoute `publierLive(data)` ; dans `demarrerEnDirect` / `arreterEnDirect`, signale à `menubar-donnees.js` que le Suivi en direct interroge / n'interroge plus (fonction `signalerEnDirectActif(bool)`). Ainsi il n'y a jamais deux interrogations en parallèle (limite serveur : 30/min).
- Erreur réseau : on garde les dernières données affichées, sans message dans la barre (la synchro du lot 7 montre l'état hors ligne).

### 5.2 Fonctions pures (testées au lot 9)

Dans `menubar-donnees.js`, exportées :
- `resumeLive(tours, maintenant)` →
  `{ enCours, retards, livres, total, echecs, traficMin, lignes }` :
  - `enCours` = nombre de tournées `statut === 'en_cours'` ;
  - `retards` = tournées en cours, pas en pause, en retard selon **`estEnRetard(ecart_min)` de `ui/ecart.js`** (même règle que le Suivi en direct) ;
  - `livres` = somme des `compteurs.livres` ; `total` = somme des `compteurs.total` (toutes les tournées du jour) ; `echecs` = somme des `compteurs.echecs` ;
  - `traficMin` = voir 5.6 ;
  - `lignes` = une ligne par tournée (5.3, ordre : en cours triées par nom de tournée, puis pas parties par heure de départ, puis terminées).
- `nomCourtTournee(nom)` : `Tournée 1` → `T1` (expression `/^tourn[ée]e\s*(\d+)/i`) ; sinon le nom tel quel, coupé à 14 caractères avec `…`.
- `formaterDateBarre(date)` (5.11 du lot 7) et `formaterIlYa(ms)` (lot 7).

### 5.3 « Direct » (1er élément à droite)

Bouton `.pl-mi`, `aria-haspopup="dialog"`, `aria-expanded`, contenu dans l'ordre :
1. point 7 × 7 px rond `#FF3B30`, animation `pl-pulse 1.8s infinite` :
   ```css
   @keyframes pl-pulse { 0%{box-shadow:0 0 0 0 rgba(255,59,48,.55)} 70%{box-shadow:0 0 0 6px rgba(255,59,48,0)} 100%{box-shadow:0 0 0 0 rgba(255,59,48,0)} }
   ```
   Aucune tournée en cours : point `#8E8E93`, sans animation. `prefers-reduced-motion: reduce` : jamais d'animation.
2. « **3 en cours** » (`font-weight: 600`) ;
3. « · » en `#8E8E93` ;
4. « **1 retard** » en `#B42318`, `font-weight: 600` (« 2 retards » au pluriel). **Les points 3 et 4 sont masqués s'il n'y a aucun retard.**
- Aucune tournée du jour : le bouton affiche seulement le point gris + « Aucune tournée ».
- `aria-label` : « Suivi en direct : 3 tournées en cours, 1 en retard ».

**Panneau « Suivi en direct »** (clic sur le bouton) : `.pl-verre`, `position: absolute; top: 30px; left: 0;` (règle des 8 px du bord), `width: 360px; border-radius: 14px; padding: 12px; font-size: 13px;`, contenu :
1. En-tête (`display: flex; justify-content: space-between; align-items: baseline; padding: 0 4px 10px`) : « Suivi en direct » 14 px 700 ; à droite « mis à jour à l'instant » 11.5 px `#6E6E73` (< 10 s), sinon « mis à jour il y a 25 s » / « il y a 2 min ». Rafraîchi chaque seconde tant que le panneau est ouvert.
2. 4 chiffres : grille `repeat(4, minmax(0,1fr))`, `gap: 6px`, `margin-bottom: 10px` ; chaque case `background: rgba(255,255,255,.6); border-radius: 10px; padding: 7px 8px; box-shadow: inset 0 1px 1px rgba(255,255,255,.9);` avec le nombre 18 px 700 puis le libellé 11 px `#6E6E73` :
   En cours (`#1D1D1F`) · Livrées (`#248A3D`) · Échecs (`#B42318`) · Retard (`#9A5200`).
3. Liste des tournées : bloc `background: rgba(255,255,255,.55); border-radius: 12px; overflow: hidden;` `max-height: 280px; overflow-y: auto`. Chaque ligne est un `<button>` pleine largeur (clic = ouvre le détail de cette tournée dans le Suivi en direct : `setState({ screen: SCREENS.EN_DIRECT, enDirectDetailId: tour.id })` ; une tournée « pas partie » ouvre seulement le Suivi en direct), `display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-bottom: .5px solid rgba(0,0,0,.08);` (pas de bordure sur la dernière), survol `rgba(255,255,255,.55)` :
   - pastille ronde 9 px de la **couleur de la tournée** (`couleurTournee()` de `bureau-format.js`) ;
   - au centre (`flex: 1; min-width: 0`) : ligne 1 en flex `space-between`, 12.5 px : « **T1 · Karim B.** » (600 ; `nomCourtTournee` + `nomCourt(chauffeur.nom)`) et à droite « 9/12 » `#6E6E73` (faits = livrés + échecs + sautés / total) ; ligne 2 : barre de progression `height: 4px; border-radius: 2px; background: rgba(0,0,0,.08); margin-top: 5px;` remplie à `faits/total` de la couleur de la tournée ;
   - à droite, pastille d'état `font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 999px; white-space: nowrap;` :
     | État | Texte | Couleur texte | Fond |
     |---|---|---|---|
     | Terminée | « Terminée » | `#3A3A3C` | `rgba(0,0,0,.07)` |
     | En pause | « En pause · 14 min » (depuis `pause_depuis`) | `#9A5200` | `rgba(255,149,0,.14)` |
     | En retard (`estEnRetard`) | « Retard 12 min » | `#B42318` | `rgba(194,49,43,.12)` |
     | En avance (même seuil que `ui/ecart.js` pour « En avance ») | « Avance 6 min » | `#0A5FC4` | `rgba(10,132,255,.13)` |
     | À l'heure (sinon) | « À l'heure » | `#1E7A35` | `rgba(36,138,61,.13)` |
     | Pas partie | « Départ 05:30 » (heure de `depart_prevu`, 24 h) | `#6E6E73` | `rgba(0,0,0,.05)` |
     Minutes avec `Math.round(Math.abs(ecart_min))` ; au-delà de 60 min, format de `formaterDuree` de `ui/ecart.js` (« Retard 1 h 10 min »).
4. Filet `height: .5px; background: rgba(0,0,0,.12); margin: 10px 4px 6px;`
5. 3 actions (boutons `.pl-mi` pleine largeur, `height: 28px; justify-content: space-between; font-size: 13px;`, raccourci à droite `#6E6E73`) :
   - « Ouvrir le Suivi en direct » ⌘2 → `setState({ screen: SCREENS.EN_DIRECT, enDirectDetailId: null })` ;
   - « Centrer la carte sur les retards » ⇧⌘R → `fitBounds` sur les `position {lat,lng}` des tournées en retard (padding 80 px, `maxZoom: 14`) ; grisée s'il n'y en a aucune ;
   - « Couper les alertes pendant 1 h » → enregistre `Date.now() + 3 600 000` dans `localStorage['pl.bureau.alertesCoupees.v1']` (try/catch). Tant que c'est actif, le libellé devient « Réactiver les alertes » avec à droite « jusqu'à 11:52 » (`#6E6E73`), et un clic l'efface. Effet : dans `live-direct.js`, `afficherNotificationEchec` ne montre plus la notification d'échec (ajoute `if (alertesCoupees()) return false;` en tête, fonction exportée par `menubar-notifs.js`). Les notifications du lot 7 continuent d'arriver dans le centre de notifications, sans clignotement.
   Ces 3 raccourcis (⌘2, ⇧⌘R) sont actifs même panneau fermé.

### 5.4 « Livrés du jour »

Bouton `.pl-mi` (clic = ouvre le Suivi en direct), contenu : anneau 15 px puis « **38**/52 livrés » (38 en `font-weight: 600`, le reste normal).
```html
<svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="none" stroke="rgba(0,0,0,.14)" stroke-width="2.4"/><circle cx="8" cy="8" r="6" fill="none" stroke="#248A3D" stroke-width="2.4" stroke-dasharray="{rempli} 40" stroke-linecap="round" transform="rotate(-90 8 8)"/></svg>
```
`{rempli}` = `37.7 × livres / total` (arrondi à 0,1). `livres = 0` → n'affiche pas le 2e cercle. `aria-label` : « 38 livraisons sur 52 effectuées ». **Masqué si `total = 0`.**

### 5.5 « Échecs »

Bouton `.pl-mi` (clic = ouvre le Suivi en direct), triangle puis nombre en `#B42318` 600 :
```html
<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#B42318" stroke-width="2.2" stroke-linejoin="round"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/></svg>
```
`aria-label` : « 2 échecs aujourd'hui » (« 1 échec aujourd'hui »). **Masqué si 0.**

### 5.6 « Trafic »

- Valeur = moyenne, sur les tournées `en_cours`, du retard dû au trafic **déjà calculé par TomTom et déjà présent dans le `plan`** de la tournée (`trafficDelayS` : cherche où il se trouve dans le plan avec `rg -n "trafficDelayS" public/assets/js src` — `plan.trafficDelayS` ou `plan.prediction.trafficDelayS`). Seules les tournées qui ont une valeur numérique comptent. **Aucune requête TomTom en plus.** `traficMin = Math.round(moyenne / 60)`.
- **Masqué** si aucune tournée en cours ou aucune valeur disponible.
- Élément non cliquable : `<span class="pl-mi pl-mi--info" role="img" aria-label="Trafic : 9 minutes de plus en moyenne">` (sans survol).
- Contenu : petit feu tricolore puis « +9 min » en `#9A5200` 600 :
  ```html
  <svg aria-hidden="true" width="9" height="15" viewBox="0 0 9 15"><rect x=".5" y=".5" width="8" height="14" rx="3" fill="#2c2c2e"/><circle cx="4.5" cy="4" r="1.6" fill="#FF3B30"/><circle cx="4.5" cy="7.5" r="1.6" fill="#FFB020"/><circle cx="4.5" cy="11" r="1.6" fill="#555"/></svg>
  ```
- Si `traficMin < 1` : texte « Fluide » en `#248A3D` 600, feu avec rouge et orange éteints (`#555`) et le cercle du bas en `#34C759` ; `aria-label` « Trafic fluide ».

Commit : `feat(barre-menus): suivi en direct, livraisons, échecs et trafic`.

---

## Lot 6 — Météo (seul nouvel appel réseau, côté serveur)

### 6.1 Serveur

- Fournisseur : **OpenWeatherMap, offre gratuite** (API « Current weather » `https://api.openweathermap.org/data/2.5/weather` et « 5 day / 3 hour forecast » `https://api.openweathermap.org/data/2.5/forecast`, paramètres `lat`, `lon`, `units=metric`, `lang=fr`, `appid`). **Interdit : Open-Meteo** (gratuit seulement en usage non commercial) et l'API « One Call 3.0 » (carte bancaire).
- `config/config.example.php` (JAMAIS `config/config.php`) : nouvelle section
  ```php
  'meteo' => [
      // Clé OpenWeatherMap (offre gratuite). Vide = météo masquée dans la barre.
      // Hamdi vérifie les conditions d'usage commercial avant de la renseigner.
      'openweathermap_key' => '',
      'cache_ttl_s'        => 1800,
  ],
  ```
  + une entrée de limite pour `meteo.depot` dans `rate_limit` (même forme que les autres lectures, 20/min).
- `src/Api/Metier/Meteo.php`, requis dans `src/Api/metier.php` ; action `meteo.depot` ajoutée à `Roles::ACTIONS` avec `self::ENCADREMENT`.
  - Position = dépôt de l'entreprise de la session (`depot_lat`, `depot_lng`, lus comme dans `Reglages.php`).
  - Pas de clé, pas de dépôt, ou erreur du fournisseur → `Response::success(['disponible' => false])`. Jamais d'erreur 500 pour la météo.
  - Cache **partagé** avec `src/Support/FileCache.php`, clé `meteo:` + lat et lng arrondis à 2 décimales, durée `cache_ttl_s` (30 min) ; un échec est mis en cache 5 min. Appels HTTP avec le client HTTP existant du projet (`src/Support/HttpClient.php`), délai max 4 s pour chacun.
  - Réponse :
    ```json
    { "disponible": true, "temperature": 7, "icone": "pluie", "description": "pluie légère", "prevision": "pluie vers 14 h" }
    ```
    - `temperature` = `round(main.temp)` ;
    - `icone` depuis `weather[0].id` : 2xx → `orage` ; 3xx et 5xx → `pluie` ; 6xx → `neige` ; 7xx → `brouillard` ; 800 → `soleil` ; 801–802 → `eclaircies` ; 803–804 → `nuages` ;
    - `description` = `weather[0].description` (déjà en français) ;
    - `prevision` : parmi les 4 premiers créneaux de `forecast` (12 h), le premier dont la catégorie est `pluie`, `neige` ou `orage` alors que la catégorie actuelle est différente → « pluie vers 14 h » / « neige vers 9 h » / « orage vers 17 h » (heure locale Europe/Paris, format « 14 h ») ; si la catégorie actuelle est déjà pluie/neige/orage → « pluie en cours » (etc.) ; sinon `null`.
  - Ne journalise jamais la clé ni les coordonnées.
- Test : `tests/MeteoTest.php` sur le modèle des tests existants avec client HTTP simulé (aucun appel réseau) : sans clé → `disponible: false` ; réponse simulée pluie → icône `pluie`, `prevision` correcte ; deux appels → un seul appel HTTP (cache) ; erreur HTTP → `disponible: false`.

### 6.2 Barre

- Appel `apiRequest('meteo.depot')` à l'affichage de la barre, puis toutes les 30 min (barre visible et page visible seulement).
- `disponible: false` → **élément masqué**.
- Élément non cliquable `<span class="pl-mi pl-mi--info" role="img">`, icône 16 px puis « 7° » (normal, `#1D1D1F`).
- `aria-label` = « Météo : 7 degrés, pluie vers 14 h » (avec `prevision`) ou « Météo : 7 degrés, pluie légère » (avec `description`), et `title` = le même texte.
- Icônes (toutes `width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1d1d1f" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"`), chemins exacts :
  - `pluie` : `<path d="M7 15a4 4 0 1 1 1-7.9A5 5 0 0 1 18 9a3 3 0 0 1 0 6z"/><path d="M9 18l-1 2M13 18l-1 2M17 18l-1 2"/>`
  - `nuages` : `<path d="M7 18a4.5 4.5 0 1 1 1.2-8.8A6 6 0 0 1 19.5 11 3.5 3.5 0 0 1 18 18z"/>`
  - `eclaircies` : `<path d="M8 3v1.5M3.5 8H2M4.2 4.2l1 1M12.5 5.2l1-1"/><path d="M5.6 10.5A3.5 3.5 0 0 1 11.4 6"/><path d="M8 20a3.5 3.5 0 1 1 .9-6.9A4.5 4.5 0 0 1 17.5 14 3 3 0 0 1 17 20z"/>`
  - `soleil` : `<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>`
  - `neige` : `<path d="M7 15a4 4 0 1 1 1-7.9A5 5 0 0 1 18 9a3 3 0 0 1 0 6z"/><path d="M9 18.5h.01M13 18.5h.01M17 18.5h.01M11 21h.01M15 21h.01"/>`
  - `orage` : `<path d="M7 15a4 4 0 1 1 1-7.9A5 5 0 0 1 18 9a3 3 0 0 1 0 6z"/><path d="M13 15l-2 3.5h3L12 22"/>`
  - `brouillard` : `<path d="M4 9h16M3 13h18M5 17h14"/>`

Commit : `feat(barre-menus): météo du dépôt (OpenWeatherMap, cache serveur 30 min)`.

---

## Lot 7 — Synchro, notifications, recherche, utilisateur, date

### 7.1 « Synchro » (2 états)

- Dans `connectivite.js` : `signalerSuccesReseau()` mémorise aussi `Date.now()` ; exporte `derniereReussiteReseau()` (ou `null`). La barre écoute `surConnectivite()` et rafraîchit l'affichage toutes les 10 s.
- **En ligne** : bouton `.pl-mi`, icône seule (nuage + coche verte) :
  ```html
  <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18a4.5 4.5 0 1 1 1.2-8.8A6 6 0 0 1 19.5 11 3.5 3.5 0 0 1 18 18z" stroke="#1d1d1f"/><path d="M9.5 13.5l2 2 3.5-3.5" stroke="#248A3D"/></svg>
  ```
  `aria-label` et `title` : « Synchronisé il y a 12 s » (< 60 s), « Synchronisé il y a 3 min », « Synchronisé » si aucune date.
- **Hors ligne** (`estEnLigne() === false`) : nuage orange barré + « Hors ligne · 3 » en `#9A5200` 600 :
  ```html
  <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#B25E00" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18a4.5 4.5 0 1 1 1.2-8.8A6 6 0 0 1 19.5 11 3.5 3.5 0 0 1 18 18z"/><path d="M4 4l16 16"/></svg>
  ```
  N = `await nombreEnAttente()` (`sync-queue.js`, le mode hors ligne existant). N = 0 → texte « Hors ligne » sans « · N ». `aria-label` : « Hors ligne, 3 modifications en attente ».
- Clic (les 2 états) : `forcerReconnexion()` de `connectivite.js` ; pendant la vérification l'icône passe à `opacity: .5`, bouton `aria-busy="true"`.

### 7.2 Filet

`<span aria-hidden="true">` `width: .5px; height: 14px; background: rgba(0,0,0,.2); margin: 0 4px;`

### 7.3 « Notifications » (centre de notifications de la barre)

**Source** (dans `menubar-notifs.js`, abonné à `abonnerLive`) : il n'existe pas de notifications serveur pour l'encadrement (`notifications.unread` est réservé au chauffeur) → **on ne crée aucune table ni aucune action serveur**. Les notifications sont déduites des réponses `live.today` successives :
| Type | Quand | Clé de dédoublonnage |
|---|---|---|
| Échec de livraison | un arrêt passe à `statut === 'echec'` | `echec:<arret.id>` |
| Retard | une tournée en cours (pas en pause) devient `estEnRetard(ecart_min)` | `retard:<tour.id>:<date du jour>` (une fois par tournée et par jour) |
| Tournée terminée | une tournée passe à `statut === 'terminee'` | `terminee:<tour.id>` |

- Mémoire : `localStorage['pl.bureau.notifs.v1.<id utilisateur>']` (try/catch) = `{ items: [...], cles: [...] }` ; 50 notifications au maximum (les plus anciennes supprimées), suppression de celles de plus de 48 h. Une clé déjà vue ne crée jamais une 2e notification.
- Premier chargement de la session : les échecs et tournées terminées déjà présents sont ajoutés (avec l'heure réelle : `fin_sur_place` / `arrivee_reelle` de l'arrêt, `fin_reelle` de la tournée), **marqués lus sauf les échecs** (non lus).
- Contenu d'une notification :
  | Type | Titre | Détail | Carré d'icône |
  |---|---|---|---|
  | Échec | « Échec de livraison · T2 » | « Pharmacie du Centre — client absent » (`arret.nom` — `motif_echec` tel qu'enregistré ; sans motif : seulement le nom) | `linear-gradient(180deg,#FF6B6B,#B3141F)` |
  | Retard | « Retard · T2 » | « Retard 12 min — Sofia R. » | `linear-gradient(180deg,#FFD866,#F59E0B)` |
  | Terminée | « Tournée terminée · T4 » | « Inès D. — 11/11 livrés » | `linear-gradient(180deg,#5FDB7E,#1E9E43)` |
  Dans chaque carré (30 × 30 px, `border-radius: 8px`), un glyphe blanc 16 px centré, `fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"` : échec `<path d="M7 7l10 10M17 7L7 17"/>` ; retard `<circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l3 2"/>` ; terminée `<path d="M6 12.5l4 4 8-9"/>`.

**Bouton** : `.pl-mi`, `position: relative`, cloche 15 px :
```html
<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="#1d1d1f"><path d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6zM10 19a2 2 0 0 0 4 0z"/></svg>
```
Pastille du nombre non lu : `position: absolute; top: 1px; right: 2px; min-width: 14px; height: 14px; padding: 0 3px; box-sizing: border-box; border-radius: 7px; background: #FF3B30; color: #fff; font-size: 9.5px; font-weight: 700; display: flex; align-items: center; justify-content: center;` — « 9+ » au-delà de 9, **masquée à 0**. `aria-label` : « Notifications, 3 non lues » (ou « Notifications »).

**Panneau « Notifications »** : `.pl-verre`, `top: 30px`, aligné à droite du bouton (règle des 8 px du bord), `width: 340px; border-radius: 14px; padding: 10px; font-size: 13px;`, `max-height: calc(100vh - 120px)` avec défilement :
1. En-tête flex `space-between`, `padding: 2px 6px 8px` : « Notifications » 14 px 700 ; à droite bouton texte « Tout effacer » 12 px `#0A6CE0` (masqué si vide).
2. Une carte par notification (plus récente en haut) : `<button>` pleine largeur, `display: flex; gap: 10px; padding: 9px; border-radius: 10px; background: rgba(255,255,255,.55); margin-bottom: 6px; text-align: left;`, survol `rgba(255,255,255,.75)` :
   - carré d'icône 30 px (`flex: none`) ;
   - à droite (`flex: 1; min-width: 0`) : ligne 1 flex `space-between` : titre 600 et temps « il y a 4 min » 11 px `#6E6E73` ; ligne 2 : détail 12.5 px `#3A3A3C`, `margin-top: 2px`, coupé sur une ligne avec `…`.
   - Non lue : petit point 7 px `#0A84FF` à gauche du titre (`margin-right: 5px`).
   - Clic : marque lue, ferme le panneau, ouvre le détail de la tournée dans le Suivi en direct (`setState({ screen: SCREENS.EN_DIRECT, enDirectDetailId: <id tournée> })`).
3. Vide : « Aucune notification » centré, 13 px `#6E6E73`, `padding: 18px 0`.
- Ouvrir le panneau marque toutes les notifications comme lues après 1 s (la pastille disparaît).
- Temps relatif (`formaterIlYa`) : < 1 min « à l'instant », < 60 min « il y a N min », < 24 h « il y a N h », sinon « hier ». Mis à jour à chaque rafraîchissement.

### 7.4 « Recherche » ⌘K

Bouton `.pl-mi`, `aria-label="Rechercher (Commande K)"` (Windows : « Rechercher (Ctrl+K) »), loupe :
```html
<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#1d1d1f" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-4.5-4.5"/></svg>
```
Clic = même action que Points › Rechercher… (lot 4).

### 7.5 « Pastille utilisateur »

Bouton `.pl-mi` avec `padding: 0 4px`, contenant un rond 20 × 20 px `border-radius: 50%; background: linear-gradient(180deg,#8E8CF5,#5856D6); color: #fff; font-size: 9.5px; font-weight: 700;` centré, avec les **initiales** de l'utilisateur connecté (2 lettres, majuscules : première lettre du prénom + première lettre du nom ; un seul mot → 2 premières lettres). `aria-label` : « Hamdi Souissi, administrateur » (rôle : « administrateur » / « dispatcher »).
Panneau (menu `.pl-menu`, aligné à droite, `min-width: 220px`) :
1. ligne d'en-tête non cliquable, `padding: 6px 9px 4px 22px` : nom complet 13 px 600, en dessous rôle 12 px `#6E6E73` (« Administrateur » / « Dispatcher ») ;
2. séparateur ;
3. « Réglages… » ⌘, ;
4. « Se déconnecter » ⇧⌘Q.
Même comportement clavier que les menus de gauche.

### 7.6 « Date et heure »

`<span class="pl-mi pl-mi--info">` non cliquable, `font-size: 13px`, texte « sam. 12 déc.  10:52 » : jour court + jour du mois + mois court (`Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })`), **une espace insécable** puis une espace, puis l'heure `HH:MM` **24 h** (`hour: '2-digit', minute: '2-digit', hourCycle: 'h23'`). `aria-label` : « samedi 12 décembre, 10:52 ». Mise à jour **au changement de minute** (premier minuteur calé sur la prochaine minute pleine, puis toutes les 60 s).

Commit : `feat(barre-menus): synchro, notifications, recherche, utilisateur et date`.

---

## Lot 8 — Décalages, largeurs, accessibilité

1. **Tout ce qui est en haut du bureau passe sous la barre** (sur ordinateur, `body.role-bureau` uniquement) :
   - `lg-windows.js` : `HAUT_MIN = 8` devient `40` (32 + 8) : une fenêtre ne peut plus remonter sous la barre (glisser, agrandir, restaurer une géométrie mémorisée).
   - Les fenêtres (top 44 px par défaut et agrandies) restent à 44 px : rien à changer.
   - `.lg-notification` (notification de verre) : `top: 40px` sur ordinateur dans `body.role-bureau`.
   - Cherche les autres éléments fixes du bureau dont le `top` est < 40 px sur ordinateur (`rg -n "top:" public/assets/css/liquid-glass.css` dans les blocs `@media (min-width: 1024px)` et `body.role-bureau` : retour « En direct », contrôles de carte, bascule Plan/Trafic, bandeaux) et ajoute 32 px. Liste-les dans le compte rendu.
   - La carte reste en plein écran **sous** la barre (on la voit à travers le verre). Ne touche pas au cadrage de la carte.
2. **Largeur** : tout doit tenir à 1280 px. En dessous, on masque dans cet ordre :
   - `@media (max-width: 1279px)` : Météo masquée ;
   - `@media (max-width: 1179px)` : Trafic masqué aussi ;
   - `@media (max-width: 1099px)` : le mot « livrés » masqué aussi (il reste « 38/52 », l'`aria-label` ne change pas).
   Contrôle visuel à 1024, 1100, 1180, 1280 et 1440 px de large : aucun chevauchement entre la gauche et la droite, rien sur deux lignes.
3. **Accessibilité** : textes ≥ 4,5:1 sur le verre (déjà le cas avec les couleurs données), `aria-expanded` à jour, focus visible partout, `prefers-reduced-motion` = pas de pulsation, pas de `flyTo` animé.
4. **Performances** : aucun minuteur quand la barre est masquée ou la page cachée ; un seul `setInterval` par minuteur ; les mises à jour modifient le texte des éléments existants (pas de reconstruction complète de la barre à chaque rafraîchissement, sauf les listes des panneaux ouverts).

Commit : `feat(barre-menus): décalages, largeurs et accessibilité`.

---

## Lot 9 — Tests, vérification, compte rendu

1. Tests JS `tests/menubar.test.mjs` (même style que `tests/ecart.test.mjs`) sur les fonctions pures : `resumeLive` (en cours, retards avec et sans pause, livrés/total, échecs, trafic moyen avec tournées sans valeur, `traficMin` arrondi), `nomCourtTournee`, `formaterDateBarre` (« sam. 12 déc. 10:52 », 24 h), `formaterIlYa`, dédoublonnage des notifications (même échec reçu deux fois = une seule notification ; retard une fois par jour ; limite 50 ; purge 48 h).
2. `tests/MeteoTest.php` (lot 6).
3. Lance toute la suite PHP et JS (commandes : 10 premières lignes de `docs/TESTS.md`). Tout doit passer. Un test existant qui échoue n'est **jamais affaibli** : tu me le signales.
4. Contrôle visuel unique (navigateur intégré ou script Playwright du dépôt, base de TEST, serveur local), connecté en administrateur, en 1440 × 900 : barre fermée ; menu Fichier ouvert ; panneau Suivi en direct ouvert ; panneau Notifications ouvert ; état hors ligne ; largeur 1100 px. Captures enregistrées dans un fichier, pas de vidéo. Vérifie aussi : mobile (390 px) = aucune barre ; chauffeur = aucune barre ; « Voir en tant que » = aucune barre.
5. `CHANGELOG.md` section `[1.3.3]` complétée (une puce par lot, fichiers principaux, « Aucune migration »). Paragraphe daté ajouté à `docs/JOURNAL.md` avec `Add-Content` (sans le lire).
6. Compte rendu final (`/pl-rapport`), court :
   - résultat de l'étape 0 (commit fait ou non, push de `v1.3` OK, branche `v1.3.3` créée) ;
   - le tableau d'inventaire du lot 1 (entrée → fonction / grisée / masquée) ;
   - où se trouve `trafficDelayS` dans le plan ;
   - valeurs de z-index choisies et éléments décalés de 32 px ;
   - résultats des tests ;
   - liste des fichiers créés et modifiés ;
   - **à faire par Hamdi en production** : ajouter dans `config/config.php` la section `meteo` (avec sa clé OpenWeatherMap après vérification des conditions d'usage commercial) et la limite `meteo.depot` ; aucune migration SQL ;
   - liste des fichiers à déposer sur IONOS avec FileZilla ;
   - tout écart par rapport à ce document, avec la raison.

Ne pousse rien après l'étape 0. Hamdi poussera la branche `v1.3.3` lui-même.
