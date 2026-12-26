# Rapport de tests — Prime Logistics V1.7.1

Branche : `v1.7.1` · Point de départ : `90534d5` (assets `v287`) · Date de début : 25/12/2026.

## Fichiers préexistants laissés intacts (ne jamais commiter ni supprimer)

Modifiés (non indexés) :
- `docs/preuves/phase9/explicit-resultats.json`
- `docs/preuves/recette5/contrastes-boutons.json`
- `docs/preuves/recette5/webkit-boutons-contrastes.png`

Non suivis :
- `Claude outputs/`
- `docs/PROMPT-V1.7.0.1-Architecture.md`
- `docs/PROMPT-V1.7.0.1-Correctifs.md`
- `docs/PROMPT-V1.7.0.5-Correctifs-ecrans.md`
- `docs/PROMPT-V1.7.0.5-Correctifs.md`
- `docs/PROMPT-V1.7.0.5-Dernieres-retouches.md`
- `docs/PROMPT-V1.7.0.6-Correctifs-2.md`
- `docs/PROMPT-V1.7.0.6-Correctifs.md`
- `docs/captures/inscription-v1.7/`
- `docs/maquettes/landing-page/`
- `storage/captures-1.7.0.5/`
- `storage/captures-socle/`

*(Exception autorisée : `docs/PROMPT-V1.7.1-Tests.md` inclus dans le commit du lot 1.)*

---

## Lot 1 — Deux corrections Collecte et première passe complète

### 1. Corrections Collecte appliquées
- **Unité abîmée puis introuvable / remise à un tiers** (`public/assets/js/livraison/code-collecte.js`, `etatUniteCollecte`) : l'état au dépôt (`introuvable` / `remis_tiers`) prime désormais sur `Réserve`, tout en conservant le texte de réserve dans `description` (sous-texte téléphone/bureau et colonne Motif du PDF). Résultat : **exécuté OK** (assertions Node ; couvert aussi en E2E/PDF au lot 4).
- **Code touché sans texte après (`EN-AAAAA :`)** : détection via présence de clé (`hasOwnProperty` / `array_key_exists`) et repli sur `Sans précision` dans `public/assets/js/livraison/code-collecte.js`, `public/assets/js/livraison/collecte-bordereau.js`, `src/Services/Livraison/BordereauService.php` et `public/assets/js/livraison/blocs/resume.js`. Résultat : **exécuté OK** (syntaxe + assertions Node ; bordereau serveur/PDF couvert au lot 4).

### 2. Première passe complète (référence avant nouveaux types : 107/107)
- `node scripts/tests-complets.mjs` : **107 suites — 96 OK, 11 en échec, 0 bloquée(s)** (durée : 21 min 54 s).

### 3. Traitement des 11 suites en échec

#### Vraies régressions code corrigées
| Suite | Gravité | Cause | Correctif | Résultat après |
|---|---|---|---|---|
| `audit-v15.test.mjs` | Haute | 6 actions de `Roles::ECRITURE` absentes de `WRITE_ACTIONS` dans `public/assets/js/api.js` (`unites.save`, `unites.supprimer`, `unites.replanifier`, `consignes.corriger`, `signalements.envoyer`, `unites.rendre`) → traitées comme des lectures (réessai auto possible) | Ajout des 6 actions dans `WRITE_ACTIONS` | **exécuté OK** (7/7) |
| `v16-e2e.test.mjs` | Critique | `applyAuthOutcome()` (`public/assets/js/auth.js:455`) écrasait la session (`utilisateur = null`, retour `login-screen`) si la connexion avait lieu pendant la fin du chargeur | Garde `if (utilisateur !== null) return;` | **exécuté OK** (19/19) |
| `equipe-lignes.test.mjs` | Moyenne | `chargerConfigLivraison({ proposerSiAdmin: true })` (`public/assets/js/auth.js:208`) redirigeait vers `SCREENS.ACTIVITE` même si l'admin avait déjà ouvert un autre écran (`Équipe`) | Redirection limitée à `[SCREENS.HOME, SCREENS.TOURTYPES]` | **exécuté OK** (6/6) |
| `deplacement-points.test.mjs` | Faible | `public/assets/js/ui/alertes-vues.js:26` appelait `document.dispatchEvent(new CustomEvent(...))` sans vérifier la présence des fonctions | Garde `typeof` sur `dispatchEvent` et `CustomEvent` (+ `createDocumentFragment` dans le stub DOM du test) | **exécuté OK** (21/21) |

#### Anciens tests adaptés (évolutions volontaires documentées)
| Suite | Raison de l'adaptation | Résultat après |
|---|---|---|
| `ForfaitsTest.php` | Depuis la V1.7.0.1 (commit `e6c1d70`, `docs/FORFAITS.md` § « Activité et forfait »), toute entreprise choisit toute activité disponible (`activite.choisir => $tous`) ; ce sont les modules/fonctions qui sont contrôlés par le forfait côté serveur (à couvrir exhaustivement au lot 2). Question métier notée ci-dessous. | **exécuté OK** (186/186) |
| `LivraisonPreuvesTest.php` | Les migrations `026..032` dépendent de la table `livraisons` créée par `020` : la suite applique désormais `001..019`, puis `020` deux fois (idempotence), puis `021..032`. | **exécuté OK** (63/63) |
| `LettreVoitureTest.php` | Depuis la V1.7.0.3, `signatureDeReception()` filtre les signatures par bloc `signature` de la définition du protocole (pour ignorer les signatures de bacs surveillés). La définition factice `'{}'` du test inclut désormais l'étape `fin` / bloc `signature`. | **exécuté OK** (31/31) |
| `PwaTest.php` | Commit `d516fe0` (v257) a extrait le nouveau chargeur F2 dans `src/Vues/chargeur.php` (4 arrêts `app-loader__arret`, logo `#E5202E`) et V1.7.0.6 a ajouté `personnalise.css`. Checks adaptés. | **exécuté OK** (118/118) |
| `chargement-ecrans.test.mjs` | Ajout des 5 sous-modules d'écran importés par d'autres écrans (`bilan-bacs.js`, `collecte-bureau.js`, `deroule-blocs.js`, `palettes-bureau.js`, `signalements.js`) + `connection: 'close'` et `r.body?.cancel()` pour éviter le crash `undici` sur Node v24.22.1. | **exécuté OK** (30/30) |
| `dock-badges.test.mjs` | Ajout de `childNodes: []` dans le stub DOM du test pour `majVisibiliteProduitsDock()` (`liquid-glass.js:454`). | **exécuté OK** (1/1) |
| `forfaits.test.mjs` | `cadenas(page)` compte les icônes *visibles* (`#lg-dock .di:not([hidden]) .pf-marque`, soit 2 : `repartition` et `stats`) et non les icônes cachées (`produits`, `colis`, `consignes`). Attente explicite `waitFor` (10 s) pour l'ouverture asynchrone de « Bien démarrer ». | **exécuté OK** (34/34) |

*(Note observée dans `v16-e2e.test.mjs` M13 : texte contenant `undefined km · undefined → ~undefined` — à inspecter pendant le lot 3/6.)*

### 4. Questions métier en attente
1. `activite.choisir` : `docs/FORFAITS.md` (V1.7.0.1) indique que toute activité peut être choisie quel que soit le forfait, seuls ses modules/fonctions payants étant verrouillés côté serveur (`FORFAIT_FONCTION`). À confirmer par Hamdi vis-à-vis de la phrase du lot 2 (« Le forfait exigé par chaque type est contrôlé par le serveur »).

---

## Lot 2 — Socle commun (`ActivitesTest.php`, `activites.test.mjs`)

| Cas | Résultat | Suite |
|---|---|---|
| Migrations `001→032` sur base vide (1re + 2e exécution idempotente) | **exécuté OK** | `ActivitesTest.php` |
| Migrations `026→032` sur base arrêtée à `025` et déjà remplie : données intactes (entreprise, lieu, livraison, produit) + idempotence | **exécuté OK** | `ActivitesTest.php` |
| Tables `unites`, `activites_reglages`, `consignes_mouvements`, `signalements`, `demandes_series`, `demandes_enlevement`, `bordereaux`, `deroules_brouillons`, `deroules_versions` présentes après `032` | **exécuté OK** | `ActivitesTest.php` |
| 8 types disponibles (`produits_frais`, `depose`, `colis`, `chr`, `pharmacie`, `palettes`, `collecte`, `personnalise`) | **exécuté OK** | `ActivitesTest.php` |
| Contrôle serveur du forfait sur les modules/fonctions exigés par chaque type (`unites.liste`, `demandes.liste`, `consignes.soldes`, `signalements.liste`, `bordereaux.detail`, `ecarts.retrouver`, `produits.save`, `deroule.lire`, `preparation.semaine`, `produits.modele`) + `modules.unites` `verrouille` / `ouvert` | **exécuté OK** | `ActivitesTest.php` |
| Changement de type refusé pendant une tournée en cours (`409 TOURNEES_EN_COURS`) | **exécuté OK** | `ActivitesTest.php` |
| Aller-retour `produits_frais → colis → produits_frais` : protocole magasin v3, motifs d'échec et durées (27/14) intacts | **exécuté OK** | `ActivitesTest.php` |
| Livraison ouverte figée sur son `protocole_id` / `protocole_version` après changement des paramètres CHR | **exécuté OK** | `ActivitesTest.php` |
| Ancienne fiche CHR garde ses mots et sa définition après passage à Colis | **exécuté OK** | `ActivitesTest.php` |
| Parité moteur PHP / JS (`obligationsEtapeSatisfaite`, `actionApplicable`, `extraireDefautsParUnite` sur 5 cas dont `EN-AAAAA :` et `EN-AAAAA-2`) | **exécuté OK** | `ActivitesTest.php` |
| Étapes (`ouverture`, `groupe_libre`, `cloture`), seuils `-18,0` / `-18.0` / `-17,9` et plage `2,0–8,0` / `1,9` / `8,1`, `activiteDeDefinition`, deux corrections Collecte | **exécuté OK** | `activites.test.mjs` |
| Téléphone hors ligne avec ancienne configuration en cache IndexedDB : config restituée, aucun écran vide, 0 erreur JS | **exécuté OK** | `activites.test.mjs` |

Bilans : `ActivitesTest.php` **75/75 OK** · `activites.test.mjs` **16/16 OK**. Aucun défaut de code trouvé dans le lot 2.

## Lot 3 — Parcours complets des 8 types

| Type | Suite PHP | Suite JS (Playwright) | Statut |
|---|---|---|---|
| Produits frais | `LivraisonPreuvesTest.php` (63/63) | `produits-frais.test.mjs` (21/21) | **exécuté OK** |
| Dépose avec BL | `DeposeTest.php` (25/25) | *(fiche partagée testée via `produits-frais.test.mjs`)* | **exécuté OK** |
| Colis | `ColisTest.php` (28/28) | `colis.test.mjs` (21/21) | **exécuté OK** |
| Restauration / CHR | `RestaurationTest.php` (18/18) | `restauration.test.mjs` (21/21) | **exécuté OK** |
| Pharmacie & santé | `PharmacieTest.php` (16/16) | `pharmacie.test.mjs` (21/21) | **exécuté OK** |
| Palettes | `PalettesTest.php` (13/13) | `palettes.test.mjs` (21/21) | **exécuté OK** |
| Collecte & enlèvement | `CollecteTest.php` (17/17) | `collecte.test.mjs` (22/22) | **exécuté OK** |
| Personnalisé | `PersonnaliseTest.php` (18/18) | `personnalise.test.mjs` (21/21) | **exécuté OK** |

*Défaut code trouvé et corrigé au lot 3 :*
- **Critique (`src/Repositories/ConsignesRepository.php:54`)** : `TypeError` PHP 8.3 (`mb_substr()` recevait un `int`) causant un **HTTP 500** sur `livraison.verrouiller` en CHR si une clé de ligne de consigne est numérique. Corrigé par cast `(string)` sur `$code` et le libellé.

*Points du lot 3 couverts par les suites :* choix d'activité, création données du jour, tournée/arrêt, livraison/verrouillage + signature PNG, échec + annulation, vérification base, fiches téléphone/bureau, écrans propres en 1440×900 et 390×844 (0 erreur console hors `route.legs` 503 sans OSRM, aucun `undefined`/`null`/`NaN`/`[object Object]`/`0/0`, pas de débordement horizontal), hors ligne avec config en cache, double envoi idempotent et désordre (Colis), droits (autre chauffeur, autre entreprise, préparateur, mode « Voir en tant que »).

---

## Lot 4 — Cas propres à chaque type et annexe

| Type | Cas exécutés OK | Non exécutés (à vérifier à la main ou hors périmètre automatique) |
|---|---|---|
| Produits frais | Chargement, périmés, BL modifié avec motif, signature, préparateur (`LivraisonPreuvesTest.php`) | — |
| Dépose | Sans écart, avec écart sans motif (409), avec écart + motif (`DeposeTest.php`) | — |
| Colis | 6 modes de remise (`main_propre`, `voisin`, `gardien`, `boite`, `lieu_sur`, `relais`), fin sans signature, aller-retour Frais v3, livraison ouverte figée, désordre + double envoi, code `<script>`, même immeuble 2 destinataires (`ColisTest.php`) | Annexe : arrêt unique en échec (« Colis remis 0 sur 1 » / « Livrées 0 ») à l'écran de fin de tournée |
| Restauration | Pro 3 protocoles CHR (sans dépose), aller-retour Frais motifs, seuil personnalisé, ancienne fiche CHR après retour, seuil figé, `-18,0` vs `-17,9`, double verrouillage = pas de doublon consignes, tournée supprimée solde inchangé, droits soldes, règle « Écarts BL » (0 / 1 / 0) (`RestaurationTest.php`) | Annexe : clic UI sur le lien « Voir ses consignes » de la fiche point |
| Pharmacie | `2,0`/`8,0` OK vs `1,9`/`8,1` hors plage, froid seul sans ambiant, signalement idempotent avant livraison, corrections `19,4 → 9,4 → 5,4`, export signalements, livraison ouverte figée, `unites.rendre`, droits (`PharmacieTest.php`) | Annexe : appui long scellé, double appui « Laisser au dépôt », température à chaque arrêt coupée + 9,4 °C, signature bac surveillé disparue si refusé |
| Palettes | SSCC `(00)+18` === 18 chiffres, caractère invisible `\x1D` en tête, « Perdues » toujours présente, calcul supports `12+4-3=13`, LV PDF 0/3/20 réserves, droits, isolation Palettes → Pharmacie (`PalettesTest.php`) | Annexe : >30 réserves sur jour passé, 12 supports visibles, seuil d'attente changé en direct, bouton « Appeler », dépassement charge utile, modèle Excel |
| Collecte | Lot 1 (`CodeCollecte` + `BordereauService` « Sans précision »), demande 9h–11h point 8h–18h inchangé, répétition sans doublon, poids `12,75 kg` et `400 g` (`13,15 kg` bordereau), double verrouillage = 1 bordereau, PDF bordereau, signature après verrouillage, droits, isolation Collecte → Palettes (`CollecteTest.php`, `collecte.test.mjs`) | Annexe : SMTP réel en panne / renvoi mail réel, motif échec affiché juste après fin de tournée, reprogrammation série, import CSV |
| Personnalisé | 7 modèles + `zero`, condition vers bloc après refusée (`CONDITION_ORDRE`), conflit de révision (409), brouillon valide (`<b>x</b>` + 80 car, signature facultative), double appui `Publier` = 1 version, droits, isolation, aller-retour Colis → Personnalisé (`PersonnaliseTest.php`), 360 px sans débordement (`personnalise.test.mjs`) | Annexe / Correctifs-2 : renommage étape x3 en UI, 2 boutons empilés en 360 px interactif, essai en mémoire brouillon « caisse » pendant Restauration, lettre de voiture Scan + Réserve |

## Lot 5 — Purges (copie isolée)

Exécutées exclusivement dans `C:\Users\hamdi\AppData\Local\Temp\pl-purge-test-v171` (sans copier `config/config.php` ni `storage/` réel ; base dédiée `prime_logistics_test_purge` ; chemin complet vérifié avant chaque lancement).

| Cas | Résultat |
|---|---|
| Pharmacie 13 mois : signature conservée (5 ans) | **exécuté OK** |
| Pharmacie 13 mois : photo ordinaire > 90 j effacée (fichier + ligne) | **exécuté OK** |
| Pharmacie 13 mois : photo de signalement non clos conservée | **exécuté OK** |
| Colis > 90 j : photo effacée | **exécuté OK** |
| Isolation multi-entreprise : photo entreprise B (conservation 730 j) conservée | **exécuté OK** |
| `purge.php --mois=12` : positions de plus de 12 mois mises à `NULL`, livraison pharmacie conservée | **exécuté OK** |
| Bordereau supprimé en cascade avec sa livraison | **exécuté OK** |
| Copie isolée et base `prime_logistics_test_purge` supprimées | **exécuté OK** |

Bilan : **9/9 OK**. Aucun défaut trouvé. `purge.php` et `purge-medias.php` n'ont jamais été lancés dans le dossier de travail.

## Lot 6 — Contrôle visuel (`tests/output/v1.7.1/`)

21 captures PNG générées sur de vraies livraisons (`produits_frais`, `colis`, `chr`, `pharmacie`, `palettes`, `collecte`, `personnalise` — écran bureau, fiche bureau 1440×900, fiche téléphone 390×844).

Images ouvertes et inspectées visuellement :
- `colis-fiche-bureau.png` : **OK** — net, `Colis remis 1 sur 1`, `PL-E2E-0001 | Carton standard | Remis`, aucun chevauchement ni accent cassé.
- `pharmacie-fiche-tel.png` : **OK** — `Bacs remis 1 sur 1`, `BAC-E2E-01 · 2–8 °C · Remis`, `Pharmacien · signé à 18:07`.
- `chr-fiche-bureau.png` : **OK** — `Consignes` à gauche, `Fût 30 L | 2 | 1 | 1`, `4 °C`, `−19 °C`, `Produit manquant`.
- `produits_frais-fiche-bureau.png` : **OK** — `BON DE LIVRAISON · 1 ÉCART`, `6 PHOTOS`, `Périmés retirés 0`.
- `collecte-fiche-bureau.png` & `collecte-fiche-tel.png` : **OK** — preuve visuelle du lot 1 : `EN-S76M2` affiché `Sans précision` avec badge `Réserve`, poids `12,75 kg`. Détail mineur : `0 min` passe à la ligne sur 390 px.
- `palettes-fiche-bureau.png` : **OK** — `1 sur 1`, `420 kg`, SSCC `334123456789012345`, `Livrée`.
- `personnalise-bureau-deroule.png` : **OK** — éditeur `Mon déroulé`, condition `Si « Non »`, aperçu téléphone cadré.

*Observation mineure* : en arrière-plan de `collecte-fiche-bureau.png`, l'onglet gauche affiche `Unités` / `Attendues` / `Livrées` (à contrôler par Hamdi).
*Non exécuté* : conversion des fichiers `.pdf` binaires en images PNG (`pdftoppm`, `magick` et `gs` absents de la machine). Les PDF eux-mêmes (bordereau et lettres de voiture 0/3/20 réserves) sont générés et validés (`%PDF-`) dans `CollecteTest.php` et `PalettesTest.php`.

## Lot 7 — Passe finale

- **ESLint `no-undef`** sur tout `public/assets/js/**/*.js` (ESLint v10.17.0, globaux navigateur standards) : **0 erreur, 0 warning**.
- **Syntaxe** : `php -l` et `node --check` sur tous les fichiers modifiés : **0 erreur**.
- **Version des assets** : incrémentée une seule fois de `v287` à **`v288`** (`public/index.php` et `public/sw.js`).
- **Passe complète finale** (`node scripts/tests-complets.mjs`, 25 min 50 s) : **123 suites : 123 OK, 0 en échec, 0 bloquée(s)**.
  - Référence avant nouveaux types : 107/107.
  - Première passe V1.7.1 (lot 1) : 107 suites — 96 OK, 11 en échec, 0 bloquée.
  - Passe finale V1.7.1 (lot 7) : **123 suites — 123 OK, 0 en échec, 0 bloquée**.
- **Documentation** : `CHANGELOG.md` (entrée `1.7.1`) et en-tête de `docs/TESTS.md` mis à jour.
- **Note `v16-e2e.test.mjs` M13** : affichage transitoire `undefined km · undefined → ~undefined` observé sur une carte Répartition pendant le test — à vérifier lors d'un prochain lot si reproductible hors mock.
