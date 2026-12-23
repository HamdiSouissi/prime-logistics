# Prime Logistics — V1.7 « Inscription, essai, forfaits et paiement »

Maquettes et règles validées par Hamdi le 22/12/2026, réglages de l'entreprise, espace administrateur et e-mails compris. Ce document remplace toute version précédente.
Départ : version 1.6.1, branche `master`, cache `v238`.

But : une entreprise crée son compte, essaie l'application 14 jours, voit les fonctions payantes verrouillées, paie en ligne avec Stripe et reçoit une facture à chaque paiement. Hamdi gère toutes les entreprises et tous les comptes depuis l'application.

**Deux administrateurs à ne pas confondre**
- **Administrateur d'une entreprise** : rôle `admin` actuel. Il gère son entreprise, ses comptes et son forfait.
- **Administrateur Prime Logistics** : Hamdi seul, droit `proprietaire` en base. Il utilise l'application sans limite et gère toutes les entreprises.

## 0. Règles de travail

- Lis `AGENTS.md` et respecte-le. Sa ligne « Branche de travail actuelle » est périmée : mets `v1.7`.
- **Un push sur `master` déploie en production.** Crée la branche `v1.7`. Ne fusionne rien dans `master`, ne pousse rien.
- Avant de commencer : `git status`. S'il reste des modifications autres que ce prompt et `docs/maquettes/inscription-forfaits/`, arrête-toi et liste-les.
- Fais les 8 lots d'une traite, un commit par lot. **N'écris, ne modifie et ne lance aucun test** : la phase de tests vient après, avec un autre prompt.
- Ne lis, n'affiche et ne modifie jamais `config/config.php`. Les nouveaux réglages vont dans `config/config.example.php`, commentés.
- PHP natif, SQL préparé, JS natif, `textContent` pour toute donnée externe, aucun script en ligne (CSP). Pas de Composer : Stripe s'appelle en HTTPS avec `HttpClient`.
- Migrations idempotentes à partir de `025`, essayées sur la base de TEST uniquement.
- Toute nouvelle route est déclarée dans `Roles::ACTIONS`, et dans `Roles::ECRITURE` + `WRITE_ACTIONS` (`api.js`) si elle écrit.
- Version finale `1.7.0` ; cache `v239` ou plus, identique dans `public/index.php` et `public/sw.js`.

### Maquettes : référence absolue
`docs/maquettes/inscription-forfaits/` : `Main.dc.html` (inscription, propriété `etape` 1 à 5), `App.dc.html` (bureau, propriété `ecran`), `AppMobile.dc.html` (téléphone), `Facture.dc.html`, `Entreprise.dc.html` (réglages et ajout de compte, `ecran`), `Admin.dc.html` (administration sur ordinateur, `ecran`), `AdminMobile.dc.html` (téléphone, `ecran`), `Email.dc.html` (6 modèles, `modele`). Lis-les en entier : tailles, couleurs, textes et états y sont écrits. Reproduis-les avec les classes existantes de l'application. Ne copie pas leur mécanique (`x-dc`, `sc-if`, `support.js`). N'invente aucun écran ni aucun texte commercial. Les noms, dates et numéros affichés sont des exemples.

### Quatre règles à ne jamais enfreindre
1. **Aucune entreprise existante n'est limitée, bloquée ou supprimée par un traitement automatique.** La production contient de vraies données. Seule une action volontaire de Hamdi peut désactiver une entreprise.
2. **Aucune donnée de terrain n'est perdue.** `sync-queue.js` abandonne un événement qui reçoit une réponse 4xx. Une limite ou une échéance ne produit donc jamais de 4xx sur l'envoi d'une tournée commencée.
3. **Le serveur décide**, et pour l'argent, Stripe décide. Le retour du navigateur ne prouve jamais un paiement.
4. **Aucun numéro de carte ni IBAN** ne passe par notre serveur, nos formulaires ou nos journaux.

---

## LOT 1 — Base et catalogue

### 1.1 Migration `025_forfaits.sql`
- `entreprises` : `siren CHAR(9) NULL`, `adresse_siege VARCHAR(200) NULL`, `tva_intra VARCHAR(20) NULL`, `telephone VARCHAR(40) NULL`, `email_facturation VARCHAR(190) NULL`, `type_livraison ENUM('magasins','boutiques','les_deux') NULL`.
- `abonnements` (`entreprise_id` clé primaire, `ON DELETE CASCADE`) : `forfait ENUM('interne','essai','essentiel','pro','frais')`, `periodicite ENUM('mensuel','annuel') NULL`, `chauffeurs_max SMALLINT NULL`, `debut_le`, `fin_le DATETIME NULL` (NULL = sans fin), `prolonge`, `fondateur` (TINYINT), `mode ENUM('aucun','stripe','manuel','offert')`, `desactive_le DATETIME NULL`, `desactive_motif ENUM('paiement','demande','usage','autre') NULL`, `desactive_message VARCHAR(500) NULL`, `stripe_client`, `stripe_abonnement` (uniques, NULL), `stripe_statut VARCHAR(30) NULL`, `stripe_maj_le`, `moyen_paiement VARCHAR(60) NULL` (exemple : « Prélèvement SEPA, 4417 »), `impaye_depuis DATETIME NULL`, `forfait_prevu`, `chauffeurs_prevus`, `prevu_le` (NULL), `tournees_creees INT DEFAULT 0`, `rappel_j10_le`, `rappel_j13_le`, `rappel_fin_le`, `rappel_suppression_le`.
- `inscriptions` : données des étapes 1 à 3, `code_hash`, `essais_code TINYINT`, `envois TINYINT`, `password_hash`, `cgv_version`, `cgv_acceptees_le`, `ip_hash`, `cree_le`, `expire_le`, `utilisee_le`.
- `essais_siren` (`siren` clé primaire, `premier_essai_le`) : survit à la suppression de l'entreprise.
- `liens_mdp` : `token_hash`, `utilisateur_id` (cascade), `origine ENUM('invitation','oubli','administration')`, `expire_le`, `utilise_le`.
- `stripe_evenements` : `id` (identifiant Stripe, clé primaire), `type`, `recu_le`, `traite_le NULL`, `erreur NULL`.
- `factures` : `id`, `entreprise_id NULL` (`ON DELETE SET NULL`), `numero` unique, `type ENUM('facture','avoir')`, `facture_origine_id NULL`, `stripe_facture` unique, `emise_le`, `periode_debut`, `periode_fin`, `total_ht`, `tva_taux`, `total_tva`, `total_ttc` (centimes), `statut ENUM('en_cours','payee','echec','annulee')`, `payee_le`, `donnees JSON` (copie figée complète : vendeur, client, lignes), `envoyee_le`.
- `factures_compteurs` : `(type, annee)` clé primaire, `dernier INT`.
- `administration_journal` : auteur, action, entreprise, utilisateur, avant, après, quand, `email_statut ENUM('sans','envoye','echec')`. Sans clé étrangère en cascade : le journal survit aux suppressions.
- `utilisateurs` : `proprietaire TINYINT(1) NOT NULL DEFAULT 0`, `deplace_vers CHAR(36) NULL` (voir 7.5).
- **Toutes les entreprises déjà présentes reçoivent `forfait = 'interne'`, `mode = 'aucun'`, `fin_le = NULL`.** Une entreprise sans ligne `abonnements` est traitée comme `interne`, avec une ligne au journal. `scripts/create-admin.php` crée aussi un abonnement `interne`.

### 1.2 `src/Services/Forfaits/CatalogueForfaits.php`
Seule source des prix, limites et fonctions. Prix en centimes.

| | interne | essai | essentiel | pro | frais |
|---|---|---|---|---|---|
| Nom affiché | Interne | Essai gratuit | Essentiel | Pro | Frais & Magasins |
| Mensuel HT par chauffeur | – | 0 | 39,00 € | 55,00 € | 69,00 € |
| Annuel HT par chauffeur (12 mois, -10 %) | – | – | 421,20 € | 594,00 € | 745,20 € |
| Chauffeurs actifs | illimité | 3 | payés | payés | payés |
| Comptes bureau et préparateur | illimité | 2 | illimité | illimité | illimité |
| Tournées créées au total | illimité | 30 | illimité | illimité | illimité |
| Arrêts par tournée | actuel | 20 | 25 | 50 | 50 |
| Points non archivés | illimité | 200 | 500 | 2 000 | illimité |
| Historique consultable | illimité | illimité | 6 mois | 12 mois | 24 mois |

De 2 à 20 chauffeurs ; au-delà, « sur devis ». Fondateur : -20 % pendant 12 mois.

### 1.3 Fonctions
**L'essai a exactement les fonctions d'Essentiel.** `interne` et `frais` ont tout.

| Fonction | essai, essentiel | pro | Actions |
|---|---|---|---|
| `repartition` | non | oui | `repartition.*` |
| `preuves` | non | oui | `chargement.*`, `livraison.*` sauf `livraison.config` et `livraison.fiche`, `medias.upload` |
| `lettre_voiture` | non | oui | `transport.*`, `lettrevoiture.apercu`, `lettrevoiture.generer` |
| `statistiques` | non | oui | `stats.apercu`, `stats.tournees`, `stats.chauffeurs` |
| `scan_adresse` | non | oui | `scan_address` |
| `produits_saisie` | non | oui | `produits.catalogue`, `produits.save` |
| `magasin` | non | non | protocole `produits_frais_magasin`, `activite.choisir`, périmés |
| `preparation` | non | non | `preparation.*`, rôle préparateur |
| `produits_import` | non | non | `produits.import.*`, `produits.modele`, `produits.dernier_import`, `produits.desactiver` |
| `stats_magasin` | non | non | `stats.magasins`, `stats.produits` |
| `recommandations` | non | non | `stats.recommandations`, `stats.reco.ignorer` |

- Les anciens documents restent lisibles après un changement de forfait : `lettrevoiture.liste`, `lettrevoiture.pdf`, `medias.get`, `livraison.fiche` ne sont jamais bloqués.
- **Essai et Essentiel** : `livraison.config` ne renvoie aucun protocole. Le chauffeur a le parcours simple Arrivé / Terminé / Échec, déjà présent quand `protocolePourArret()` ne trouve rien. Vérifie que le chargement obligatoire disparaît aussi au démarrage.
- **Pro** : protocole `depose_boutique` pour les points Magasin et Boutique ; lignes du bon par recherche ou ajout de produit ; pas de périmés.
- Le protocole est figé au démarrage : un changement de forfait ne modifie jamais une tournée en cours.

---

## LOT 2 — Contrôle par le serveur

### 2.1 `ForfaitService::etat()`
Renvoie `{ code, nom, statut, finLe, joursRestants, limites, usage, fonctions, prevu, facturation }`. Le statut est calculé, jamais stocké :
- `actif` ;
- `tolerance` : paiement en échec depuis moins de 7 jours, ou forfait manuel échu depuis moins de 15 jours. Tout fonctionne, avec un rappel ;
- `lecture_seule` : essai fini, forfait offert arrivé à sa fin, tolérance dépassée, ou abonnement Stripe `canceled`, `unpaid`, `incomplete_expired` après la fin de la période payée ;
- `desactivee` : `desactive_le` renseigné. Passe avant tous les autres statuts (2.5).

Une lecture en base par requête au maximum, jointe à `SessionsRepository::findValide` avec le même repli que pour la migration 005. `auth.login`, `auth.me` et « Voir en tant que » renvoient `entreprise.forfait`. Chauffeur et préparateur ne reçoivent que `statut`, `fonctions` et la limite d'arrêts.

### 2.2 Garde dans `public/api/index.php`, après rôles et CSRF
1. Fonction absente → 403 `FORFAIT_FONCTION`, avec la fonction et le forfait requis.
2. Lecture seule → 403 `FORFAIT_LECTURE_SEULE` pour toutes les actions de `Roles::ECRITURE`, plus `optimize`, `scan_address`, `parse-addresses`, `summary`, `import`, `import.localiser`, `stats.recommandations`.

Toujours permis : `auth.*`, `compte.domicile`, `client.erreur`, `push.*`, `notifications.read`, `users.deactivate`, `users.reset_password`, `forfait.*`, `facture.*`, `entreprise.*`, `proprio.*`, lectures, exports, `predict`, `route`, `route.legs`.

**Exception terrain (règle 2)** : `tours.sync`, `tours.position`, `chargement.enregistrer`, `livraison.enregistrer`, `livraison.verrouiller`, `medias.upload` ne sont **jamais** refusées à cause du forfait, d'une fonction, d'une date ou d'une désactivation. `optimize` reste permis au chauffeur qui a une tournée en cours. Le blocage d'un nouveau départ se fait dans l'application (4.6). Un départ daté d'après la fin est accepté et noté au journal.

### 2.3 Limites → 403 `FORFAIT_LIMITE` avec `{ limite, maximum, actuel }`
Contrôle dans la même transaction que l'écriture, avec `SELECT … FOR UPDATE` sur `abonnements`.

| Limite | Où |
|---|---|
| Chauffeurs, comptes bureau | `users.create`, `users.update` |
| Tournées créées | `planning.assign`, `planning.copy_previous_week`, `tourneelibre.creer`, `tourneelibre.reutiliser`, `repartition.affecter`. Supprimer ne rend pas le crédit |
| Arrêts par tournée | `tourtypes.save`, `tourtypes.move_places`, `points.deplacer`, `tourneelibre.*`, `repartition.affecter`, `optimize`, et l'affectation d'une tournée type trop longue |
| Points | `places.save` (création), `places.import`, `migration.import_device`, import de tournées types. Un import qui dépasse est refusé en entier avant toute écriture : « Ce fichier ajoute 80 points. Il vous en reste 35. » |

Cherche avec `rg` tout autre chemin de création et liste-le dans ton compte rendu. Après un changement de forfait, rien n'est supprimé ni désactivé : seule la création est refusée. Historique : filtre de date côté serveur sur `history.*`, `historique.*` et les exports, sans rien effacer.

### 2.4 Trafic pendant l'essai
Pour `essai`, force `$useLiveTraffic = false` (`optimize`, `predict`, répartition). Ajoute un compteur mensuel des requêtes TomTom par entreprise.

### 2.5 Entreprise désactivée
- La connexion reste possible, mais l'application n'affiche que l'écran `AdminMobile.dc.html` : `bloque` pour l'administrateur, `bloqueChauffeur` pour les autres rôles. Sur ordinateur, même contenu centré, 420 px de large. Le texte « Contactez votre responsable » vaut pour chauffeur, dispatcher et préparateur.
- Toutes les actions répondent 403 `ENTREPRISE_DESACTIVEE`, sauf `auth.*`, `client.erreur`, l'exception terrain de 2.2 et, pour l'administrateur, `forfait.*` et `facture.*`.
- **Un chauffeur qui a une tournée commencée la termine normalement** : ses lectures, `optimize` et ses envois restent permis jusqu'à la fin, puis l'écran de pause s'affiche. Les envois en attente sur les téléphones partent toujours.
- `api.js` reconnaît `ENTREPRISE_DESACTIVEE` et affiche l'écran sans fermer la session ni vider la file d'envoi. « Réessayer » relit `auth.me`.
- Motif `paiement` : « Régler le paiement » ouvre la facture due sur la page de Stripe, sinon « Mon forfait ». **Le paiement confirmé par le webhook réactive l'entreprise.** Autres motifs : pas de bouton de paiement, seul Hamdi réactive. Affiche le motif en clair et le message de Hamdi s'il existe.

---

## LOT 3 — Inscription, e-mails, mot de passe

### 3.1 `src/Support/Mailer.php`
Client SMTP natif (TLS, authentification), texte + HTML simple, pièces jointes PDF. Bloc `mail` dans la config : `hote`, `port`, `securite`, `utilisateur`, `mot_de_passe`, `expediteur`, `nom_expediteur`, `alerte_proprietaire`. Sans configuration : fichier dans `storage/logs/mails/` en local, erreur journalisée en production. Jamais de code, de jeton ni de mot de passe dans un journal. Bloque l'injection d'en-têtes.

### 3.2 Page `/inscription`
- Fichier `public/inscription.php`, adresse sans `.php` par `.htaccess`, mêmes en-têtes et CSP que `index.php`. Polices Jost et Hanken Grotesk **hébergées dans `assets/fonts/`**, avec leur licence.
- **Piège** : `sw.js` répond à toute navigation avec la coquille de l'application (`request.mode === 'navigate'`). Exclus `/inscription`, `/nouveau-mot-de-passe` et le retour de Stripe avant ce test.
- `?forfait=pro` (ou `essentiel`, `frais`) venant de la landing page : après la création du compte, ouvre directement « Mon forfait » sur ce forfait. Le client peut fermer et garder l'essai.
- `inscription.ouverte` vaut `false` par défaut. Fermée : page « Les inscriptions ouvrent bientôt » avec l'e-mail de contact, API en 403.

### 3.3 Les 4 étapes
1. **Entreprise** : SIREN (9 chiffres, clé de Luhn), nom, adresse. Remplissage par l'API publique gratuite `https://recherche-entreprises.api.gouv.fr/search?q={siren}`, appelée par le serveur, délai 4 s, cache 24 h. Panne ou absence de résultat : saisie manuelle, jamais de blocage.
2. **Dépôt et chauffeurs** : case « Le dépôt est à l'adresse du siège », sinon recherche d'adresse existante ; nombre de chauffeurs ; type de livraison. L'adresse doit être localisée ; sinon le dépôt reste à régler dans « Bien démarrer ».
3. **Accès** : nom, téléphone facultatif, e-mail, mot de passe (10 caractères minimum, 72 octets maximum), case **non cochée par défaut** d'acceptation des conditions et de la confidentialité, avec les deux liens. Enregistre la version et la date d'acceptation.
4. **Code** : 6 chiffres par e-mail, valable 15 minutes, stocké haché, 5 essais, 3 envois par heure, 60 s entre deux envois.
- Limites : 5 inscriptions par heure et par IP, champ piège, `OriginGuard`. Les étapes se gardent dans la mémoire de la page, jamais le mot de passe dans le stockage du navigateur.
- L'écran ne révèle jamais qu'un e-mail existe. S'il existe déjà dans **n'importe quelle** entreprise, le message reçu dit « Vous avez déjà un compte » et l'écran du code reste identique.
- Code juste : en une transaction, entreprise + dépôt + administrateur + abonnement `essai` (`fin_le` = maintenant + 14 jours) + `essais_siren`. Connexion, puis écran « Votre essai a commencé ». **Le compteur démarre ici.**
- SIREN déjà dans `essais_siren` : le compte est créé en lecture seule, sur « Mon forfait », avec « Cette entreprise a déjà utilisé son essai gratuit. » Si une entreprise active utilise déjà ce SIREN, refuse et invite à contacter son administrateur ou le support.

### 3.4 Mot de passe oublié
Un client seul administrateur n'a personne pour lui donner un mot de passe temporaire. `auth.mdp.demander` et `auth.mdp.changer` (publiques, 5 par heure et par IP) : lien valable 1 heure, à usage unique, ferme toutes les sessions. Réponse identique que le compte existe ou non. Ajoute un champ e-mail et « Recevoir un lien » en haut de la feuille actuelle ; garde l'explication pour les chauffeurs.
La page `/nouveau-mot-de-passe` sert aux trois origines de `liens_mdp`. Durées : invitation 7 jours, oubli et administration 1 heure. Un nouveau lien annule les précédents du même compte. Lien expiré : « Ce lien a expiré. » avec « Recevoir un lien ». Le jeton est retiré de l'adresse affichée dès l'ouverture, et la page envoie `Referrer-Policy: no-referrer`.

### 3.5 E-mails
Un seul gabarit HTML, fidèle à `Email.dc.html` (tableaux HTML et styles en ligne pour les messageries, version texte jointe, logo hébergé sur notre domaine). L'envoi part **après** la validation en base. S'il échoue, l'action reste faite, le journal note `echec` et l'écran dit « C'est fait, mais l'e-mail n'est pas parti. » avec « Renvoyer ».

| Événement | Destinataire | Modèle ou objet |
|---|---|---|
| Compte créé, par l'administrateur d'une entreprise ou par Hamdi | Le nouveau compte | `invitation` ; les lignes Forfait et Durée seulement pour un administrateur |
| Lien de mot de passe | Le compte | `motdepasse` |
| Forfait offert | Administrateurs de l'entreprise | `forfait` ; sans date de fin : « Durée : illimitée » et sans la phrase « Nous vous écrirons avant la fin » |
| Essai prolongé | Administrateurs | « Votre essai est prolongé », nouvelle date de fin |
| Entreprise désactivée | Administrateurs | `desactivee`, motif et message ; bouton « Nous écrire » si le motif n'est pas le paiement |
| Entreprise réactivée | Administrateurs | `reactivee` |
| Compte changé d'entreprise | Le compte | `affectation` |
| Compte désactivé ou réactivé | Le compte | « Votre compte est désactivé » / « Votre compte est de nouveau actif » |
| Rôle modifié | Le compte | « Votre rôle a changé », avant et après |
| Données de l'entreprise modifiées | Administrateurs ; ancienne adresse aussi si l'e-mail des factures change | « Les données de votre entreprise ont changé », champs modifiés |
| Forfait choisi ou changé par le client, résiliation | Administrateurs | « Votre forfait Pro est actif », ou le changement prévu et sa date |

Les événements sans modèle reprennent le même gabarit : titre court, une phrase, lignes d'information, bouton « Ouvrir Prime Logistics ». Jamais de mot de passe dans un e-mail.

---

## LOT 4 — Écrans de l'application

Aucun changement visuel pour une entreprise `interne`, sauf les points 9 et 10. Vérifie 375 px et 1366 × 768 : à cette hauteur, le contenu des fenêtres défile et les boutons restent visibles.

1. **Bien démarrer** (`ecran=demarrage`) : ouverte à la première connexion de l'administrateur, puis depuis « Aide ». Les 4 lignes se cochent selon les vraies données. Elle ne revient plus seule une fois tout coché ou fermée.
2. **Pastille de forfait** dans la barre de menus, et en haut sur téléphone : « Essai, 9 jours », « Pro », « Essai terminé », « Paiement à régler ». Elle ouvre « Mon forfait ». Visible pour l'administrateur ; le dispatcher la voit sans les prix.
3. **Cadenas** (`ecran=verrou`) : pastille cadenas sur l'icône du Dock. Au clic, fenêtre avec aperçu flouté fait de formes neutres, **sans aucune vraie donnée**, titre, phrase, prix, « Passer à … », « Comparer ». Même fenêtre pour les fonctions placées dans un écran (preuves, lettre de voiture, scan). Les textes sont dans la maquette ; pour le scan : « Photographiez l'étiquette, l'adresse se remplit. ». Le dispatcher voit « Demandez à votre administrateur ». Le chauffeur et le préparateur ne voient ni cadenas ni prix.
4. **Mon forfait** (`forfait`, `actif`, `fin`) : jours restants ou échéance, consommation (orange à 80 %, rouge à 100 %), chauffeurs de 2 à 20 (jamais moins que les chauffeurs actifs pour un forfait payant), mensuel ou annuel, 3 cartes. « Recommandé » sur Pro tant qu'aucun forfait n'est choisi, puis « Actuel ».
5. **Messages** : limite atteinte → alerte existante, « Voir les forfaits » et « Fermer », sans perdre la saisie. Lecture seule → bandeau rouge pâle « Essai terminé : consultation et export seulement. » `api.js` et `sync-queue.js` reconnaissent les codes `FORFAIT_*` et ne relancent pas la requête.
6. **Chauffeur en lecture seule** : « Démarrer la tournée » désactivé avec « Compte en pause. Contactez votre responsable. » Une tournée commencée va au bout, même hors ligne. Sans information récente sur le téléphone, autorise le démarrage.
7. **Connexion** : lien « Essayer gratuitement 14 jours » vers `/inscription`, visible si l'inscription est ouverte.
8. **Liens CGV, Confidentialité, Mentions légales** aux emplacements des maquettes et dans « À propos », lus dans la config `legal` : `https://primevisionsolutions.fr/cgv`, `/confidentialite`, `/mentions-legales`. Ouverture dans un nouvel onglet, `rel="noopener"`.
9. **Réglages, « Entreprise »** (`Entreprise.dc.html`, `voir` et `modifier`) : première ligne des réglages, pour l'administrateur seulement, sur ordinateur et téléphone. Actions `entreprise.lire` et `entreprise.modifier`, réservées au rôle `admin`, toujours sur l'entreprise de la session : aucun identifiant d'entreprise n'est lu dans la requête.
   - Le SIREN n'est plus modifiable une fois enregistré. S'il est vide (entreprises existantes), il peut être saisi une fois, avec la clé de Luhn, et il est refusé s'il existe déjà.
   - Nom et adresse obligatoires. Contrôle du format de la TVA, du téléphone et de l'e-mail.
   - La ligne Dépôt ouvre l'écran de dépôt existant ; elle n'est pas dupliquée.
   - Après l'enregistrement : mise à jour du client Stripe s'il existe, île « Informations enregistrées. Une confirmation est envoyée par e-mail. ». Les factures émises ne changent pas. Permis aussi en lecture seule.
10. **Ajouter un compte** (`ecran=compte`) : seul l'administrateur peut créer un compte, pour les 4 rôles. `users.*` est déjà réservé à `admin` dans `Roles.php` : ne l'ouvre à personne d'autre. Le dispatcher garde l'Équipe en lecture.
   - `users.create` envoie une invitation au lieu d'afficher un mot de passe temporaire. Le compte reçoit un mot de passe aléatoire inconnu de tous jusqu'au clic.
   - Si `mail` n'est pas configuré ou si l'envoi échoue, garde le comportement actuel (mot de passe temporaire affiché une fois). Garde aussi le bouton actuel de mot de passe temporaire dans la fiche : certains chauffeurs n'ont pas accès à leur e-mail.
   - Un e-mail déjà actif dans une autre entreprise est refusé, sans dire où : « Cet e-mail ne peut pas être utilisé. Contactez-nous. »

---

## LOT 5 — Paiement Stripe

Consulte la documentation officielle avant de coder, en particulier `docs.stripe.com/billing/subscriptions/webhooks` et `docs.stripe.com/billing/subscriptions/sepa-debit`. **Fixe la version de l'API** dans l'en-tête `Stripe-Version` et note-la dans `docs/FORFAITS.md` : la place de l'abonnement dans l'objet facture a changé en 2025.

### 5.1 Configuration
Bloc `stripe` : `cle_secrete`, `secret_webhook`, `mode` (`test` ou `live`), `taux_tva_id`. Clés côté serveur seulement. Une clé `live` est refusée si l'application n'est pas en production, une clé `test` si elle l'est, sauf réglage explicite.
`scripts/stripe-configurer.php` (ligne de commande, relançable) crée ou retrouve par `lookup_key` les 3 produits, 6 prix HT par chauffeur, le taux de TVA et le coupon fondateur. Il affiche ce qu'il va faire et demande une confirmation en `live`.

### 5.2 Premier achat
- `forfait.payer` (administrateur) : valide forfait, périodicité, chauffeurs et moyen (`sepa_debit` ou `card`) **côté serveur**, crée le client Stripe si besoin, puis une session Stripe Checkout en mode abonnement, quantité = chauffeurs, TVA, langue française, `client_reference_id` = entreprise, clé d'idempotence. Redirige vers la page de Stripe. Aucun prix ne vient du navigateur.
- Refuse un second abonnement si un abonnement Stripe est déjà en cours.
- Retour de Stripe : page « Nous vérifions votre paiement… » qui interroge `forfait.etat`. **Ce retour n'active rien.**
- L'activation vient du webhook. Pour le SEPA, le paiement est confirmé plusieurs jours plus tard : ouvre l'accès dès que la session est terminée avec un mandat valide, et affiche « Prélèvement en cours ».

### 5.3 Webhook `public/stripe-webhook.php`
- Hors `OriginGuard`, CSRF et session. Corps brut, 1 Mo maximum. Signature HMAC vérifiée avec `hash_equals` et 5 minutes de tolérance ; sinon 400.
- Chaque événement est inséré dans `stripe_evenements` : déjà traité → 200 sans effet. Erreur de traitement → 500, Stripe renverra.
- Les événements arrivent parfois en double ou dans le désordre : **relis l'abonnement ou la facture chez Stripe** et applique son état actuel, jamais seulement le contenu reçu.
- Événements : `checkout.session.completed`, `checkout.session.async_payment_failed`, `customer.subscription.created`, `.updated`, `.deleted`, `invoice.created` (répondre 200, sinon Stripe retarde la facture), `invoice.finalized`, `invoice.finalization_failed`, `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`, `charge.refunded`, `charge.dispute.created`.
- Échec de paiement : `impaye_depuis`, e-mail avec un lien pour changer de moyen de paiement, tolérance de 7 jours, puis lecture seule. Paiement reçu : tout se rouvre aussitôt. Litige : alerte à Hamdi, aucune coupure automatique.

### 5.4 Changements
- **Forfait supérieur ou plus de chauffeurs** : immédiat, différence calculée et facturée par Stripe. Affiche avant validation le montant exact donné par l'aperçu de facture de Stripe. Les droits s'ouvrent quand Stripe confirme le changement.
- **Forfait inférieur, moins de chauffeurs, annuel vers mensuel** : à l'échéance, par un échéancier d'abonnement Stripe. Affiche « Essentiel prendra le relais le … » et permet d'annuler ce changement.
- **Résiliation** : bouton « Résilier l'abonnement » en bas de « Factures et paiement », avec confirmation. Accès gardé jusqu'à la fin de la période payée, réactivable avant.
- « Modifier le paiement » ouvre le portail client de Stripe, limité au moyen de paiement.
- Le forfait `manuel` (virement, client sur devis) se règle avec `scripts/forfait-manuel.php`, sans écran dans cette version.
- **Forfait offert et Stripe** : pendant un forfait `offert`, un événement Stripe met à jour les colonnes `stripe_*` et les factures, mais ne change ni le forfait ni sa fin. Si l'entreprise a un abonnement Stripe actif, Hamdi doit confirmer : « Cette entreprise paie déjà par Stripe. Son abonnement s'arrêtera le … et ne sera pas renouvelé. » Un client qui achète pendant un forfait offert passe en `stripe` dès la confirmation du paiement.

---

## LOT 6 — Factures

Règle de Hamdi : **chaque achat a sa facture.**
- Une seule facture existe par paiement : la nôtre. Les e-mails de facture de Stripe doivent être coupés (à écrire dans la documentation).
- Création sur `invoice.finalized`, si le montant est supérieur à zéro : numéro `PL-2026-0001`, suite continue par année attribuée sous verrou, sans trou ni doublon. `stripe_facture` unique empêche une seconde facture.
- **Les montants et les lignes viennent de la facture Stripe**, prorata et remises compris. Ne recalcule rien ; si HT + TVA ≠ TTC, enregistre une erreur et préviens Hamdi au lieu d'émettre.
- PDF avec `fpdf`, comme `LettreVoiturePdf`, fidèle à `Facture.dc.html`. `donnees` fige vendeur et client à l'émission : une facture émise ne change plus.
- Vendeur, dans la config `facturation` : PRIME VISION SOLUTIONS, SASU, 25 rue de Ponthieu, 75008 Paris, SIRET 13049357000019, TVA FR71130493570, contact@primevisionsolutions.fr, `capital`, `rcs_ville`, `penalites_taux`, `tva_taux` (20). **Si `capital`, `rcs_ville` ou `penalites_taux` est vide, le paiement en mode `live` est refusé** avec un message clair pour le propriétaire. N'invente pas ces valeurs. Si `tva_taux` vaut 0 : « TVA non applicable, art. 293 B du CGI ».
- Statut : « En cours de prélèvement », « Payée », « Échec ». Le PDF indique l'état au moment du téléchargement sans modifier le reste.
- E-mail avec le PDF joint à `email_facturation`, sinon à l'administrateur. Un échec d'envoi ne bloque rien et se relance dans la tâche quotidienne.
- Remboursement : un **avoir** numéroté `PL-AV-2026-0001`, lié à la facture. Une facture n'est jamais supprimée ni renumérotée.
- Conservation 10 ans, même après la suppression de l'entreprise. Ni `purge.php` ni la fin d'essai n'y touchent.
- Écran « Factures et paiement » (`ecran=factures`) : `facture.liste`, `facture.pdf`, `facture.email`. Administrateur seulement, et seulement ses factures.
- Garde les données structurées (SIREN client, taux, lignes, période) : l'émission de factures électroniques devient obligatoire pour les petites entreprises le 1er septembre 2027. Ne développe pas cet envoi maintenant.

---

## LOT 7 — Administration Prime Logistics

Maquettes `Admin.dc.html` et `AdminMobile.dc.html`. Une icône « Administration » de plus dans le Dock, visible par Hamdi seul. Il garde toute l'application, sans limite : son entreprise est `interne`, pastille « Accès illimité ».

### 7.1 Droit et sécurité
- `utilisateurs.proprietaire = 1`, vérifié en base **par identifiant** à chaque action `proprio.*`, sur l'utilisateur réel et hors « Voir en tant que ». Jamais par e-mail. Seul `scripts/definir-proprietaire.php --email=…` donne ce droit ; il refuse si l'e-mail existe dans plusieurs entreprises. Aucune action de l'API ne lit ni n'écrit ce champ, et `auth.me` ne le renvoie qu'à l'intéressé.
- Ces actions sont les seules à recevoir un identifiant d'entreprise. Garde-les dans un fichier à part, `src/Api/Metier/Proprietaire.php`, avec leur propre garde. Les dépôts existants restent filtrés par l'entreprise de la session.
- Chaque écriture : CSRF, transaction, `administration_journal`, e-mail (3.5).
- **Aucun accès aux données métier d'un client** : ni points, ni tournées, ni photos, ni positions. Seulement les comptes, le forfait et des compteurs.
- L'entreprise et le compte de Hamdi ne peuvent être ni désactivés ni déplacés.

### 7.2 Entreprises
- Liste (`entreprises`) : recherche, filtres avec nombres (Toutes, Essai, Payant, Gratuit, Paiement à régler, Désactivée), 50 lignes par page. Les entreprises `interne` s'affichent « Interne », échéance « Illimité », et ne comptent que dans « Toutes ».
- Fiche (`fiche`) : contact, SIREN, adresse, forfait et consommation, comptes, historique tiré du journal. « Modifier les données » ouvre le formulaire de 4.9 ; Hamdi peut en plus corriger le SIREN. « Ajouter un compte » ouvre celui de 4.10.
- « Prolonger de 7 jours » : une fois par essai.

### 7.3 Donner un forfait (`offrir`)
Essentiel, Pro ou Frais & Magasins ; 1, 3, 6, 12 mois, date précise (dans le futur) ou illimité ; nombre de chauffeurs, au moins égal aux chauffeurs actifs. `mode = 'offert'`, actif tout de suite, aucun paiement, aucune facture. Rappels à 15 et 3 jours de la fin, puis lecture seule. **Aucun paiement ne démarre jamais tout seul.** Donner un nouveau forfait remplace le précédent.

### 7.4 Désactiver et réactiver (`desactiver`, `desactivee`)
- Motif obligatoire, message facultatif. Effets : 2.5. Rien n'est supprimé, et une entreprise désactivée n'entre jamais dans la suppression automatique.
- « Arrêter aussi son abonnement Stripe » : visible seulement s'il y en a un, cochée par défaut. Arrêt immédiat, sans remboursement automatique ; une facture due reste payable. Case décochée : les prélèvements continuent.
- Si Stripe ne répond pas, l'entreprise est désactivée quand même et l'écran le dit : « L'abonnement Stripe n'a pas été arrêté. » avec « Réessayer ».
- Réactiver rend l'accès avec le forfait en cours. S'il est échu ou si l'abonnement a été arrêté, l'entreprise revient en lecture seule et doit choisir un forfait, ou Hamdi lui en donne un.

### 7.5 Utilisateurs (`utilisateurs`, `lien`, `affecter`)
- Tous les comptes de toutes les entreprises, recherche par nom ou e-mail, 50 par page. États : Actif, Jamais venu, Désactivé.
- « Envoyer un lien de mot de passe » : lien de 1 heure. Le mot de passe actuel marche jusqu'au changement, puis toutes les sessions se ferment. Limite : 5 liens par heure et par compte. Hamdi ne voit jamais le lien ni un mot de passe.
- Désactiver ou réactiver un compte. Impossible pour le dernier administrateur actif d'une entreprise.
- **Changer d'entreprise : ne modifie jamais `entreprise_id` sur la ligne existante**, sinon l'ancienne entreprise perd le nom du chauffeur dans son historique. Dans une transaction : crée un nouveau compte dans l'entreprise choisie (nom, e-mail, téléphone, mot de passe haché, domicile, rôle choisi), désactive l'ancien avec `deplace_vers`, ferme ses sessions, supprime ses abonnements push. Tournées, lettres de voiture et profil de transport restent sur l'ancien compte.
  - Refuse si une tournée est commencée, si c'est le dernier administrateur actif, ou si la limite de chauffeurs de l'entreprise d'arrivée est atteinte. S'il a des tournées à venir, annonce leur nombre : elles restent dans l'ancienne entreprise, à réaffecter.
  - L'ancien compte ne peut pas être réactivé tant que le nouveau est actif : un seul compte actif par e-mail. La liste de Hamdi ne montre que le nouveau.
  - Vérifie que `sync-queue.js` et les données locales sont séparées par compte : un envoi en attente de l'ancien compte ne doit jamais partir dans la nouvelle entreprise, ni être effacé. Sinon, corrige-le.

### 7.6 Créer une entreprise (`creer1` à `creer3`)
1. Entreprise : SIREN avec remplissage automatique (comme 3.3), nom, adresse, téléphone, e-mail des factures. SIREN déjà utilisé : refuse et propose d'ouvrir la fiche.
2. Forfait : mêmes choix que 7.3.
3. Comptes : nouveaux comptes ou comptes existants (7.5). Au moins un administrateur, et pas plus de chauffeurs que le forfait.

Rien n'est écrit avant « Créer l'entreprise » ; tout se fait en une transaction, puis les e-mails partent. Le SIREN entre dans `essais_siren` : pas d'essai gratuit ensuite. Le dépôt se règle dans « Bien démarrer ». La création marche même si `inscription.ouverte` vaut `false`.

### 7.7 Remise fondateur
`scripts/remise-fondateur.php --siren=…` : 10 entreprises au plus, contrôlé sous verrou. Pas d'écran dans cette version.

---

## LOT 8 — Tâche quotidienne et documentation

`php scripts/forfaits-quotidien.php`, relançable le même jour sans double envoi :
1. E-mails d'essai aux jours 10 et 13, puis à la fin.
2. Rappel d'échéance des forfaits manuels et offerts à 15 et 3 jours.
3. Rapprochement Stripe : relit les abonnements actifs et corrige un webhook manqué ; signale toute facture Stripe payée sans facture chez nous et la crée.
4. Factures non envoyées par e-mail : nouvel essai.
5. Jour 38 : « Vos données seront supprimées dans 7 jours. Exportez votre historique. » Jour 45 : suppression.
6. Effacement des inscriptions et liens expirés depuis plus de 7 jours.

**Suppression, sécurités obligatoires**
- Seulement si `forfait = 'essai'`, entreprise non désactivée, fin dépassée de 30 jours, **aucun abonnement Stripe ni facture**, et rappel envoyé avec succès au moins 6 jours avant. Relis ces conditions sous verrou juste avant. `interne`, les forfaits offerts et les clients payants, même anciens, ne sont **jamais** supprimés.
- Simulation par défaut. Suppression seulement avec `--supprimer`, 5 entreprises au maximum par passage.
- `DELETE FROM entreprises` seul échouera : `livraisons.protocole_id` est en `ON DELETE RESTRICT`. Supprime d'abord les livraisons, dans une transaction. Vérifie les clés étrangères de toutes les migrations.
- Efface les photos de cette entreprise après la validation en base, en contrôlant que le chemin reste dans son dossier.

**Documentation** : `docs/FORFAITS.md` (règles, réglage de Stripe pas à pas en test puis en réel, événements du webhook, e-mails Stripe à couper, tâche planifiée IONOS), `docs/ADMINISTRATION.md` (donner le droit à Hamdi, scripts, actions possibles), `docs/RGPD.md` (inscription, Stripe, durées, accès de Hamdi aux comptes des clients), `CHANGELOG.md`, ordre de mise en production : sauvegarde, migration 025, contrôle que toutes les entreprises existantes sont `interne`, puis fichiers.

`scripts/check-server.php` contrôle la migration, `mail`, `stripe`, `facturation`, et que les 3 pages légales répondent 200. **ERREUR si `inscription.ouverte` vaut `true` alors qu'une page légale ne répond pas** : la page CGV n'existait pas le 22/12/2026.

---

## Hors périmètre
Landing page, facture électronique, paiement dans une application Android ou iOS, autres devises, clients hors de France.

## Compte rendu attendu
Par lot : fait ou non fait, fichiers, commit. Puis : chemins de création contrôlés (2.3), clés étrangères vérifiées (lot 8), séparation des données locales par compte (7.5), version de l'API Stripe, réglages à remplir par Hamdi, écarts avec les maquettes, points non terminés dits clairement. N'annonce rien comme testé.
