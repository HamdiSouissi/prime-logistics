# Prime Logistics — V1.4 · Sélectionner et supprimer plusieurs tournées (onglet Tournées) + commit de tout le travail en cours

Tu travailles dans `C:\laragon\www\prime-logistics-v1.1`, branche `v1.4`. Lis d'abord `AGENTS.md` et respecte toutes ses règles.

Règles de ce lot (obligatoires) :
- **Aucun test** : tu n'écris, ne modifies et ne lances aucun test.
- **Aucun `git push`.**
- **N'invente rien** : ni texte, ni couleur, ni taille, ni comportement absent de ce document. Les textes entre guillemets se recopient **exactement**. En cas de doute, arrête-toi et pose UNE question courte.
- **Ne touche à aucun fichier déjà modifié et non commité** (liste en section 5) sauf `index.php`, `sw.js` (versions) et `map.js` (section 2.6) aux endroits précis indiqués ici. Ces fichiers contiennent des corrections faites par Claude : garde-les telles quelles.
- Côté chauffeur : aucun changement.
- Version des fichiers servis +1 : `$assetVersion` dans `public/index.php` ET `ASSET_VERSION` dans `public/sw.js` passent de `v160` à `v161`, et `VERSION` dans `sw.js` de `prime-v160` à `prime-v161` (si les valeurs actuelles sont différentes, ajoute +1 et garde-les identiques).

---

## 1. Ce qu'on ajoute

Dans la fenêtre **« Tournées types »** de l'onglet Tournées (admin et dispatcher, ordinateur et mobile : `renderTourTypesBureau(root)` dans `public/assets/js/screens/tourtypes.js`), on peut **sélectionner plusieurs tournées et les supprimer en une fois**.

Le fonctionnement et l'apparence sont **exactement ceux du mode sélection de l'Historique**, déjà en place dans `public/assets/js/screens/historique.js` (fonctions `entrerModeSelection`, `sortirModeSelection`, `basculerSelection`, `basculerSelectionComplete`, `actionsTitreListe`, `actionsTitreSelection`, `barreActionSelection`, `rondSelection`, `iconeCocheSelection`, `confirmerSuppressionSelection`). Lis ces fonctions et **reproduis-les** dans `tourtypes.js` (copie adaptée, préfixe de noms en français si besoin), sans modifier `historique.js`.

---

## 2. Comportement détaillé

### 2.1 Barre de titre de la fenêtre « Tournées types »
- **Mode normal** : à droite, à gauche du bouton existant « Nouvelle », un bouton texte **« Sélectionner »** (même classe et même style que le bouton « Sélectionner » de l'Historique : `hi-export`, dans un conteneur `hi-tb-actions`). Il n'apparaît que s'il y a au moins une tournée dans la liste.
- **Mode sélection** : le bouton « Nouvelle » et « Sélectionner » sont remplacés par deux boutons texte, dans cet ordre : **« Tout sélectionner »** (devient **« Tout désélectionner »** quand toutes les lignes visibles sont cochées ; classe `hi-tout`) puis **« Terminé »** (classe `hi-termine`, sort du mode sélection).
- La touche **Échap** sort du mode sélection (comme dans l'Historique : écouteur `keydown` ajouté à l'entrée, retiré à la sortie).

### 2.2 Lignes des tournées
- En mode sélection, chaque ligne de tournée affiche **à gauche, avant la pastille de couleur**, le rond de sélection de l'Historique (`hi-sel-rond`, `is-cochee` + coche blanche quand cochée). Le chevron de droite est masqué.
- Un clic sur la ligne **coche/décoche** la tournée (au lieu d'ouvrir son détail). La ligne cochée prend la classe `is-cochee` (même fond bleu léger que l'Historique). La ligne garde son `aria-label`, complété par `aria-pressed="true|false"`.
- **« Tout sélectionner »** coche toutes les tournées **visibles** (celles qui correspondent à la recherche en cours). La recherche reste utilisable en mode sélection ; une tournée cochée puis masquée par la recherche reste cochée.
- En mode sélection, la section **« POINTS DE LIVRAISON »** (Tous les points, Importer une liste) est masquée.
- La sélection est vidée à la sortie du mode et quand la fenêtre se ferme.

### 2.3 Barre d'action du bas
Identique à `barreActionSelection()` de l'Historique (classes `hi-barre-selection`, `hi-barre-selection__compte`, `hi-barre-selection__supprimer`, mêmes animations d'entrée et de sortie `is-sortie`) :
- Texte à gauche : **« Aucune tournée sélectionnée »** · **« 1 tournée sélectionnée »** · **« N tournées sélectionnées »**.
- Bouton rouge à droite : **« Supprimer »**, désactivé quand rien n'est coché.

### 2.4 Confirmation
Au clic sur « Supprimer », `ouvrirAlerte()` (`ui/lg-alert.js`) — sur ordinateur elle s'affichera automatiquement dans l'île de notifications :
- `icone: 'trash'`
- `titre` : 1 tournée → **`Supprimer « <nom> » ?`** ; plusieurs → **`Supprimer <N> tournées ?`**
- `message` : 1 tournée → **« Ses points restent dans vos Points. L’historique garde son nom. »** ; plusieurs → **« Leurs points restent dans vos Points. L’historique garde leur nom. Une tournée prévue au planning ne peut pas être supprimée. »**
- `boutons` : `{ libelle: 'Annuler', role: 'cancel' }` puis `{ libelle: 'Supprimer', role: 'destructive', onClick }`. Pendant la suppression, le bouton est désactivé et affiche l'indicateur d'activité + **« Suppression… »** (copie exacte de ce que fait `confirmerSuppressionSelection()` de l'Historique), puis `onClick` renvoie `false` et ferme l'alerte lui-même avec `fermer()`.

### 2.5 Suppression
- **Aucune nouvelle route serveur.** Pour chaque tournée cochée, **l'une après l'autre**, appelle `apiRequest('tourtypes.delete', { id })` (la route existe déjà dans `src/Api/Metier/TourneesTypes.php`).
- Classe chaque résultat :
  - succès → supprimée ;
  - erreur avec `error.code === 'TOURTYPE_PLANNED'` → **refusée car prévue au planning** (garde son nom) ;
  - erreur avec `error.code === 'TOURTYPE_NOT_FOUND'` → considérée comme déjà supprimée (compte avec les supprimées) ;
  - toute autre erreur → en erreur (garde son nom) et **continue** avec les suivantes.
- Ensuite, une seule fois : `invaliderVuesTourtypes()` puis `chargerTourtypesEntreprise(true)` (depuis `./v11.js`), remets `loadedTourType` à `null` dans l'état si elle fait partie des supprimées, sors du mode sélection, redessine la liste, et envoie `window.dispatchEvent(new Event('pl:compteurs-dirty'))` (pastilles du Dock).
- Message final avec `notifierBureau()` (`liquid-glass.js`) — sur ordinateur il s'affiche dans l'île :
  - tout supprimé : **« 1 tournée supprimée »** / **« N tournées supprimées »** (ton par défaut, succès) ;
  - une partie refusée ou en erreur : titre **« N tournée(s) supprimée(s) »** au bon accord (ex. « 2 tournées supprimées », « 0 tournée supprimée »), `ton: 'warning'`, `duree: 6000`, `detail` : **`Prévue(s) au planning : <noms séparés par des virgules>`** pour les refusées et/ou **`Erreur : <noms>`** pour les autres erreurs (les deux séparés par « · » s'il y a les deux). Accorde « Prévue au planning » au singulier et « Prévues au planning » au pluriel.
  - Les tournées refusées ou en erreur **restent cochées** et le mode sélection reste ouvert dans ce cas (au lieu d'en sortir), pour que l'utilisateur voie ce qui reste.

### 2.6 Carte : les tracés se mettent à jour
Sur l'onglet Tournées, la carte trace chaque tournée à sa couleur (code de Claude dans `public/assets/js/map.js`, variables `tracesTourTypesDonnees`, `tracesTourTypesChargeLe`…). Après une suppression (et après toute modification de tournée), les tracés doivent être relus :
1. Dans `map.js`, juste après la fonction `majTracesTourTypes(state, depot)`, ajoute :
```js
/** Force la relecture des tracés des tournées types au prochain affichage de la carte. */
export function invaliderTracesTourTypes() {
  tracesTourTypesDonnees = null;
  tracesTourTypesChargeLe = 0;
}
```
2. Dans `public/assets/js/tourtype-actions.js`, à la fin du corps de `invaliderVuesTourtypes()`, ajoute :
```js
  void import('./map.js').then((m) => m.invaliderTracesTourTypes?.());
```
3. Après la suppression groupée (2.5), la carte doit être redessinée : déclenche le rendu habituel de l'écran (par exemple `setState({ fitToken: getState().fitToken + 1 })`, ce que fait déjà `openTourTypes()`).

### 2.7 Styles
Les règles CSS du mode sélection sont aujourd'hui limitées à l'Historique dans `public/assets/css/liquid-glass.css` (sélecteurs `body.role-bureau [data-ecran="historique"] .hi-…`, vers les lignes 11112 à 11410, plus le bloc mobile vers 11465 et le bloc « réduire les animations » vers 12399). La fenêtre Tournées a `data-ecran="tournees"` (`<section id="tourtypes-screen" … data-ecran="tournees">` dans `index.php`).
- Pour chaque règle concernée (`.hi-export`, `.hi-tb-actions`, `.hi-tout`, `.hi-termine`, `.hi-sel-rond` et ses variantes, `.hi-barre-selection` et ses variantes), **ajoute** le sélecteur équivalent pour les Tournées dans la même règle, par exemple :
  `body.role-bureau [data-ecran="historique"] .hi-sel-rond,`
  `body.role-bureau [data-ecran="tournees"] .hi-sel-rond { … }`
  Ne change **aucune valeur**. Ne crée pas de nouvelles couleurs ni tailles.
- Pour les lignes de tournée (`.row` dans la carte `.gc`), ajoute seulement : `body.role-bureau [data-ecran="tournees"] .row.is-cochee { background: rgba(10, 132, 255, .08); }` (même valeur que `.hi-tr.is-cochee`), et en mode sélection le rond est placé avant la pastille avec `gap` existant de la ligne.
- La barre du bas doit rester au-dessus du contenu de la fenêtre et ne pas masquer la dernière ligne : si nécessaire, ajoute en bas de la liste une marge égale à la hauteur de la barre, comme dans l'Historique (cherche avec `rg -n "hi-selection" public/assets/css/liquid-glass.css`).

---

## 3. Ce que tu ne touches pas
`historique.js`, la route serveur, le détail d'une tournée (`screens/tourtype.js`, sa suppression unitaire reste comme elle est), le chauffeur, l'île de notifications (`ui/ile-bureau.js`, `ile-bureau.css`).

## 4. Vérifications (sans test automatisé)
Connecté en admin sur ordinateur, onglet Tournées :
1. « Sélectionner » → ronds à gauche, chevrons masqués, « Tout sélectionner » / « Terminé », barre du bas « Aucune tournée sélectionnée » avec « Supprimer » désactivé.
2. Cocher 2 tournées (dont une prévue au planning) → « Supprimer » → confirmation « Supprimer 2 tournées ? » → celle qui n'est pas au planning est supprimée, l'autre reste cochée, message « 1 tournée supprimée » avec « Prévue au planning : … ».
3. Les tracés de la carte se mettent à jour (la tournée supprimée disparaît de la carte).
4. Échap sort du mode sélection. Console sans erreur. Compte chauffeur : aucun changement.

## 5. Commit final : TOUT le travail non commité
À la fin, fais `git status`. En plus de tes fichiers, ces fichiers ont été modifiés par Claude depuis ton dernier commit `d8298b4` et ne sont pas commités : **ne les annule pas, ne les reformate pas, commite-les tels quels** :
- `public/assets/js/screens/preparation.js`, `public/assets/js/screens/produits.js`, `public/assets/js/screens/parametres-livraison.js` (alertes qui passaient `actions` au lieu de `boutons`)
- `public/assets/js/menubar.js`, `public/assets/css/menubar.css` (animations des menus façon macOS, curseur main)
- `public/assets/js/map.js`, `public/assets/js/auth.js`, `public/assets/js/liquid-glass.js` (accueil admin/dispatcher sur l'onglet Tournées avec le tracé de chaque tournée à sa couleur)
- `public/assets/js/live-direct.js` (les tournées terminées quittent « En direct »)
- `public/index.php`, `public/sw.js` (versions)

Commite **tout fichier modifié ou nouveau du projet** affiché par `git status` (sauf fichiers temporaires, journaux, captures, `tests/output/`, `node_modules/` : liste-les dans le compte rendu sans les commiter). Un seul commit :
`V1.4 — sélection et suppression des tournées, accueil Tournées avec tracés, En direct sans tournées terminées, animations des menus, correctifs d'alertes`
Pas de push.

## 6. Compte rendu (court)
Fichiers modifiés/créés, fichiers volontairement non commités (avec la raison), tout écart par rapport à ce document.
