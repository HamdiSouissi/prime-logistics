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
*(À exécuter)*

## Lot 4 — Cas propres à chaque type et annexe
*(À exécuter)*

## Lot 5 — Purges (copie isolée)
*(À exécuter)*

## Lot 6 — Contrôle visuel
*(À exécuter)*

## Lot 7 — Passe finale
*(À exécuter)*
