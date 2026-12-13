# Prime Logistics — V1.4 · Retours terrain n°2 (dispatcher + chauffeur)

Tu travailles dans `C:\laragon\www\prime-logistics-v1.1`, branche `v1.4`. Lis d'abord `AGENTS.md` et respecte-le (économie de tokens, `config/config.php` interdit, un commit par lot, **jamais de `git push`**).

Tu suis ce document **pas à pas, dans l'ordre des lots**. **Tu n'inventes rien** : ni écran, ni texte, ni couleur, ni taille, ni icône, ni règle en dehors de ce qui est écrit ici. Chaque valeur (px, couleur, texte, nom de fonction, nom d'action, nom de colonne) est à reprendre **exactement**. Si une instruction ne correspond pas au code trouvé (nom différent, ligne déplacée), cherche avec `rg -n`, applique le sens de l'instruction et note-le dans ton compte rendu. Si une décision métier n'est pas couverte ici : tu t'arrêtes et tu poses UNE question courte.

**Tests : tu n'écris, ne modifies et ne lances AUCUN test.** Seuls contrôles autorisés à la fin de chaque lot : `php -l <fichier>` sur chaque fichier PHP touché, `node --check <fichier>` sur chaque fichier JS touché.

**Côté chauffeur, seuls les changements visuels décrits ici sont autorisés.**

---

## Étape 0 — Point de départ

1. `git branch --show-current` → doit afficher `v1.4`. Sinon : tu t'arrêtes et tu me le dis.
2. `git status --short`. S'il y a des fichiers modifiés (correctifs faits hors agent) :
   ```powershell
   git add -A -- . ':!config/config.php' ':!storage' ':!graphify-out' ':!tunnel-v14' ':!*.log' ':!*.zip'
   git diff --cached --stat
   ```
   Vérifie que `config/config.php` et `tunnel-v14/` n'apparaissent PAS. Puis `git commit -m "chore: correctifs hors agent avant retours terrain n°2"`. Ce document (`docs/PROMPT-Antigravity-V1.4-Retours-Terrain-2.md`) fait partie de ce commit.
3. Version : `public/index.php` → `$assetVersion = 'v146';` ; `public/sw.js` → `const VERSION = 'prime-v146';` et `const ASSET_VERSION = 'v146';`. Tu restes sur `v146` jusqu'à la fin de ce document. Chaque **nouveau** fichier JS servi est ajouté à `SHELL_ASSETS` de `public/sw.js` au moment où tu le crées.
   Commit : `chore: version v146 (retours terrain n°2)`.

---

## Vue d'ensemble (11 remarques → 7 lots)

| Remarque de Hamdi | Cause trouvée | Lot |
|---|---|---|
| La somme s'affiche « undefined » | `totauxLivraison()` renvoie `perimes / blPrevu / blLivre`, mais `feuille-livraison.js` et `fiche.js` lisent `totalPerimes / totalBlPrevu / totalBlLivre` | 1 |
| L'icône de scan est toute noire | Bouton `.lv-sq` fond noir `rgba(10,10,10,.9)`, icône en `currentColor` = noir | 1 |
| La liste des produits est centrée | Lignes de résultats en `<button class="lv-row">` : un bouton centre son texte par défaut | 1 |
| Le BL s'ouvre vide alors que le préparateur a ajouté des articles | La préparation est copiée une seule fois dans l'arrêt (au « Préparer » de l'affectation) et dans la livraison locale (à sa création). Si le préparateur prépare **après**, rien ne la met à jour | 2 |
| Photo facultative + commentaire facultatif | Nouveau | 3 |
| Textes d'aide sur chaque étape | Nouveau | 4 |
| Espace d'envois / synchronisation chauffeur | Seul un badge « N photos en attente » existe | 5 |
| Fenêtre d'un point (dispatcher) libre : réduire, fermer… | `ouvrirFicheBureau()` crée une fenêtre fixe (pas de déplacement, pas de réduction) | 6 |
| Style de la page En direct d'une tournée en cours | Avec une activité choisie, les lignes d'arrêts utilisent les pastilles du chauffeur (`badgeNumero`, `lv-tag`) au lieu du style du Suivi détail | 7 |
| Visuel d'envoi côté dispatcher | Le serveur ne renvoie pas l'état des photos par arrêt | 7 |

---

## Lot 1 — Correctifs rapides (somme, icône de scan, listes centrées)

### 1.1 Somme « undefined »
Fichier `public/assets/js/livraison/moteur.js`, fonction `totauxLivraison` : **garde** le retour actuel et **ajoute** les alias attendus par les écrans. La ligne `return { perimes, blPrevu, blLivre, ecarts, aPreparation };` devient :
```js
  return {
    perimes, blPrevu, blLivre, ecarts, aPreparation,
    totalPerimes: perimes, totalBlPrevu: blPrevu, totalBlLivre: blLivre, totalEcarts: ecarts,
  };
```
Ne modifie aucun appelant.

### 1.2 Icône de scan noire
- `public/assets/css/livraison.css`, règle `.lv-sq{…}` : ajoute `color:#fff;` dans la règle existante.
- `public/assets/js/livraison/feuille-livraison.js` : les 2 appels `iconeLv('scanner', { taille: 22 })` deviennent `iconeLv('scanner', { taille: 22, couleur: '#fff', epaisseur: 2 })` (comme dans `screens/produits.js`).
- Même fichier, 2 icônes mal nommées qui ne s'affichent pas : `iconeLv('chevronDroit', { taille: 12 })` → `iconeLv('chevron-droit', { taille: 12, couleur: '#8A8A8E' })` ; `iconeLv('chevronDroit', { taille: 14, stroke: '#fff' })` → `iconeLv('chevron-droit', { taille: 14, couleur: '#fff' })`.

### 1.3 Listes de produits centrées
Dans `public/assets/css/livraison.css`, ajoute à la fin :
```css
/* Une ligne cliquable (bouton) s'aligne comme une ligne normale : nom à gauche, quantité / flèche à droite. */
button.lv-row{width:100%;border:0;background:transparent;font:inherit;color:inherit;text-align:left;cursor:pointer;-webkit-tap-highlight-color:transparent}
button.lv-row:active{background:rgba(0,0,0,.04)}
.lv-card>button.lv-row+button.lv-row{border-top:.5px solid rgba(0,0,0,.1)}
```
Puis vérifie dans `feuille-livraison.js` les 3 boutons `className: 'lv-row'` (résultats « Ajouter un produit » du BL, résultats des périmés, ligne d'ajout) : la colonne du texte doit avoir la classe `lv-grow` (sinon ajoute-la) pour pousser la flèche ou la quantité à droite.

Contrôles : `node --check` sur `moteur.js`, `feuille-livraison.js`.
Commit : `fix(livraison): totaux du BL, icône de scan visible, listes de produits alignées`.

---

## Lot 2 — Le BL contient toujours la préparation

### 2.1 Mettre à jour la préparation quand le chauffeur relance « Préparer »
Fichier `public/assets/js/affectations.js`, fonction `preparerAffectation(affectation)`. Dans le bloc qui sort tout de suite quand l'affectation est déjà chargée (`if (state.tour?.affectationId === affectation?.affectation_id && memeEnsembleIds(placeIdsAff, placeIdsCourants)) {`), **avant** le `setState({ screen: SCREENS.TOUR, … })`, recopie la préparation fraîche de chaque lieu dans les arrêts déjà chargés :
```js
    const prepParLieu = new Map((affectation.places ?? []).map((p) => [String(p.id), p.preparation ?? null]));
    const stopsAJour = (state.stops ?? []).map((s) => (
      prepParLieu.has(String(s.placeId ?? '')) ? { ...s, preparation: prepParLieu.get(String(s.placeId)) } : s
    ));
    setState({ stops: stopsAJour });
```

### 2.2 Nouvelle action serveur `livraison.preparation` (lecture, chauffeur)
Fichier `src/Api/Metier/Livraison.php`, à ajouter après `livraison.verrouiller`. Ajoute `use PrimeLogistics\Repositories\PreparationsRepository;` en haut s'il manque.
- Session : `$sessionOuRefusee(['chauffeur'])`.
- Entrée JSON : `affectation_id`, `lieu_id` (UUID validés avec `$livraisonUuidValide` ; sinon erreur `INVALID_INPUT`, « Données invalides. », 400).
- Date du jour : `(new \DateTimeImmutable('now', new \DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'))))->format('Y-m-d')`.
- L'affectation doit être celle du chauffeur et du jour :
  `SELECT id FROM affectations WHERE entreprise_id = ? AND id = ? AND chauffeur_id = ? AND date = ?` ; aucune ligne → `AFFECTATION_NOT_FOUND`, « Affectation introuvable. », 404.
- Préparation : `(new PreparationsRepository($pdo, $entrepriseId))->trouverPourAffectationLieuDate($affectationId, $lieuId, $aujourdhui)`. Si `null` ou `statut !== 'prepare'` → `Response::success(['preparation' => null])`.
- Sinon, lignes avec `->lignesDe((string) $prep['id'])` et réponse :
  ```php
  Response::success(['preparation' => [
      'lignes' => array_map(static fn (array $l): array => [
          'produit_id' => $l['produit_id'],
          'code_barres' => $l['code_barres'],
          'libelle' => (string) $l['libelle'],
          'quantite' => (int) $l['quantite'],
      ], $lignes),
      'cagettes' => $prep['cagettes'] !== null ? (int) $prep['cagettes'] : null,
      'prepare_par' => $prep['prepare_par_nom'] !== null ? (string) $prep['prepare_par_nom'] : null,
      'prepare_le' => $prep['prepare_le'] !== null ? (string) $prep['prepare_le'] : null,
  ]]);
  ```
- `src/Security/Roles.php` : dans la **première** table (celle des rôles, après `'livraison.verrouiller' => ['chauffeur'],`), ajoute `'livraison.preparation' => ['chauffeur'],`. **Ne l'ajoute pas** à la deuxième liste (actions d'écriture) : c'est une lecture.

### 2.3 Compléter le BL à l'ouverture de la feuille
Fichier `public/assets/js/livraison/feuille-livraison.js`, fonction `ouvrirFeuilleLivraison(stop)` :
1. `const aPrepare = …` devient `let aPrepare = …` et `const nomPreparateur = …` devient `let nomPreparateur = …`.
2. Ajoute une fonction interne `fusionnerPreparation(prep)` :
   - Sort sans rien faire si `!prep || !Array.isArray(prep.lignes) || prep.lignes.length === 0`, si `liv.statut !== 'en_cours'`, ou si une étape contenant une action `bloc === 'liste_bl_modifiable'` est déjà dans `liv.etapes_validees`.
   - Sort aussi si `liv.lignes` contient déjà une ligne `type === 'bl'` avec `source === 'preparation'`.
   - Pour chaque ligne préparée : si une ligne BL existe déjà avec le même `produit_id` (non nul) ou le même `code_barres` (non nul) → `qte_initiale = Number(quantite) || 0`, `source = 'preparation'`, et `motif = null` si `qte_finale === qte_initiale` ; sinon ajoute la ligne construite comme dans `lignesInitialesDepuisPreparation` (même forme, `source: 'preparation'`).
   - Puis `arret.preparation = prep` ; `aPrepare = true` ; `nomPreparateur = prep.prepare_par || nomPreparateur` ; `liv.point_snapshot.prepare_par = nomPreparateur` ; `await sauverLivraisonLocale(liv)` ; `dessiner()` si la feuille est déjà affichée.
   - Ne modifie pas `state.liveTour`.
3. Juste avant le premier `dessiner()` (en bas de la fonction) :
   - appelle `fusionnerPreparation(arret.preparation)` (synchrone pour la partie locale : ne pas faire attendre l'ouverture) ;
   - puis, **sans bloquer l'ouverture**, si `estEnLigne()` et `tour?.affectationId` et `arret.placeId` et que `liv.lignes` n'a toujours aucune ligne `source === 'preparation'` : `apiRequest('livraison.preparation', { affectation_id: tour.affectationId, lieu_id: arret.placeId })` → `fusionnerPreparation(res.preparation)`. Une erreur réseau est ignorée en silence (`catch(() => {})`). Importe `estEnLigne` depuis `../connectivite.js` et `apiRequest` depuis `../api.js` s'ils manquent.

Contrôles : `php -l src/Api/Metier/Livraison.php src/Security/Roles.php` ; `node --check` sur `affectations.js`, `feuille-livraison.js`.
Commit : `fix(livraison): le BL reprend toujours la préparation du préparateur`.

---

## Lot 3 — Photos en plus et commentaire (facultatifs)

Données (aucune migration, le serveur accepte déjà ces clés) :
- Photos en plus d'une étape : `liv.reponses[codeEtape]._photos_libres = { media_ids: [id1, id2, …] }` (4 au maximum par étape), médias avec `etape: codeEtape`, `action: 'photo_libre'`, `type: 'photo'`.
- Commentaire : `liv.reponses[codeEtapeCloture]._commentaire = { texte: '…' }` (500 caractères max ; clé supprimée si le texte est vide).

Avant de coder : vérifie avec `rg -n "actionsManquantesEtape" src` que le moteur serveur ne parcourt **que** les actions définies dans le protocole (les clés commençant par `_` sont alors ignorées). Vérifie de même `obligationsEtapeSatisfaite` dans `public/assets/js/livraison/moteur.js`. Si l'un des deux refuse une clé inconnue : tu t'arrêtes et tu me le dis.

### 3.1 Section « Photos en plus » dans chaque étape
Fichier `feuille-livraison.js`. Nouvelle fonction interne `sectionPhotosLibres(codeEtape)` qui renvoie un fragment, ajouté **à la fin** du contenu de chaque étape :
- à la fin de `construireEtapePhotoSeule`, `construireEtapePerimes`, `construireEtapeBl` ;
- dans l'étape de clôture, à la fin de `construireEtapeResume` (pas dans la vue signature).

Contenu :
- Titre `lv-cap` : à gauche `PHOTOS EN PLUS · FACULTATIF`, à droite `N / 4`.
- Grille `lv-shots c3` : une tuile `tuilePhoto({ … surSupprimer })` par photo déjà prise (libellé `Photo en plus`, même affichage que les autres tuiles), puis, tant qu'il y en a moins de 4, une tuile vide (même rendu qu'une tuile photo vide) libellée `Ajouter une photo`.
- Toucher la tuile vide → `capturerPhotoLibre(codeEtape)` : copie le fonctionnement de `capturerEtAssocierPhoto(codeEtape, action)` (même appel `modPhoto.capturerPhoto({ parentType: 'livraison', parentId: liv.id, etape: codeEtape, action: 'photo_libre' })` **sans** `remplacerMediaId`, même ajout dans `liv.medias` et `mediasUrls`), mais au lieu d'écrire `rep[action.code]`, ajoute l'identifiant dans `reponseEtape(codeEtape)._photos_libres.media_ids`. **N'appelle pas** `invaliderSiModifiee` (la photo est facultative). `sauverLivraisonLocale(liv)` puis `dessiner()`.
- Toucher une photo prise → ouvre la visionneuse comme les autres photos.
- Supprimer (icône poubelle + confirmation existante `confirmerSuppressionPhoto`) : retire l'id de `media_ids`, de `liv.medias`, `mediasUrls`, appelle `supprimerPhotoLocale(id)` du module photo, sauve, redessine. Pas d'`invaliderSiModifiee`.
- Possible tant que la livraison n'est pas verrouillée, même si l'étape est déjà validée.

### 3.2 Commentaire avant la fin du point
Dans `construireEtapeResume(etapeDef)` (vue résumé de la clôture), **juste avant** la section « Photos en plus » :
- Titre `lv-cap` : à gauche `COMMENTAIRE · FACULTATIF`, à droite `N / 500`.
- Carte `lv-card` contenant un `<textarea>` : `rows=3`, `maxlength=500`, `placeholder` « Ex. : quai encombré, responsable absent à l'arrivée, produit abîmé… », `aria-label` « Commentaire sur la livraison (facultatif) ». Style : `width:100%;box-sizing:border-box;border:0;background:transparent;font:inherit;font-size:15px;color:#1C1C1E;padding:10px 12px;resize:none;outline:none;min-height:76px`.
- À chaque saisie : met à jour le compteur ; enregistre (délai 400 ms) dans `reponseEtape(etapeDef.code)._commentaire = { texte }` (`texte` = valeur `.trim()` coupée à 500) ou supprime la clé si vide ; `sauverLivraisonLocale(liv)`. **Ne redessine pas** pendant la saisie (sinon le clavier se ferme).
- Dans la vue signature, si un commentaire existe : une ligne `lv-sub` 13 px « Commentaire : » + texte (avec `textContent`), au-dessus de la zone de signature.

### 3.3 Affichage dans la fiche (chauffeur, dispatcher, PDF)
Fichier `public/assets/js/livraison/fiche.js` :
- `preparerTuilesPhotos(def, reponses, medias, …)` : après la boucle sur les actions de chaque étape, ajoute pour chaque étape les médias de `reponses?.[etape.code]?._photos_libres?.media_ids` (même logique de résolution que les autres : `parId`, `resoudreSrcMedia`, purgée si absente et livraison verrouillée), libellé `${etape.code} · Photo en plus`.
- Si `liv.reponses` contient un `_commentaire.texte` (dans n'importe quelle étape) : carte `lv-card` avec titre `lv-cap` `COMMENTAIRE DU CHAUFFEUR` et le texte en 14 px (`textContent`), placée juste avant le bloc signature, dans la fiche mobile **et** la fiche bureau.
- Export PDF (`lancerImpressionPdf`) : ligne `Commentaire : …` sous la ligne « Responsable ».

Contrôles : `node --check` sur `feuille-livraison.js`, `fiche.js`.
Commit : `feat(livraison): photos en plus et commentaire facultatifs`.

---

## Lot 4 — Textes d'aide sur chaque étape

### 4.1 Nouveau fichier `public/assets/js/livraison/aides-etapes.js`
(à ajouter à `SHELL_ASSETS`)
```js
// V1.4 — Textes d'aide affichés sous la barre des étapes (chauffeur).
const AIDES = {
  chargement_depot: {
    CH: 'Comptez les cagettes trouvées pour chaque point, puis prenez les 3 photos : température du camion, cagettes chargées et plaque. Tout est obligatoire avant de partir.',
  },
  produits_frais_magasin: {
    A: 'Avant d’ouvrir les portes, photographiez le thermomètre du camion. Saisissez la température si elle est lisible.',
    B: 'Retirez les produits périmés de la vitrine. Prenez les photos demandées, puis scannez ou recherchez chaque produit retiré et indiquez sa quantité.',
    C: 'Rangez les produits livrés et photographiez la vitrine. Vérifiez ensuite le bon de livraison : si une quantité ne correspond pas, corrigez-la et choisissez le motif.',
    D: 'Relisez le résumé avec le responsable, saisissez son nom puis faites-le signer. Après la signature, la livraison ne peut plus être modifiée.',
  },
  depose_boutique: {
    A: 'Avant d’ouvrir les portes, photographiez le thermomètre du camion. Saisissez la température si elle est lisible.',
    B: 'Déposez les cartons et photographiez-les. Vérifiez ensuite le bon de livraison : si une quantité ne correspond pas, corrigez-la et choisissez le motif.',
    C: 'Relisez le résumé avec le responsable, saisissez son nom puis faites-le signer. Après la signature, la livraison ne peut plus être modifiée.',
  },
};

const PAR_REGLE = {
  ouverture: 'Première étape : faites-la avant les autres.',
  groupe_libre: 'Vous pouvez faire cette étape dans l’ordre de votre choix.',
  sequence: 'Faites cette étape dans l’ordre indiqué.',
  cloture: 'Relisez le résumé avec le responsable, saisissez son nom puis faites-le signer. Après la signature, la livraison ne peut plus être modifiée.',
};

/** Texte d'aide d'une étape : `etape.aide` du protocole s'il existe, sinon le texte prévu, sinon celui de sa règle. */
export function aideEtape(codeProtocole, etape) {
  if (!etape) return '';
  if (typeof etape.aide === 'string' && etape.aide.trim() !== '') return etape.aide.trim();
  return AIDES[codeProtocole]?.[etape.code] ?? PAR_REGLE[etape.regle] ?? '';
}
```
Le code du protocole est `def.code` (`proto.definition.code`).

### 4.2 Affichage
- CSS à la fin de `livraison.css` :
  ```css
  .lv-aide{display:flex;gap:8px;align-items:flex-start;padding:10px 12px;border-radius:12px;background:rgba(10,132,255,.08);color:#3A3A3C;font-size:13px;line-height:1.35}
  .lv-aide__i{flex:none;width:18px;height:18px;border-radius:9px;background:#0A84FF;color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;font-style:normal;margin-top:1px}
  ```
- Composant : `el('div', { className: 'lv-aide' }, [el('i', { className: 'lv-aide__i', text: 'i', attrs: { 'aria-hidden': 'true' } }), el('span', { text: texte })])`. Rien si le texte est vide.
- `feuille-livraison.js`, dans `dessiner()` : juste après `barre` (et après le paragraphe `def.aide` existant, que tu gardes), ajoute l'aide de `etapeDef`. Dans la vue signature, l'aide de la clôture reste affichée.
- `chargement.js` : dans la feuille de chargement, ajoute l'aide `aideEtape(def?.code ?? 'chargement_depot', etape)` en **premier** élément du corps, au-dessus des deux étapes en accordéon (`def` et `etape` existent déjà : `const def = proto.definition;` et `const etape = def?.etapes?.[0];`).

Contrôles : `node --check` sur `aides-etapes.js`, `feuille-livraison.js`, `chargement.js`, `public/sw.js`.
Commit : `feat(livraison): textes d'aide sur chaque étape`.

---

## Lot 5 — Chauffeur : espace « Envois » et état de chaque point

### 5.1 Petites ouvertures dans les modules existants
- `public/assets/js/livraison/envoi.js` :
  - exporte `export function envoiEnCours() { return enCours !== null; }` ;
  - dans `traiterFileLivraison()`, appelle `notifierChangement()` juste après la création de `enCours` (début de l'envoi) et dans le `finally` après `enCours = null` (fin de l'envoi).
- `public/assets/js/livraison/stockage.js` : exporte `listerToutesPhotos()` qui renvoie toutes les photos (même `execStore('photos', 'readonly', (s) => s.getAll(), …)` que `listerPhotosEnAttente`, sans filtre).

### 5.2 Nouveau fichier `public/assets/js/livraison/etat-envois.js`
(à ajouter à `SHELL_ASSETS`)

`export async function lireEtatEnvois(tour)` renvoie :
```
{
  enLigne, enCours,                  // estEnLigne(), envoiEnCours()
  evenements,                        // await nombreEnAttente() de ../sync-queue.js
  operations, photos,                // nombres totaux en attente (listerOperations().length, photos non envoyées non refusées)
  refus,                             // photos refusées + opérations refusées (lireMeta('operations_rejetees'))
  chargement: { etat, photos, donnees },
  parArret: Map<arretId, { etat, photos, donnees, refus }>,
}
```
Règles (exactes) :
- `listerLivraisons()` donne pour chaque arrêt la livraison locale (`liv.arret_id`, `liv.id`).
- `donnees` d'un arrêt = opérations `livraison.enregistrer` avec `payload.arret_id === arretId` + opérations `livraison.verrouiller` avec `payload.id === liv.id`.
- `photos` d'un arrêt = photos `envoye === false`, `rejetee !== true`, `livraison_id === liv.id`.
- `refus` d'un arrêt = photos `rejetee === true` de cette livraison + entrées de `operations_rejetees` avec `payload.arret_id === arretId` ou `payload.id === liv.id`.
- Chargement : opérations `chargement.enregistrer` avec `payload.tournee_id === tour.id`, photos avec `chargement_id` = l'id du chargement local (`lireChargement(tour.id)`).
- `etat` : `refus > 0` → `'refuse'` ; sinon `donnees + photos > 0` → `enLigne && enCours ? 'en_cours' : 'en_attente'` ; sinon une livraison (ou un chargement) existe → `'envoye'` ; sinon `'rien'`.

`export function ouvrirFeuilleEnvois(tour)` : feuille `ouvrirFeuille(…, { label: 'Envois', fermable: true })`, en-tête `enteteFeuille('Envois', { fermer: true })`, corps `lv-body` :
1. **Carte d'état général** (`lv-card`, une `lv-row` de 56 px de haut minimum) : icône ronde 32 px à gauche + titre 15 px 600 + sous-titre `lv-sub` :
   - en ligne, rien en attente, aucun refus → icône coche blanche sur `#34C759` ; titre « Tout est envoyé » ; sous-titre « Photos et informations reçues par le bureau ».
   - en ligne et des éléments en attente → flèche montante blanche sur `#0A84FF` (animation : la flèche monte de 3 px et revient, 1,2 s en boucle ; aucune animation si `prefers-reduced-motion`) ; titre « Envoi en cours… » ; sous-titre « N photo(s) · M information(s) restantes ».
   - hors ligne → icône pause blanche sur `#FF9500` ; titre « Hors ligne » ; sous-titre « N élément(s) partiront dès le retour du réseau ».
   - Si `refus > 0` : une 2ᵉ ligne rouge `#C2312B` « N élément(s) refusé(s) par le serveur : rouvrez le point concerné ».
   - Si `evenements > 0` : une ligne `lv-sub` « Suivi de tournée : K mise(s) à jour en attente ».
2. Titre `lv-cap` `CHARGEMENT` puis une carte avec une ligne (libellé « Chargement au dépôt »), même présentation que les points ci-dessous. Masquée si la tournée n'a pas de chargement.
3. Titre `lv-cap` à gauche `POINTS`, à droite `N` ; une carte avec une ligne par arrêt de `tour.stops` dans l'ordre : `badgeNumero(stop)`, colonne `lv-grow` (nom en `lv-ttl` 500 + sous-texte 12 px), icône d'état à droite 20 px.
   | `etat` | Sous-texte | Couleur | Icône droite |
   |---|---|---|---|
   | `envoye` | « Envoyé » | `#1E6B32` | coche verte `#34C759` |
   | `en_cours` | « Envoi en cours · N photo(s) » | `#0A6CE0` | flèche montante animée `#0A84FF` |
   | `en_attente` | « En attente · N photo(s), M information(s) » | `#9A5200` | pause `#FF9500` |
   | `refuse` | « Refusé par le serveur · rouvrez le point » | `#C2312B` | point d'exclamation dans un rond `#FF3B30` |
   | `rien` | « Pas encore de livraison » | `#8A8A8E` | aucune |
   N'affiche « N photo(s) » ou « M information(s) » que si le nombre est > 0.
4. Pied `lv-foot` : bouton `lv-pill k` « Réessayer maintenant », désactivé hors ligne ; il appelle `traiterFileLivraison()` puis `synchroniser()` (de `../sync-queue.js`).
- Mise à jour : tant que la feuille est ouverte, redessine le corps à chaque événement `pl-livraison-sync` et toutes les 3 s ; retire l'écouteur et le minuteur à la fermeture (`surFermer`).

### 5.3 Où l'ouvrir
- `public/assets/js/screens/live.js` (tournée en cours) : le badge `badgePhotos` (« N photos en attente ») est remplacé par un bouton pastille `lv-sync-pill`, affiché seulement si `getConfigLivraison()?.activite` (importe `getConfigLivraison` depuis `../auth.js`) : 
  - tout envoyé → « ✓ Envoyé » (fond `rgba(52,199,89,.16)`, texte `#1E6B32`) ;
  - en attente en ligne → « ↑ N » (fond `rgba(10,132,255,.14)`, texte `#0A6CE0`) ;
  - hors ligne → « Hors ligne · N » (fond `rgba(255,149,0,.16)`, texte `#9A5200`) ;
  - refus → « ! N » (fond `rgba(255,59,48,.14)`, texte `#C2312B`).
  N = photos + informations en attente. `aria-label` « Voir les envois ». Clic → `ouvrirFeuilleEnvois(tour)`. Mise à jour sur `pl-livraison-sync` (garde le système `window._plLivSyncHandler` existant).
  CSS : `.lv-sync-pill{height:26px;border-radius:13px;border:0;padding:0 10px;font-size:12px;font-weight:700;display:inline-flex;align-items:center;gap:4px;cursor:pointer;white-space:nowrap}`.
- Même fichier, liste « TOUS LES ARRÊTS » : pour un arrêt dont l'`etat` est `en_cours`, `en_attente` ou `refuse`, ajoute à droite de la ligne une petite icône 14 px (flèche `#0A84FF`, pause `#FF9500`, ou « ! » `#FF3B30`) avec `aria-label` « Envoi en cours », « En attente d'envoi » ou « Envoi refusé ». Rien pour `envoye` et `rien`.

Contrôles : `node --check` sur `envoi.js`, `stockage.js`, `etat-envois.js`, `screens/live.js`, `public/sw.js`.
Commit : `feat(chauffeur): espace Envois et état d'envoi de chaque point`.

---

## Lot 6 — Dispatcher : la fiche d'un point devient une fenêtre libre

Aujourd'hui `ouvrirFicheBureau()` (`public/assets/js/livraison/fiche.js`) crée une fenêtre fixe (`left:392px;top:44px;width:720px;bottom:100px`) avec seulement fermer / agrandir (classes `lg-tl__b--close` / `--max`), et sur téléphone le dispatcher a une feuille du chauffeur.

### 6.1 Nouveau fichier `public/assets/js/ui/fenetre-libre.js`
(à ajouter à `SHELL_ASSETS`)

`export function rendreFenetreLibre(win, { cleGeo, titreReduit, geoDefaut, surFermer })` — **reprends les fonctions de `public/assets/js/lg-windows.js`** (`pastille`, `suivrePointeur`, `borner`, l'animation de `reduire`, `animerEntreRects`) en les copiant dans ce fichier avec leur propre état (n'importe pas leur état global, il est réservé à la fenêtre principale).

Ordinateur (`(min-width: 1024px) and (min-height: 600px)`) :
- Pastilles dans `.lg-tl` en tête de `win`, mêmes classes que les fenêtres du Dock : `lg-tl__b lg-tl__b--reduire` (« Réduire »), `lg-tl__b lg-tl__b--agrandir` (« Agrandir », « Taille normale » quand agrandie), `lg-tl__b lg-tl__b--fermer` (« Fermer »), dans cet ordre.
- Déplacement par la barre `.tb` (sauf sur un élément interactif, même liste `INTERACTIFS` que `lg-windows.js`) ; double-clic sur la barre = agrandir / taille normale.
- 8 poignées `lg-win-resize lg-win-resize--{n,s,e,w,ne,nw,se,sw}` (mêmes classes, donc même CSS) ; largeur min 340, hauteur min 280 ; fenêtre gardée dans l'écran comme `borner`.
- Agrandir : `left 16px · top 44px · right 16px · bottom 100px` ; un 2ᵉ clic remet la taille précédente.
- Géométrie (x, y, w, h, agrandie) retenue dans `localStorage[cleGeo]`, avec try/catch.
- Réduire : même animation que `reduire()` de `lg-windows.js`, mais **vers une pastille** créée dans `#bureau-root` : `el('button', { className: 'lg pill lg-fiche-reduite' })` contenant un rond 8 px de couleur `#0A84FF` + `titreReduit` (texte, `ell`) + l'icône « ↗ ». Position : `position:fixed;right:16px;bottom:108px;z-index:482;max-width:320px;height:36px;padding:0 14px;gap:8px`. Clic sur la pastille → la fenêtre réapparaît à sa place (animation inverse, fondu simple si `prefers-reduced-motion`) et la pastille est retirée.
- Fermer : fondu + `scale(.94)` 180 ms puis `surFermer()` (la pastille réduite éventuelle est retirée aussi).
- Clic n'importe où dans la fiche → `z-index:482` (au-dessus de la fenêtre principale `481`), remis à `481` quand on clique sur la fenêtre principale.

Téléphone (dispatcher, admin) : mêmes 3 pastilles, sans déplacement ni poignées :
- normale : `left:10px;right:10px;top:calc(54px + env(safe-area-inset-top));bottom:109px;width:auto` ;
- réduire = classe `lg-win-reduite` : seule la barre de titre reste, juste au-dessus du Dock (`top:auto;height:52px;bottom:109px`) ; toucher la barre la déplie ;
- agrandir = `top:calc(10px + env(safe-area-inset-top))`, le Dock reste visible ;
- fermer = comme sur ordinateur.

### 6.2 Brancher la fiche
Dans `fiche.js` :
- `ouvrirFicheBureau()` : supprime `dotClose`, `dotMax`, la variable `agrandie` et le `.lg-tl` fait à la main ; supprime le `win.style.cssText = 'position:fixed;left:392px;…'` et remplace-le par `position:fixed;display:flex;flex-direction:column;z-index:481` + les classes `lg win lg-fiche`. Après `root.append(win)` :
  ```js
  rendreFenetreLibre(win, {
    cleGeo: 'pl.bureau.fiche.v1',
    titreReduit: `${point.nom || 'Point'} · arrêt ${arret.position ?? ''}`,
    geoDefaut: () => ({ x: 424, y: 44, w: Math.min(720, window.innerWidth - 440), h: window.innerHeight - 144 }),
    surFermer: fermerFicheBureau,
  });
  ```
- Donne la classe `lg-fiche__cols` au conteneur qui place `colG` et `colD` côte à côte ; CSS dans `liquid-glass.css` : `@media not all and (min-width:1024px) and (min-height:600px){ .lg-fiche .lg-fiche__cols{display:flex;flex-direction:column} }` (une seule colonne sur téléphone).
- `ouvrirFicheLivraison()` : pour un compte bureau (`document.body.classList.contains('role-bureau')`) **et** si `#bureau-root` existe, ouvre toujours `ouvrirFicheBureau()` (ordinateur ET téléphone). Le chauffeur garde `ouvrirFicheMobile()` sans changement.
- `fermerFicheBureau()` retire aussi la pastille `.lg-fiche-reduite` si elle existe.

Contrôles : `node --check` sur `ui/fenetre-libre.js`, `livraison/fiche.js`, `public/sw.js`.
Commit : `feat(bureau): fiche d'un point en fenêtre libre (réduire, agrandir, fermer, déplacer)`.

---

## Lot 7 — Dispatcher : style du détail En direct et visuel d'envoi

### 7.1 Le serveur dit où en sont les photos de chaque arrêt
`src/Repositories/LivraisonsRepository.php`, méthode `statutsParArrets()` : remplace la requête par :
```sql
SELECT l.arret_id, l.statut, l.etape_courante,
       COUNT(m.id) AS medias_declares,
       COALESCE(SUM(m.recu_le IS NOT NULL), 0) AS medias_recus,
       MAX(m.recu_le) AS dernier_recu
FROM livraisons l
LEFT JOIN medias m ON m.livraison_id = l.id AND m.entreprise_id = l.entreprise_id
WHERE l.entreprise_id = ? AND l.arret_id IN ($marques)
GROUP BY l.arret_id, l.statut, l.etape_courante
```
et ajoute au tableau renvoyé : `'medias_declares' => (int) $row['medias_declares']`, `'medias_recus' => (int) $row['medias_recus']`, `'dernier_recu' => $row['dernier_recu'] !== null ? (string) $row['dernier_recu'] : null`.
Un média « déclaré » est connu du serveur mais son fichier n'est pas encore arrivé tant que `recu_le` est nul. **Limite à écrire dans ton compte rendu** : ce qui est encore uniquement sur le téléphone (hors ligne, rien encore envoyé) n'est pas visible du bureau.

### 7.2 Détail d'une tournée en cours (`public/assets/js/screens/bureau.js`, `renderDetailTournee`)
Dans le bloc `if (activiteActive) { … }`, remplace la ligne actuelle (`badgeNumero` + `lv-tag`) par **le même style que les lignes sans activité** juste en dessous (classes `row`, `n n--done` / `n n--fail` / `n n--current` / `n n--upcoming`, `sd-stop-body`, `sd-stop-name`, `sd-stop-sub`, `sd-stop-status-ok`, `sd-stop-status-fail`, `sd-stop-time`) :
| Cas | Rond à gauche | Nom | Sous-texte | À droite |
|---|---|---|---|---|
| Livrée (`liv.statut === 'verrouillee'` ou arrêt `livre`) | `n n--done` « ✓ » | barré (`sd-stop-name--done`) | — | `Livrée HH:MM` (`sd-stop-status-ok`) |
| Livraison en cours (`liv.statut === 'en_cours'`) | `n n--current` numéro, fond couleur de la tournée | `sd-stop-name--current` | `Sur place · étape X` (X = `liv.etape_courante`) | `Sur place` (`sd-stop-status-fail`) ; ligne `row sd-row--current` |
| Échec | `n n--fail` « ✕ » | normal | motif (`sd-stop-sub--fail`) | `Échec HH:MM` (`sd-stop-status-fail`) |
| Arrêt suivant (premier `a_venir`, tournée en cours) | comme le code actuel du cas `suivant` (« En route ») | | | |
| À venir | `n n--upcoming` numéro | normal | — | `~HH:MM` (`sd-stop-time`) |
- Le numéro du magasin (`arret.numero`) passe en début de sous-texte : `N° 1234 · …` (ou seul s'il n'y a pas d'autre sous-texte). Rien s'il n'existe pas.
- Une ligne qui ouvre une fiche (`ouvrable`) garde son clic, sa sélection bleue et son accessibilité (role, tabindex, Entrée/Espace), et reçoit à la fin un chevron `›` 12 px `#8A8A8E` (`aria-hidden`).
- **Visuel d'envoi** : si `liv.medias_declares > liv.medias_recus`, ajoute sous le nom une ligne `sd-stop-sync` : flèche montante 11 px + « N photo(s) en cours d'envoi » (N = différence). CSS (`liquid-glass.css`, à côté des autres `sd-stop-*`) : `body.role-bureau [data-ecran="suividetail"] .sd-stop-sync{display:flex;align-items:center;gap:4px;font-size:12px;font-weight:600;color:#0A6CE0}` + animation de la flèche (monte de 2 px et revient, 1,2 s en boucle ; aucune si `prefers-reduced-motion`).

### 7.3 Carte de la tournée dans la liste En direct
`public/assets/js/live-direct.js`, `carteTournee()` : calcule `enAttente` = somme sur `tour.arrets` de `max(0, livraison.medias_declares - livraison.medias_recus)`. Si > 0, ajoute après le sous-texte une ligne `sd-card__sync` : flèche montante + « N photo(s) en cours d'envoi ». CSS : `.sd-card__sync{display:flex;align-items:center;gap:4px;font-size:12px;font-weight:600;color:#0A6CE0;margin-top:2px}`.

### 7.4 Fiche : photo pas encore arrivée
`fiche.js`, `creerTuileDom()` : pour une tuile `item.enAttente`, le texte « Envoi en attente » devient « Envoi en cours… » précédé d'une flèche montante blanche 12 px (même animation, coupée si `prefers-reduced-motion`).

Contrôles : `php -l src/Repositories/LivraisonsRepository.php` ; `node --check` sur `screens/bureau.js`, `live-direct.js`, `livraison/fiche.js`.
Commit : `feat(bureau): détail En direct au style du suivi, état d'envoi des photos`.

---

## Fin — compte rendu

1. `git status --short` doit être vide (sauf `tunnel-v14/` ignoré). `git log --oneline -10`.
2. `CHANGELOG.md`, section `[1.4.0]`, ajoute : « Retours terrain n°2 : BL toujours rempli par la préparation, totaux corrigés, icône de scan visible, photos en plus et commentaire facultatifs, textes d'aide par étape, espace Envois chauffeur, fiche dispatcher en fenêtre libre, état d'envoi des photos dans le suivi en direct. Cache `prime-v146` / `v146`. » Commit : `docs: changelog retours terrain n°2`.
3. **Aucun `git push`.**
4. Compte rendu court : par lot, les fichiers touchés, ce qui a différé de ce document et pourquoi, la limite du lot 7.1, et la liste des points à vérifier sur téléphone :
   - BL d'un point préparé après le « Préparer » du chauffeur → articles présents ;
   - « Total livré » et « prévu » affichent des nombres ;
   - icône de scan blanche sur fond noir ;
   - résultats « Ajouter un produit » alignés à gauche, flèche à droite ;
   - photo en plus (ajout, visionneuse, suppression) dans chaque étape, commentaire avant la signature, visibles dans la fiche du bureau et le PDF ;
   - texte d'aide sous la barre des étapes et en haut du chargement ;
   - pastille d'envoi dans la tournée, feuille « Envois », mode avion puis retour du réseau ;
   - dispatcher : fiche déplaçable, redimensionnable, réduite en pastille, agrandie, fermée ; sur téléphone : réduite au-dessus du Dock ;
   - détail En direct : lignes au style du suivi, « N photos en cours d'envoi » pendant l'envoi.
