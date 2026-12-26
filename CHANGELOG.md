# Changelog — Prime Logistics

## [1.7.1] — phase de tests des huit types de livraison — 2026-12-25

Assets en `v288`. Aucune migration nouvelle.

- **Collecte (`code-collecte.js`, `collecte-bordereau.js`, `BordereauService.php`, `resume.js`)** : l'état au dépôt (`Introuvable` / `Remise à un tiers`) prime désormais sur `Réserve` en conservant la réserve dans la description (colonne Motif du PDF) ; un code cité sans texte après (`EN-AAAAA :`) passe en `Réserve` avec `Sans précision` partout (téléphone, bureau, bordereau et PDF).
- **Sécurité / écritures API (`public/assets/js/api.js`)** : ajout des 6 actions manquantes dans `WRITE_ACTIONS` (`unites.save`, `unites.supprimer`, `unites.replanifier`, `consignes.corriger`, `signalements.envoyer`, `unites.rendre`).
- **Connexion et navigation initiale (`public/assets/js/auth.js`)** : `applyAuthOutcome()` n'écrase plus une session ouverte pendant la fin du chargeur (corrigeait un retour intempestif à l'écran de connexion) ; la redirection automatique vers `Type d'activité` ne s'exécute plus si l'admin a déjà ouvert un autre écran (`Équipe`, etc.).
- **Restauration / CHR (`src/Repositories/ConsignesRepository.php`)** : correction d'un `TypeError` PHP 8.3 (HTTP 500) lors du verrouillage si un code de consigne est numérique (`(string)` sur `$code` et le libellé).
- **Stabilité UI (`public/assets/js/ui/alertes-vues.js`)** : garde `typeof` avant `document.dispatchEvent(new CustomEvent(...))`.
- **Tests V1.7.1 (123/123 suites OK)** : 16 nouvelles suites (`ActivitesTest.php`, `activites.test.mjs`, `DeposeTest.php`, `ColisTest.php`, `RestaurationTest.php`, `PharmacieTest.php`, `PalettesTest.php`, `CollecteTest.php`, `PersonnaliseTest.php`, `produits-frais.test.mjs`, `colis.test.mjs`, `restauration.test.mjs`, `pharmacie.test.mjs`, `palettes.test.mjs`, `collecte.test.mjs`, `personnalise.test.mjs`), 11 anciennes suites réconciliées, purges validées en copie isolée, contrôle visuel des captures des 8 types, ESLint `no-undef` à 0 erreur.

## [1.7.0.6] — fiche Collecte, dernière passe — 2026-12-25

Assets en `v287`. Aucune migration nouvelle.

- Statut unique d'unité de collecte (`code-collecte.js`, `fiche.js`, `scan_unites.js`) : fonction `etatUniteCollecte()` partagée entre téléphone, bureau et PDF (Réserve + motif en colonne Motif du PDF, Introuvable, Remise à un tiers, Pas prête, À enlever en gris si `!estUniteFaite()`, Enlevée en vert).
- Emballage et réserve globale (`code-collecte.js`, `fiche.js`) : affichage de l'état d'emballage (`Bon état`, `Emballage insuffisant`, `Déjà abîmé`) et de « Réserve : … » quand un défaut est saisi sans code cité, sur téléphone, bureau et PDF.
- PDF et feuille téléphone Collecte (`fiche.js`, `scan_unites.js`) : titres « FICHE DE COLLECTE », « POINT DE COLLECTE », « SIGNATURE DE L'EXPÉDITEUR » (`alt` compris), poids avec 2 décimales max uniquement en collecte (`12,75 kg`, `0,4 kg`), et `aria-label` « Collecte · … » sur téléphone.

## [1.7.0.6] — correctifs, troisième passe — 2026-12-25

Assets en `v286`. Aucune migration nouvelle.

- Accords d'unité (`activite-config.js`, `scan_unites.js`) : ajout des `statuts` selon le genre dans `activiteDeDefinition()` (mêmes libellés que `Activites.php`) et passage de l'activité dans le résultat du scan (`etatStatut('livre', act)`).
- Fiche Collecte au bureau et en PDF (`fiche.js`, `scan_unites.js`) : titre « Collecte · arrêt N », chiffres « Enlevées », « Poids » et « Au dépôt » (si déchargement), liste unique des unités signalant les réserves, bouton « Bordereau » au bureau, et en-tête de colonne « Unité » dans le PDF de collecte (Palettes conserve « Palette (SSCC) »).
- Bouton « Essayer comme un chauffeur » sur téléphone (`deroule.js`) : ajout de la classe `lv-pill--bloc`.

## [1.7.0.6] — correctifs, deuxième passe — 2026-12-25

Assets en `v285`. Aucune migration nouvelle.

- Bloquants (A1 à A4) : conservation de l'objet `etat.brouillon` après enregistrement (fermeture des feuilles ouvertes sur conflit/publication/reprise), correction des `ReferenceError` dans `ouvrirFicheBureauColis` (Colis, Palettes, Collecte) et `sectionsZones` (Pharmacie) avec contrôle ESLint `no-undef` à zéro erreur, mention « Terminée sans signature » sans heure ni « Envoi en cours… » lorsqu'une livraison Personnalisé est verrouillée sans média de signature.
- Correctifs (B1 à B6) : lecture homogène de `motif` et `note` d'échec (`string` ou `{valeur}`) sur toutes les activités, encadré d'échec motif + note au bureau et en PDF pour Personnalisé sans étape de clôture vide, obligation de motif sur tout écart d'un bon de livraison facultatif (mobile et serveur, sans refuser les livraisons déjà terminées hors ligne avec une version antérieure), boutons « Passer à la signature » et « Terminer sans signature » empilés verticalement (390 et 360 px), hauteur minimale 44 px (`flex:none`) sur « Ajouter une réserve », « Prendre la photo » et « Ajouter un motif », mots du brouillon / de la livraison propagés dans `scan_unites.js` et `resume.js`.
- Finitions (C1 à C7) : accords féminins (`bilanRemis`, `libStatut` sans doublon de statut), textes d'aide et cadre de signature sans « responsable » en Personnalisé, vrais pluriels dans l'éditeur, « Prévu X · livré Y » sur la fiche, absence de point médian orphelin dans l'onglet Réserves, mention « Jamais publié » dans S8 avant première publication, adaptation de la hauteur du cadre téléphone d'aperçu à 1280 × 800.

## [1.7.0.6] — correctifs après contrôle navigateur — 2026-12-25

Assets en `v284`. Aucune migration nouvelle.

- Bureau (« Mon déroulé ») : fenêtre affichée dans `ECRANS_BUREAU` et `personnalise.css` (1440×900, 1280×800), état d'enregistrement et version dans `.tb-title`, modales centrées `.pe-dialog` et styles inline corrigés (S5), bascule automatique S2 ↔ S9 sur redimensionnement, choix de modèle et puces de condition corrigés.
- Enregistrement et publication : modifications hors ligne conservées et renvoyées au retour du réseau, publication bloquée tant que l'enregistrement n'a pas réussi, comparateur de versions sans faux changements, contrôles serveur/client des options, lignes et types de réserve, vérification de conflit de révision sur création/reprise.
- Aperçu et essai : contexte complet sans erreur console sur les 11 blocs, essai indépendant jusqu'à la signature sans écriture dans le stockage du téléphone.
- Chauffeur, fiches et PDF : livraison sans signature verrouillée avec conservation des textes de clôture, choix « Terminer sans signature » quand facultative, impression PDF des fiches par étapes avec titre et attente des images, écarts BL (`qte_finale` / `qte_initiale`) et détails des produits/unités non livrées sur les fiches, encadré d'échec mobile, tag « Verrouillée », signature « Signé à HH:MM », cases groupées en clôture, barre d'étapes pleine largeur (2 à 6 étapes), reprise des unités sur livraison déjà ouverte.
- Isolation des autres activités : Paramètres d'un déroulé personnalisé avant Palettes/Collecte, « Attente du jour » lié au bloc `attente`, onglet « Supports » lié à `consignes`, « Code SSCC » et « Palette entière absente » liés à `nature === 'palette'`, filtres chargement liés à `protocoles.chargement`, accords `unite.statuts` selon le genre (dont `unité` au féminin sur Collecte).

## [1.7.0.6] — 2026-12-25

Assets en `v283`. **Migration `032_personnalise` à appliquer.** Non testée.

### Nouveau : activité Personnalisé
- Éditeur de déroulé bureau (« Mon déroulé », S1 à S9) : partir d'un modèle parmi les 7 activités ou de zéro, 2 à 6 étapes, 11 blocs (dont le nouveau bloc Compteur libre), conditions « Selon une réponse », enregistrement automatique avec gestion de conflit, vérification guidée, publication transactionnelle et historique/reprise de versions.
- Aperçu et essai chauffeur en mémoire avec les mêmes blocs que le terrain.
- Chauffeur et fiche (S10 à S13) : cases groupées en une carte, choix en mode question sans interférer avec le mode de remise, effacement complet des réponses et photos sous condition, résumé des réponses, fiche par étapes (mobile, bureau et PDF) figée sur les mots de sa version.

## [1.7.0.5] — 2026-12-24

Assets en `v282`. **Migration `031_collecte` à appliquer.** Non testée.

### Nouveau : activité Collecte & enlèvement
- Demandes d'enlèvement : création (contenu, nombre d'unités, poids réparti, créneau de passage effectif par demande, consigne, e-mail expéditeur), répétition hebdomadaire sur 4 semaines glissantes (respect des dates supprimées), import Excel/CSV avec modèle.
- Chauffeur : aucun chargement au départ (départ direct) ; à l'arrêt, pointage ou scan (`EN-XXXXX`), unités pas prêtes, ajout d'unités imprévues (répartition du poids), contrôle d'emballage avec défaut par unité et photo, signature de l'expéditeur, bordereau numéroté (`BE-AAMMJJ-001`) et envoyé automatiquement par e-mail avec PDF joint.
- Échec d'enlèvement : motifs réglables (1 à 10, « Autre » toujours présent), sans mention de retour au camion.
- Déchargement au dépôt en fin de tournée : pointage de chaque unité enlevée (déchargée, remise à un tiers, introuvable) ; création automatique des écarts et notification unique au bureau si introuvable.
- Bureau : écran « Collectes » (Demandes, À reprogrammer, Écarts), détail et clôture d'écart, aperçu/PDF/renvoi de bordereau, alerte « Créneau en danger » sur En direct, paramètres de collecte et motifs d'échec.

## [1.7.0.4] — correctifs après relecture — 2026-12-24

Assets en `v278`. Aucune migration nouvelle. Non testée.

- Palettes du jour : le chiffre « Réserves », l'étiquette « Avec réserve » et le filtre portent sur toutes les réserves des tournées du jour, plus seulement la première page.
- Une tournée planifiée ne s'affiche plus « Tournée libre » (réserves, fiche de livraison, signalements, palettes, En direct, historique).
- Paramètres : un support en double ou en trop est refusé avec un message clair (« Perdues » compris).
- En direct : un seuil d'attente modifié arrive sur les écrans déjà ouverts ; un arrêt livré sans palette affiche « Livré ».
- À replanifier : accords des textes des palettes.
- Livraison : l'en-tête affiche « Sans quai » après « Pas de quai ici ».
- Scan SSCC : les caractères de contrôle placés par certains lecteurs sont ignorés.
- Téléphone : un changement de statut n'est plus perdu quand le serveur vient d'être relu (colis, bacs, palettes).
- Téléphone : scellés, motifs, ajouts et retours au dépôt ne sont plus perdus quand le serveur est relu.

## [1.7.0.4] — 2026-12-24

Assets en `v275`. **Migration `030_palettes` à appliquer.** Non testée.

### Nouveau : activité Messagerie palettes
- Unité : la palette (étiquette SSCC au scan, 8 derniers chiffres à l'écran), avec son poids. Import Excel avec la colonne « Code » au format Texte.
- Chargement : scan, poids chargé comparé à la charge utile, photo de l'arrimage.
- Livraison : mise à quai avec attente mesurée (ou sans quai : moyen de déchargement et photo), réserves par palette avec photo, supports consignés (bon d'échange), nom, fonction et signature.
- Bureau : écran « Palettes » (jour, réserves, supports), alerte d'attente à quai, clôture des réserves, export Excel, fiche, PDF, En direct, paramètres de livraison.
- Lettre de voiture : les réserves signées figurent en case 7.

## [1.7.0.3] — 2026-12-24

Assets en `v274`. **Migration `029_pharmacie` à appliquer.** Non testée.

### Nouveau : activité Pharmacie & santé
- Deux types de point : officine et établissement de soins. Unité : le bac, rangé par zone de température.
- Chargement : bacs scannés avec leur zone, scellés, températures du camion et photo du thermomètre.
- Livraison : températures par zone (plages réglables), scellés vérifiés, bacs surveillés (confirmation et signature séparée), bacs vides et retours repris, nom, qualité et signature du réceptionnaire.
- Signalements (température hors plage, scellé rompu ou absent) : envoyés même après une coupure réseau, notifiés au bureau, traités et clos avec une suite, export Excel.
- Échec : aucun dépôt sans réceptionnaire ; les bacs sont à rendre au dépôt.
- Bureau : écran « Bacs » avec l'onglet Signalements, zones et contrôles réglables, colonnes « Zone » et « Surveillé » à l'import, fiche, PDF et En direct.
- Conservation des fiches et des signalements : 5, 6, 8 ou 10 ans.

### Corrigé après relecture
- Un bac ajouté par le téléphone et déjà connu du serveur ne bloque plus une livraison signée : scellés et remises se retrouvent par identifiant, puis par code.
- Température à chaque arrêt facultative : la mesure peut rester vide, mais une valeur hors plage exige note, décision et photo, et le signalement part. Le bouton dit ce qui manque.
- Un bac surveillé refusé après sa signature perd sa remise et sa signature ; la fiche ne montre que les bacs remis.
- Un bac rechargé n'est plus noté « rendu au dépôt ».
- Un bac refusé à l'arrivée (température ou scellé) ne se remet plus : scan, feuille du bac, bac surveillé et bac inconnu ajouté dans une zone refusée. Corriger le contrôle le rend de nouveau remettable.
- Scellé au chargement : un double appui n'envoie qu'un signalement.
- Bacs rendus au dépôt : retrouvés aussi par leur code (bac d'une autre tournée ajouté hors ligne).
- Un bac laissé au dépôt pour son scellé ne se charge qu'après une nouvelle décision.
- Corriger un signalement ne rétablit plus un bac refusé à la main.
- Lettre de voiture : seule la signature du réceptionnaire y figure.
- Fin de tournée : « Retours » remplace « Retours des officines ».

## [1.7.0.2] — 2026-12-24

Assets en `v271`. **Migration `028_consignes` à appliquer.** Non testée.

### Corrigé
- Statistiques : « Écarts BL » (points et chauffeurs) compte les seules lignes dont la quantité livrée diffère du prévu, et non plus toutes les lignes du bon.
- PDF de la fiche : le chiffre « Écarts BL » ne compte plus les produits ajoutés sur place (sans quantité prévue) ; ils restent affichés avec la mention « Ajouté ».

### Nouveau : activité Restauration / CHR
- Chargement : cagettes par arrêt, températures du camion, photo du thermomètre.
- Livraison d'un établissement ouvert : contrôle des températures (seuils réglables, décision et note au-delà), dépose avec quantités modifiables et refus, consignes livrées et reprises, résumé, nom, fonction et signature.
- Dépose sans présence : décision du chauffeur et deux photos.
- Fin de tournée : écarts et « À décharger au dépôt ».
- Bureau : écran « Consignes » (soldes par client, mouvements, correction, export Excel), réglages (seuils, contenants, étapes obligatoires), fiche et PDF avec températures et consignes, « En direct » avec les alertes température.
- Forfait : les consignes demandent la fonction « preuves ».

## [1.7.0.1] — 2026-12-24

Assets en `v267`. **Migrations `026_activites_unites` puis `027_socle_activites` à appliquer.** Non testée.

### Architecture commune à tous les types de livraison
- Activité et forfait séparés : toute activité se choisit avec tout forfait ; un module non ouvert est cadenassé.
- « Dépose avec bon de livraison » devient une activité à part entière.
- Migration 027 : activité écrite sur chaque tournée, réglages et types de points gardés par activité,
  protocoles non modifiés mis à niveau automatiquement.
- Écran Points : « Changer le type » sur plusieurs points.
- Un fichier par bloc de livraison (téléphone et serveur) ; voir `docs/AJOUTER-UNE-ACTIVITE.md`.
- Libellés, unité, lettre de voiture et statistiques suivent l'activité (« Magasins » devient « Points » dans les statistiques).
- Corrigé : les motifs des paramètres Colis n'écrasent plus ceux de Produits frais.
- Corrigé : l'onglet Chauffeurs des statistiques s'ouvre de nouveau ; « Écarts BL » (écran et export) seulement avec le module produits.
- Corrigé : plus d'erreur 500 quand plusieurs téléphones chargent la configuration en même temps après un changement de modèle (verrou entreprise puis protocoles).
- Corrigé : le bouton « Changer le type » ouvre de nouveau le choix, et fonctionne au-delà de 1000 points (envoi par lots de 500).
- Corrigé : le choix de la durée de conservation des photos s'ouvre de nouveau.

### Colis

- Socle des activités : le type d'activité règle les libellés, les durées, les motifs, les modules affichés et les protocoles de livraison.
- Nouveau type « Colis · dernier kilomètre » (forfait Pro ou plus) : points « Professionnel » et « Particulier », modes de remise, photo ou signature selon le mode.
- Chauffeur : scan en continu (code-barres, QR Code, DataMatrix), colis pointés au chargement et à la livraison, colis à ramener en fin de tournée, tout hors ligne après la première lecture.
- Bureau : écran « Colis » (ajout, replanification, création des tournées), import d'un fichier avec colis, fiche et PDF, suivi en direct, lettre de voiture.
- Purge : les colis de plus de 12 mois sont supprimés.
- Design Colis : écrans du chauffeur (chargement, scan, remise, fin de tournée, fiche) et du bureau (Colis, ajout, import, fiche, En direct, type d'activité) alignés sur les maquettes.
- Correctifs : date du jour de l'écran Colis et date de livraison de l'import (« Invalid Date ») ; plus de coordonnées « 0,0000 » sous une photo sans position.
- « Produits frais en magasin » est inchangé ; les autres activités restent à venir.

Correctifs après relecture :

- Une livraison se termine de nouveau, le chargement des colis s'ouvre, et le chargement « Produits frais » affiche de nouveau les cagettes.
- Colis : un colis d'un autre point ne bloque plus la preuve ; l'échec d'une tournée ne touche plus les colis d'une autre ; son annulation rétablit exactement les colis concernés ; les colis d'un autre camion ne sont ni exigés ni comptés.
- Forfait Pro : retour possible à « Dépose avec bon de livraison ».
- Fiche hors ligne (mode de remise), lettre de voiture (colis manquants non comptés), scanner en cas d'erreur, préchargement, limite de 500 destinataires à l'import, limite de 99 points à la création des tournées, formulaire « Ajouter un point ».
- Colis : un colis ajouté à la main reste affiché à l'arrêt après la relecture du serveur.
- Échec annulé : les colis « à ramener » redeviennent « chargé » ou « attendu » sur le serveur, et la livraison repasse « en cours » même sans colis.
- Forfait Pro : l'écran « Type d'activité » ne coche que « Dépose avec bon de livraison » et affiche son contenu.
- Fin de tournée : les colis chargés et non remis passent « à ramener » (téléphone, clôture automatique, envoi reçu après la fin) ; la réouverture les repasse « chargé ».
- « À replanifier » : les colis jamais chargés des jours passés sont proposés (« Jamais chargé »).
- Un protocole avec un choix et sans colis ne plante plus.

## [1.7.0 · v259] — 2026-12-23

Assets en `v259`. Aucune migration.

- Nouvelle icône « F2 » : épingle et plaque traversée par une route, sur fond de carte (écran d'accueil, onglet, notifications, connexion).
- Nouveaux chargeurs. Non connecté : l'épingle parcourt la tournée, puis la carte se referme sur l'icône. Connecté : l'icône animée, en boucle.
- Lien partagé (WhatsApp, Messenger, SMS…) : image, titre et description.
- Nouveau logo : le symbole de l'icône F2 et le nom sur deux lignes. Il remplace l'ancien logo sur l'inscription, le nouveau mot de passe, la page hors ligne, le partage, l'accès en pause, la fiche de livraison, les factures et les e-mails.

À adapter pendant la phase de tests : `tests/PwaTest.php`, contrôle « nouveau rouge, arrêts rouges et chargeur clair » (ancien logo et 5 arrêts ronds du chargeur).

## [1.7.0] — 2026-12-23

Assets en `v256`. Migration à appliquer : `025_forfaits.sql`.

- Forfaits (Essentiel, Pro, Frais & Magasins), essai de 14 jours, limites et verrous appliqués par le serveur. Les entreprises existantes sont « internes » : jamais limitées.
- Inscription en ligne (fermée par défaut), e-mails, invitation des comptes, mot de passe oublié.
- Écrans « Mon forfait », « Bien démarrer », données de l'entreprise, pastille de forfait.
- Paiement Stripe en abonnement, factures et avoirs PDF, écran « Factures et paiement ».
- Administration Prime Logistics : entreprises, comptes, forfaits offerts, désactivation, changement d'entreprise.
- Tâche quotidienne (rappels, rapprochement Stripe, suppression des essais abandonnés).

Corrigé après vérification :

- Stripe : paiement reçu ou nouveau moyen de paiement rouvrent l'accès sans attendre ; événement `customer.updated` à cocher dans Stripe.
- Les comptes protégés ne sont plus modifiables par les actions d'une entreprise.
- Factures : statut lu chez Stripe (prélèvement en cours, échec), numérotation sans blocage quand deux factures arrivent ensemble.
- Téléphone partagé : données locales séparées par compte, une déconnexion n'efface que les siennes.
- Mot de passe oublié : même temps de réponse que le compte existe ou non.
- `check-server` : suit `PRIME_LOGISTICS_CONFIG`, réglages manquants en « À remplir » tant que rien n'est ouvert.
- Une erreur de base passagère n'est plus prise pour une migration absente.
- Sur téléphone, la pastille de forfait s’ouvre et l’administration tient dans l’écran ; plus de « null » affiché ; un seul « € » après le capital ; élision correcte dans l’objet de l’e-mail de désactivation.

Corrigé depuis la `v250` :

- E-mails : en-tête `Reply-To` (`legal.contact`), protégé contre l’injection d’en-têtes.
- Accords en nombre (chauffeurs, comptes, points, tournées…).
- Service worker : `VERSION` calculée depuis `ASSET_VERSION`.
- Chauffeur en lecture seule : « Compte en pause. Contactez votre responsable. », sans erreur ni « Réessayer » ; « Préparer » et « Planifier ma tournée » désactivés, y compris quand le refus arrive du serveur avec un statut ancien ; message visible aussi sur une tournée déjà calculée. Une tournée commencée se termine normalement.
- « Factures et paiement » sur téléphone : cartes en pleine largeur.
- Équipe : « jamais connecté » seul, « vu … » pour tous les rôles ; la ligne passe à la ligne au lieu d’être coupée.
- « Bien démarrer » : « Encore possible : … ».
- PDF de l’avoir : sans escompte, pénalités ni indemnité ; la facture ne change pas.
- Service d’itinéraires en panne : le calcul n’est relancé qu’une fois, en arrière-plan ; la tournée approximative reste affichée (auparavant, boucle jusqu’à « Trop de requêtes » et tournée perdue).

Voir `docs/FORFAITS.md`, `docs/ADMINISTRATION.md` et `docs/RGPD.md`.

## [1.6.1] — 2026-12-22

Assets en `v238`. Aucune migration.

- Import : chaque adresse du fichier est recherchée (IGN, puis Photon), et classée « Trouvée » sur un numéro, une rue et un code postal exacts. Le carnet ne sert plus que pour une adresse complète identique. Une panne s'affiche « Non vérifiée » et se relance.
- Fenêtre « Vérifier l'adresse » : nouvelle recherche obligatoire, carte, « Ajouter quand même » seulement avec une épingle visible.
- Enregistrement en une transaction (`places.import`) : nom, type, enseigne, créneau, contact et numéro conservés, sans doublon.
- Export et modèle : numéro, contact, latitude et longitude ; points archivés exclus. Les entiers lus d'un XLSX ne perdent plus leurs zéros (1040 restait 104).

## [1.6.0] — 2026-12-22

Assets en `v236`. Migrations à appliquer dans l'ordre : `023_deplacement_points.sql`, puis `024_lettre_de_voiture.sql`.

- Lot 1 : fenêtres bornées au-dessus du Dock (`zone-bureau.js`, observation du Dock) ; dans « Ajouter des points », seule la liste défile et la pastille rouge est alignée à 16 px du bord droit.
- Lot 2 : déplacement de points entre tournées (portée « ce jour » ou « toujours », replanification depuis l'Historique y compris tournées terminées/non faites, sélection de date, glisser-déposer en Répartition), sans jamais toucher un point livré ou en cours ; « le terrain gagne » à la synchronisation (sans annulation au rejeu) ; relecture des points et préparations sur le téléphone avec retraits explicites et recalcul du tracé.
- Lot 3 : lettre de voiture (arrêté du 9 novembre 1999 modifié) pour une tournée ou un seul point : profils de transport chauffeur (Réglages, Équipe) et valeurs communes bureau, numérotation `LV-AAAA-000001`, PDF serveur en liasse bleue à cases numérotées (FPDF 1.86 dans `src/Vendor/fpdf`), produits du point, poids optionnel, heure/responsable/signature dans l'aperçu, empreinte serveur, copie hors ligne 7 jours avec purge automatique.

## [Audit v1.5] — 2026-12-18

Corrections de l'audit. Assets en `v225`. Aucun changement visuel hors le message de suppression multiple.

- Preuves protégées : une tournée avec livraison signée ou chargement validé n'est plus supprimable (409 `PREUVES_PRESENTES` ; en suppression multiple, `protegees: N` et île « X supprimée(s), N conservée(s) : livraisons signées »). La suppression d'une tournée efface aussi ses lignes `medias` et leurs fichiers (miniature comprise) après le commit.
- Verrouillage atomique : `AND statut <> 'verrouillee'` / `'valide'` dans les UPDATE (409 `LIVRAISON_VERROUILLEE` / `CHARGEMENT_VALIDE`).
- Dates locales : `dateLocaleIso()` (format.js) remplace les `toISOString().slice(0, 10)` (jour décalé entre minuit et 1 h/2 h).
- Listes d'écriture : `stats.reco.ignorer` (CSRF), `historique.supprimer`, `planning.exclure`, `planning.retablir` (api.js).
- Erreurs JS : île générique limitée à 1 fois / 30 s ; nouvelle action `client.erreur` (10/min) journalisée dans `storage/logs` (niveau `client`).
- Exports CSV navigateur : virgule décimale pour les nombres seulement ; neutralisation des formules dans les textes.
- MySQL : `SET time_zone` aligné sur PHP à chaque connexion.
- Recommandations IA : limite 10/min, cache d'échec de 10 min, empreinte calculée avant le filtre des recommandations ignorées ; 8 constats envoyés à l'IA (un seul appel) pour que les 6 affichées gardent leur texte.
- Service worker : `VERSION` alignée sur `ASSET_VERSION` (`prime-v225` / `v225`) ; les deux changent toujours ensemble. Suppression de tournée : lecture `FOR UPDATE` des preuves, qui sérialise avec une validation concurrente.

## [1.4.1] — 2026-12-18

Performance et fluidité : aucun changement visible pour l'utilisateur. Assets en `v222`.

- Démarrage : écrans chargés à la demande et préchargés au repos selon le rôle ; feuilles CSS bureau et chauffeur chargées selon le rôle ; environ 116 règles CSS inutilisées retirées (JS chauffeur au démarrage −46 %).
- Fluidité mobile : flous de verre plafonnés à 20 px sur mobile, verre imbriqué remplacé par un fond équivalent, will-change seulement pendant les animations.
- Photos : miniatures 360 px avec cache navigateur d'une semaine ; fiche de livraison 4 663 → 79 Ko.
- Réseau et serveur : ZXing et QR hors précache (ZXing préchargé au repos pour chauffeur et préparateur) ; live.today en ETag/304 ; statistiques avec jointure réécrite, cache de 5 min et index (migration 022) ; journal des lenteurs storage/logs/lent.log.
- Robustesse : import de state-demo.js sans promesse rejetée non gérée.

## [1.4.0] — 2026-12-13

Livraison & preuves : protocole de livraison configurable par type d'activité, chargement au dépôt, périmés, bon de livraison modifiable, signature électronique, rôle Préparateur et catalogue produits. Cache `prime-v134` / `v134`.
Migration à appliquer : `database/migrations/020_livraison_preuves.sql` (idempotente).

- **Base et droits (`020_livraison_preuves.sql`, `Roles.php`, `Comptes.php`, `equipe.js`)** : tables `protocoles`, `produits`, `produits_imports`, `preparations`, `chargements`, `chargements_cagettes`, `livraisons`, `livraisons_lignes`, `livraisons_reponses`, `medias` + colonnes sur `entreprises` et `lieux` ; nouveau rôle `preparateur` et permissions `PREPARATION` / `CATALOGUE`.
- **Services et API (`Protocoles.php`, `MoteurProtocole.php`, `Livraison.php`, `Medias.php`, `api.js`)** : moteur de validation des protocoles (Magasin, Boutique, Chargement), sauvegarde instantanée et verrouillage, téléversement multipart des photos et signatures (`OriginGuard`, `X-CSRF-Token`).
- **Composants et lecteur de codes-barres (`livraison.css`, `moteur.js`, `ui.js`, `scan.js`, `zxing-wasm@2`)** : système de feuilles et tuiles Liquid Glass, scanner caméra hors ligne avec `zxing-wasm` (`'wasm-unsafe-eval'` CSP) et saisie manuelle de repli.
- **Configuration admin (`activite.js`, `parametres-livraison.js`, `settings.js`, `auth.js`)** : choix d'activité « Produits frais en magasin », paramétrage des obligations par étape, motifs d'écart du BL et durée de conservation des photos.
- **Catalogue et numéro de magasin (`Produits.php`, `produits.js`, `LieuxRepository.php`, `ScheduleFileService.php`)** : colonne `lieux.numero`, import Excel/CSV catalogue, recherche hors ligne, création sur place au scan et icône Dock « Produits ».
- **Rôle Préparateur (`Preparation.php`, `preparation.js`, `chauffeur-lg.js`, `planning.js`)** : application dédiée à 3 icônes (Préparation, Produits, Réglages), préparation semaine par point et pastille d'avancement sur le Planning.
- **Chargement et feuilles terrain (`chargement.js`, `feuille-livraison.js`, `signature.js`, `live-actions.js`, `prediction.js`)** : chargement obligatoire au dépôt (30 min incluses dans la prévision), étapes Magasin (A–D) et Boutique (A–C), pré-remplissage BL, motifs d'écart, résumé et signature sur toile HiDPI.
- **Hors ligne et fiches (`stockage.js`, `photo.js`, `envoi.js`, `fiche.js`, `purge-medias.php`)** : base IndexedDB `prime-livraison`, redimensionnement photo (1600 px), file FIFO avec backoff et compteur en attente, fiches mobile et bureau 720 px avec export PDF, purge automatique via `scripts/purge-medias.php`.
- **Retours terrain n°2** : BL toujours rempli par la préparation, totaux corrigés, icône de scan visible, photos en plus et commentaire facultatifs, textes d'aide par étape, espace Envois chauffeur, fiche dispatcher en fenêtre libre, état d'envoi des photos dans le suivi en direct. Cache `prime-v146` / `v146`.
- **Correctifs file d'envoi livraisons (`envoi.js`, `feuille-livraison.js`, `stockage.js`, `photo.js`, `auth.js`)** : conservation de la file sur `401`/`403` (et arrêt sur `FORBIDDEN`/CSRF), archivage limité aux erreurs définitives (`400 INVALID_*`, `409`), ré-enfilage et poursuite sur `MEDIA_NOT_FOUND`, envoi immédiat sur `visibilitychange`/`pagehide`, réconciliation des photos en attente au démarrage, cloisonnement par `utilisateur_id`, exclusion des photos rejetées dans `compterPhotosEnAttente`, et propagation de l'`id` serveur. Cache `prime-v150` / `v150`.
- **Envois dans le Dock chauffeur (`chauffeur-lg.js`, `envois.js`, `envoi.js`, `live.js`)** : nouvelle icône sarcelle « Envois » avec pastille (rouge `!` / bleue compteur / flèche animée) dans le Dock à 6 icônes (`ch-dock--6`), écran dédié indépendant de `liveTour` (progression 24 h, problèmes en français avec actions, file d'attente avec miniatures, envoyés aujourd'hui, journal technique 100 lignes et compteur journalier).
- **Correctifs envois et fiche (`stockage.js`, `photo.js`, `feuille-livraison.js`, `envoi.js`, `envois.js`, `fiche.js`, `ui.js`, `auth.js`, `app.js`)** : stockage des photos/signatures en `ArrayBuffer` (compatibilité navigation privée iOS) avec détection visible d'échec et fusion IndexedDB + mémoire, test de stockage au démarrage et alerte « Photos non protégées » sur Envois, demande `navigator.storage.persist()` après connexion chauffeur, bornes `début`/`fin` dans le journal, prise en charge des refus anciens sans `status`, boutons « Renvoyer » / « Retirer » et détail des `OBLIGATIONS_MANQUANTES`, correction de la course sur opérations en vol, attente réelle des médias et numéros d'arrêt `position + 1` dans la fiche. Cache `prime-v151` / `v151`.
- **Retouches feuille de livraison (`ui.js`, `feuille-livraison.js`, `livraison.css`)** : noms d'étapes sur une seule ligne avec ajustement automatique (11 → 9 px) et hauteur uniforme 50 px, grande tuile photo 4:3 aux étapes A, C (« PHOTO APRÈS MISE EN RAYON ») et Boutique (« PHOTO DES CARTONS »), miniatures 64 × 64 px pour les photos en plus facultatives, et masquage des boutons de carte (`Actualiser`, `Ma position`) lorsqu'une feuille est ouverte. Cache `prime-v152` / `v152`.
- **Suivi en direct, PDF fiche et menu Produits (`liquid-glass.js`, `live-direct.js`, `bureau.js`, `app.js`, `menubar-donnees.js`, `fiche.js`, `livraison.css`, `menubar.js`, `produits.js`, `menubar.css`)** :
  - Correction du suivi en direct ouvert depuis la barre de menus ou une notification (`data-ecran` géré par `bureau.js`, attente du premier chargement `pl-endirect-charge`, tournées terminées cliquables dans le panneau Direct).
  - Refonte complète du PDF de la fiche de livraison (A4 portrait, en-tête avec logo et statut, cartes Point/Tournée, bandeau chiffres, tableaux BL/périmés avec code-barres et écarts, chargement, grille photos 3 colonnes, commentaire/signature, pied de page fixe et nom de fichier `Fiche-livraison_...`).
  - Ajout du menu « Produits » dans la barre de menus (⌘5, ajout, import/modèle grisés sans droit `PREPARATION`, recherche, raccourcis clavier et nouveautés). Cache `prime-v153` / `v153`.
- **Barre de menus — retards toujours visibles (`menubar.js`, `menubar.css`)** : masquage du mot « en cours » (`.pl-mb-encours-lbl`) sous `1180 px` tout en conservant `N · M retards`, déplacement du seuil météo et « livrés » à `1365 px`, et compactage sous `1100 px` (zéro chevauchement de 1024 à 1440 px avec données longues). Cache `prime-v154` / `v154`.

## [1.3.3] — 2026-12-12

Barre de menus macOS du bureau (admin / dispatcher, ordinateur). Cache `prime-v133` / `v133`.
Aucune migration.

- **Structure, style et comportement macOS (`menubar.css`, `menubar.js`, `liquid-glass.js`, `index.php`, `sw.js`, `version.js`)** : barre fixe 32 px en verre dépoli en haut du bureau ordinateur (`>= 1024 × 600`), un seul panneau ouvert à la fois, lentille au clic, survol continu des titres de menus, navigation clavier complète et masquage en mode mobile, chauffeur, connexion et « Voir en tant que ».
- **8 menus, raccourcis clavier et fenêtres d'aide (`menubar.js`, `lg-windows.js`, `planning.js`, `settings.js`, `importreview.js`)** : menus Prime Logistics, Fichier, Planning, Tournées, Points, Affichage, Fenêtre et Aide reliés aux actions existantes (entrées absentes grisées), raccourcis Mac/Windows (`⌘K`, `⌘2`, `⇧⌘R`, etc.) et dialogues « À propos », « Raccourcis clavier » et « Nouveautés de la version 1.3.3 ».
- **Suivi en direct, livraisons, échecs et trafic (`menubar-donnees.js`, `live-direct.js`)** : réutilisation unique de `live.today` sans interrogation en double, pastille animée et panneau Suivi en direct (4 chiffres, progression, actions et coupure des alertes 1 h), compteur Livrés du jour, Échecs et retard trafic moyen issu du plan.
- **Météo du dépôt (`src/Services/MeteoService.php`, `src/Api/Metier/Meteo.php`, `Roles.php`, `config.example.php`)** : action `meteo.depot` via OpenWeatherMap (offre gratuite) avec cache fichier serveur 30 min (`FileCache`) et repli silencieux sans clé ou en cas d'erreur.
- **Synchro, centre de notifications, recherche, utilisateur et date (`connectivite.js`, `menubar-notifs.js`)** : état en ligne / hors ligne avec file d'attente et reconnexion manuelle, cloche et panneau de notifications dédoublonnées depuis `live.today` (plafond 50, purge 48 h), recherche rapide `⌘K`, menu utilisateur avec initiales et horloge 24 h calée sur la minute.
- **Décalages, largeurs et tests (`lg-windows.js`, `liquid-glass.css`, `tests/menubar.test.mjs`, `tests/MeteoTest.php`)** : `HAUT_MIN = 40`, notifications sous la barre, masquage progressif à 1279 / 1179 / 1099 px, tests unitaires JS (27) et PHP (13) et vérification Playwright multi-largeurs.
- **Correctifs** : flou des panneaux, barres de progression, heure de départ, retard trafic transmis au départ, calque Plan / Trafic, affichage des points et des tracés, diagnostic de la météo.

## [1.3.2-8] — 2026-12-06

Tournée terminée verrouillée, page Historique de l'encadrement et écart « En direct » corrigé. Cache `prime-v112` / `v112`.
Migration à appliquer : `database/migrations/011_tournees_reouverture_historique.sql` (idempotente).

- **Écart En direct faux (« En retard +285 min » pour une tournée en avance)** : le serveur comparait la référence figée au départ (`fin_prevue`) à `depart_reel + duree_prevue_s`, où `duree_prevue_s` ne contenait que la conduite (sans les ~20 min par arrêt ni le chargement) ; l'écart valait donc toujours « temps d'arrêt total », quelle que soit l'avance réelle. Désormais le téléphone envoie au départ la durée TOTALE prévue (`live-actions.js`, `dureePrevueFigeeS`) et, avec chaque position, la fin projetée actuelle (`live-position.js`, `recalculateLive`). Règle commune `src/Services/EcartTournee.php` (projection − prévision figée, pauses neutralisées, fin réelle pour une tournée terminée), utilisée par `live.today` et l'Historique.
- **Format et couleurs de l'écart (`ui/ecart.js`)** : `formaterDuree` (45 → « 45 min », 130 → « 2 h 10 min »), texte « À l'heure / En avance de … / En retard de … » sans signe, couleurs Apple : gris (±5 min), vert (avance), jaune (< 1 h), orange (1 h – 2 h), rouge (> 2 h) ; halo du camion orange / rouge seulement au-delà d'1 h ; compteur « Retards » limité aux vrais retards. Appliqué à En direct, au détail de suivi et à l'appli chauffeur ; `formatDuration` affiche aussi « 2 h 10 min ».
- **Tournée terminée verrouillée (`SyncService.php`, `affectations.js`, `live-actions.js`, `home.js`)** : tout événement daté d'après la fin est refusé (`motif: TOUR_TERMINEE`), une 2e fin ne déplace pas l'heure, aucune nouvelle tournée le même jour sur une affectation terminée ; côté téléphone, la liste et la tournée planifiée sont vidées à la fin, « Préparer » / « Démarrer » refusés, carte « Terminée à HH:MM », mémoire locale persistante, statut réel dans le Calendrier chauffeur.
- **Réouverture (`tours.reopen`, admin / dispatcher)** : efface la fin, trace `rouverte_le` / `rouverte_par`, repasse l'affectation « en cours » et notifie le chauffeur ; le chauffeur voit « Reprendre » et retrouve sa tournée archivée là où il s'était arrêté.
- **Page Historique (`screens/historique.js`, `historique.tournees`, `historique.detail`)** : icône Dock après « En direct » ; filtres période / chauffeur / tournée (dont ponctuelles) / statut / point ; totaux ; liste en cartes ou tableau triable selon la largeur de la fenêtre (container query) ; regroupement par chauffeur ou par tournée ; pagination par 50 ; détail avec carte (tracé et arrêts numérotés), chronologie, pauses, prévu / réel et « Rouvrir la tournée » ; export CSV (UTF-8 avec BOM, « ; ») par tournée ou avec le détail des arrêts.
- **Tests** : `tests/HistoriqueEncadrementTest.php` (37), `tests/EcartTest.php` (11), `tests/ecart.test.mjs` (16).

## [1.3.2-7] — 2026-12-06

Correctifs interface chauffeur : pastilles des écrans pleine hauteur et domicile visible sur la carte. Cache `prime-v111` / `v111`.

- **Pastilles réduire / agrandir (`chauffeur-lg.js`, `chauffeur-lg.css`, `map.js`)** : suppression du `--ch-top` forcé en dur pour les 6 écrans pleine hauteur (`history`, `settings`, `rgpd`, `share`, `tourtypes`, `importreview`) au profit d'un état par défaut `agrandie` ; bascule vert `agrandie` ↔ `normale` (`aria-label` « Taille normale » / « Agrandir ») et jaune vers `reduite` (réouverture au toucher de la barre de titre dans l'état précédent, persistance `pl.chauffeur.fenetres.v1`, recadrage carte avec tracé et points numérotés sur la tournée planifiée du Calendrier).
- **Domicile sur la carte (`map.js`, `chauffeur-lg.css`)** : marqueur `.marker-home` rond 28 px (`#1C1C1E`, contour blanc 2 px, maison blanche 14 px, `zIndexOffset: -50` sous les arrêts) affiché sur tous les écrans chauffeur dont la carte est visible, bulle « Domicile » avec l'adresse au toucher, cadrage accueil incluant domicile + dépôt sans élargir les tournées (hors fin de tournée), recadrage immédiat sans animation cassée lors d'un saut de plus de 20 km.

## [1.3.2-6] — 2026-12-06

Correctifs archivage réversible, file hors ligne et migration 010. Cache `prime-v110` / `v110`.

- **Archivage réversible (`places.usage`, `places.archive`)** : l'archivage d'un point conserve les lignes `tournees_types_lieux` avec `ttl.archive = 1` (et sa `position`) au lieu de les supprimer ; `replaceLieux` préserve les points archivés ; nouvelle lecture `places.usage` pour afficher la liste réelle des tournées types non ponctuelles avant archivage et proposer à la réactivation « Seulement réactiver » ou « Remettre dans les tournées » (position d'origine ou fin de tournée si occupée ; tournées ponctuelles jamais proposées).
- **File d'envoi hors ligne (`api.js`)** : remplacement de `promesse.finally(...)` par `promesse.then(nettoyer, nettoyer)` sur le dédoublonnage `inFlight` afin d'éviter toute promesse rejetée non interceptée lorsque le réseau est coupé.
- **Migration 010 idempotente (`010_lieux_archive_et_suppression.sql` & `scripts/migrate.php`)** : garde conditionnelle sur `information_schema` pour chaque étape de la migration 010, et découpage SQL instruction par instruction dans `scripts/migrate.php` pour ne jamais marquer une migration partiellement appliquée après une erreur `1050/1060/1061/1826`.

## [1.3.2-5] — 2026-12-06

Loader d'optimisation (style Apple) et gestion complète des points archivés et suppression définitive. Cache `prime-v109` / `v109`.
Migration à appliquer : `database/migrations/010_lieux_archive_et_suppression.sql`.

- **Lot 1 — Loader d'optimisation (`ui/lg-activity.js`)** : indicateur d'activité iOS à 12 traits (`steps(12)`, 1 s) et capsule de verre centrée (`rgba(255,255,255,.72)`, `backdrop-filter: blur(24px) saturate(180%)`, apparition après 150 ms, durée minimale 400 ms, coche verte ✓ en succès, `AbortController` à 20 s, `prefers-reduced-motion`, `role="status"` + `aria-live="polite"`). Intégré sur « Optimiser l’ordre », « Recalculer avec le trafic », calcul de tournée chauffeur au départ et enregistrement d'ordre réorganisé.
- **Lot 2 — Points archivés & suppression définitive** : archivage réel (`lieux.archive`), section repliable « ARCHIVÉS (n) » (Points, Tournée type, Répartition), marqueurs carte gris creux avec filtre « Afficher les archivés » désactivé par défaut, blocage client + serveur (409) de toute modification/ajout/répartition/optimisation/autocomplétion sur un point archivé, actions limitées à « Réactiver » et « Supprimer définitivement » (alerte Apple `lg-alert.js`, spinner, repli 220 ms, endpoint `places.delete` avec conservation des noms/adresses dans `arrets` pour l'historique), et synchronisation du carnet local (`storage.js`, `v11.js`).

## [1.3.2-4] — 2026-12-06

Correctif « Optimiser l'ordre » (`tourtype-actions.js`) : ajout de l'action serveur `tourtypes.get` (lecture directe par identifiant incluant les tournées ponctuelles et récemment créées, 404 `TOURTYPE_NOT_FOUND` sinon) ; `getTourTypeDetailServeur()` lit désormais `tourtypes.get` sans dépendre du cache de `tourtypes.list` ; messages d'erreur distincts (tournée introuvable, moins de 2 points, points sans coordonnées) et invalidation des caches (`tourtypes`, `tourtypes.stats`, `planning`, `repartition`) après enregistrement. Cache `prime-v108` / `v108`.

## [1.3.2-3] — 2026-12-06

Correctif sécurité sur `Request::ip()` : derrière un reverse proxy (`app.trust_proxy_headers = true`), lecture de la **dernière** IP valide de `X-Forwarded-For` (ajoutée par le proxy de confiance) au lieu de la première (falsifiable), avec repli sur `REMOTE_ADDR` si invalide. Cache `prime-v107` / `v107`.

## [1.3.2-2] — 2026-12-06

Limiteur par utilisateur, erreurs claires et performances (Lots A, B, C). Cache `prime-v106` / `v106`.
Migration à appliquer : `database/migrations/009_index_performance_v13.sql`.

- **Lot A — Limiteur & proxy** : clé `user:<id>` pour toute requête authentifiée (`ip:<ip>` en public), défauts à `240/min` (lectures internes) et `60/min` (écritures internes), limites strictes conservées + en-tête `Retry-After` ; `Request::ip()` lit la première IP de `X-Forwarded-For` quand `app.trust_proxy_headers = true` ; `config.example.php` mis à jour.
- **Lot B — Erreurs claires sans écran bloquant** : nouvel essai automatique unique sur les lectures (`429` avec `Retry-After` ou 2 s, réseau/5xx après 800 ms), dédoublonnage des appels identiques en cours, conservation des données déjà affichées avec notification Liquid Glass (`Trop de requêtes, nouvel essai…`, `Hors ligne`, `Session expirée`, `Erreur serveur, réessayez`) sur Planning, Tournées types, Équipe, Points, En direct et Calendrier chauffeur.
- **Lot C — Performances** : en-tête `Server-Timing` (`total`, `db`, `auth`) et journalisation > 300 ms dans `storage/logs/` ; une seule résolution de session et une seule requête `findValide` jointe + mise à jour `derniere_activite` bornée à 1 fois / 5 min ; `$marquerNonFaites` sur le PDO de session avec marqueur journalier ; suppression des N+1 (`TourTypeStatsService::dureesHistoriquesParType`, `AffectationsRepository::copySemaineInterne`, `notifications.unread`) ; migration `009_index_performance_v13.sql` ; cache client par semaine avec préchargement ±1 semaine, mise à jour optimiste sur assign/unassign, cache 5 min `tourtypes.stats` / `users.list`, pollings uniquement écran visible et onglet au premier plan ; `.htaccess` avec compression Brotli/Deflate et `Cache-Control` `immutable` sur `?v=` / `no-cache` sur `index.php` et `sw.js`.

## [1.3.2-1] — 2026-12-06

Correctifs sur `1.3.2` : vérification réseau (délai max 4 s) avant vidage du cache `-shell` seul dans `refresh.js` (préservation du cache `-tiles` et notification hors ligne), mémorisation locale des 200 dernières notifications affichées (`pl_notif_vues`) et acquittement automatique (`notifications.read` `{ all: true }`) à l'ouverture du Calendrier chauffeur. Cache `prime-v105` / `v105`.

## [1.3.2] — 2026-12-06

Lots 1 à 11 : correctif iPhone PWA (`inset: 0`, `100lvh`, zone sûre, texte d'aide tournée), bouton Actualiser chauffeur toujours visible, consultation et réorganisation des tournées à venir par le chauffeur (`007_affectations_ordre_chauffeur.sql`), notifications chauffeur (`008_notifications.sql`), réorganisation des points en création/édition de tournée côté dispatcher, robustesse « Optimiser l'ordre » en production (timeout/connect cURL, repli matrice locale + journalisation), épingle provisoire à la frappe (`350 ms`, 4 car.), semaine de 7 jours avec dimanche et barre centrée sur mobile, capsule Apple de notification, tuiles CARTO Voyager identiques entre chauffeur et bureau, et design Liquid Glass sur l'écran mot de passe. Cache `prime-v104` / `v104`.

## [1.3.1-audit] — 2026-12-06

Corrections du rapport `docs/audit/AUDIT-V1.3.1-2026-12-06.md` (vagues 1 à 3). Cache `prime-v103` / `v103`.
Migration à appliquer : `006_index_performance.sql`.

### Sécurité
- SEC-01 : MySQL injoignable → `503` (fin du mode sans compte de secours). SEC-04 : `Roles::permis()` fail-closed, toutes les routes déclarées.
- SEC-02 : bombe zip `.xlsx` bornée (10 Mo décompressés, arrêt à 500 lignes) ; SEC-15 : flags `LIBXML_NONET|NOERROR|NOWARNING`, `export` validé.
- SEC-03/14 : HTTPS détecté derrière proxy/tunnel (cookie `Secure`, retrait du cookie identique, HSTS), `OriginGuard` vérifie le schéma.
- SEC-05 : formules CSV neutralisées (préfixe `'`, retiré à l'import). SEC-06 : purge `localStorage`/IndexedDB et aperçu à la déconnexion.
- SEC-07 : `Permissions-Policy camera=(self)`, `Referrer-Policy same-origin`, blocages `.htaccess` complétés.
- SEC-08 : méthode POST imposée (405). SEC-09 : CSRF sur `auth.logout`, plus d'écriture en mode aperçu.
- SEC-10 : `CF-Connecting-IP` seulement derrière proxy de confiance ; limitation par couple (IP, e-mail).
- SEC-11 : durée absolue 90 jours, rotation du jeton après changement de mot de passe, ancienne session révoquée au login.
- SEC-12 : purge des dernières positions et tracés anciens. SEC-13 : jointures et identifiants scopés par entreprise.
- SEC-15 : mots de passe ≤ 72 octets, `password_verify` factice sur e-mail inconnu, `business.php` déplacé sous `src/Api/`.

### Architecture, qualité, performance
- ARC-01 : transactions sur les écritures multi-tables. ARC-02 : API découpée par domaine (`src/Api/`). ARC-04 : 2 cycles de modules cassés.
- ARC-03 / PERF-07 : classes mortes de `phase7bis.css` retirées ; `debug.css`/`ui/debug.js` hors précache.
- QUA-02 : traversée de minuit et calculs de dates insensibles au changement d'heure. QUA-03 : refus signalés, erreurs passagères rejouées, backoff.
- QUA-04 : bug TDZ de l'import JSON corrigé (+ borne 5 Mo). QUA-07 : `:focus-visible`, contraste du vert, piège de focus du guide d'installation.
- PERF-01 : notifications et état hors ligne visibles sur le bureau. PERF-02 : loader écourté après le premier lancement, compression Apache.
- PERF-03 : N+1 supprimés (`tourtypes.list`, `tours.today`) + index (`006`). PERF-04 : purge des caches et journaux.
- PERF-05 : mise à jour PWA fiable sur iOS, IndexedDB effacée à la réinitialisation. PERF-06 : `scripts/backup-db.php` / `restore-db.php`.
- QUA-01 : nouvelles suites `AuditSecuriteTest.php`, `RepartitionTest.php`, `sync-queue.test.mjs`, scénarios « Voir en tant que » dans `PermissionsTest.php`.

## [1.2.0] — 2026-12-03

V1.2 : base MySQL, comptes et sessions, synchronisation hors ligne, reprise des données du téléphone, sur la branche `v1.2`. Aucun push, aucun tag. Version 1.2.0, cache `prime-v39` / `v39`. Le mode sans compte (V1.1) reste intact sans bloc `db`.

### M1 — Base MySQL et accès aux données
- Migrations versionnées (`database/migrations/`, table `schema_migrations`, `php scripts/migrate.php`) ; tables InnoDB `utf8mb4` (entreprises, utilisateurs, sessions, lieux, tournées types, affectations, tournées, arrêts, pauses, événements).
- PDO en requêtes préparées (`EMULATE_PREPARES` false) ; un dépôt par agrégat dans `src/Repositories/`, chacun impose `entreprise_id`. `php scripts/create-admin.php` (CLI seulement).

### M2 — Connexion, sessions, sécurité
- Cookie de session `pl_session` (jeton 32 octets, seul son hash en base, 30 jours glissants), CSRF par session exigé en en-tête sur toute écriture, limitation 5 échecs / 15 min, contrôle des droits côté serveur sur chaque action.
- Actions `auth.login|logout|me|password` ; en-têtes de sécurité et `.htaccess` refusant le web hors `public/`.

### M3 — API métier
- `places.*`, `tourtypes.*`, `planning.*`, `tours.today`, `tours.sync`, `history.list`, `users.*`, `settings.company.save` ; les actions V1.0/V1.1 restent et exigent la session quand elle existe.

### M4 — Écrans
- Connexion et changement de mot de passe, accueil chauffeur (« AUJOURD'HUI »), tournée prête, planning 7 jours avec feuille d'affectation, équipe (comptes et mot de passe temporaire), réglages selon le rôle, écran « Données et géolocalisation ».

### M5 — Hors ligne et synchronisation
- File d'envoi IndexedDB : chaque action terrain crée un événement (UUID) enregistré avant l'écran, envoyé par `tours.sync` (lots de 50, ordre conservé, serveur idempotent) qui reconstruit tournées, arrêts, pauses, statut d'affectation et durées apprises.
- Cache de `tours.today` (aujourd'hui et demain), préparation hors ligne avec repli sur l'ordre de la tournée type, capsules « Hors ligne · N actions en attente » et « Synchronisé ».

### M6 — Reprise des données du téléphone
- « Importer les données de ce téléphone » (admin, dispatcher) : `migration.import_device` reprend lieux, tournées types et historique (jamais le domicile), rapproche les lieux à 50 m, garde les UUID, rattache les tournées à l'utilisateur connecté ; rejeu sans doublon. Feuille « Données importées » (Lieux · Tournées types · Tournées + rapprochés).

### M7 — Import / export côté serveur
- L'import Excel/CSV écrit en base (tournées types et lieux de l'entreprise), écran « Vérifier l'import » inchangé, réservé à admin et dispatcher.
- Export de l'historique filtré : puces « Chauffeur » (« Tous » par défaut) et « Période » (« Cette semaine », « Ce mois », « Mois dernier »), colonnes V1.1.2 plus « Chauffeur » ; CSV et Excel. Sans compte, export V1.1.2 inchangé.

### M8 — Préparation de l'hébergement IONOS
- `php scripts/check-server.php` (contrôles ligne par ligne), `php scripts/purge.php` (positions > 12 mois, sessions expirées, tentatives > 30 jours), guide `docs/DEPLOIEMENT-IONOS.md`. Aucun déploiement fait.

### M9 — Finition
- Version 1.2.0 (Réglages › À propos), cache `prime-v39` / `v39` avec tous les nouveaux fichiers, documentation (CHANGELOG, `docs/ETAT_PROJET.md`, `docs/ARCHITECTURE.md`, `docs/SPEC-V1.2.md`).

### R — Contact des lieux en base
- Migration `002_lieux_contact.sql` : téléphone, e-mail et informations sur les lieux, repris partout (import, export, fiche du point).

## [1.1.2] — 2026-12-03

Lot D : route réelle, position en direct, nom et fiche du point, sur la branche `v1.1`. Aucun push, aucune fusion, aucun tag. Version 1.1.2, cache `prime-v38` / `v38`. Design « Clarté iOS » inchangé.

### Tracé routier réel partout (D1)
- `optimize` renvoie pour **chaque tronçon** son tracé réel : OSRM `steps=true` (tracé du tronçon = concaténation de ses étapes), sinon les `legs[].points` de TomTom remontés par la prévision ; ordre et sens identiques au plan.
- Le tracé de chaque tronçon reste dans le plan enregistré : historique, récapitulatif et tournée en cours rechargée réaffichent la vraie route sans nouvel appel. Après Réorganiser ou un point ajouté en tournée, un seul appel recalcule les tronçons restants ; pendant l'édition de Réorganiser, les pointillés droits restent (maquette validée).
- Dernier recours (OSRM et TomTom injoignables) : tronçons marqués `approximate`, dessinés en **pointillés gris** (jamais de trait droit plein), capsule « Tracé approximatif, réseau indisponible » une fois par plan. Même règle pour le trajet domicile (`route` : OSRM, puis TomTom, puis droite signalée).

### Ma position en temps réel (D2)
- `watchPosition` (haute précision, `maximumAge` 5 s, délai 20 s) démarré à « Démarrer la tournée » et à la réouverture d'une tournée en cours, arrêté à « Terminer la tournée », suspendu en arrière-plan et repris au retour. Ailleurs (Accueil, Tournée prête) : une seule position au toucher du bouton localisation, plus aucune demande au lancement.
- Bouton localisation : en tournée, le premier toucher recentre et passe en mode « Suivi » (flèche pleine bleue, la carte suit le point bleu) ; déplacer ou zoomer la carte à la main quitte le suivi (flèche vide noire).
- Position jamais envoyée au serveur ni enregistrée pour le point bleu.
- Refus ou indisponibilité : une seule capsule « Position indisponible · Activez la localisation pour Safari dans Réglages ». Pendant le suivi, une perte de signal passagère n'affiche la capsule qu'après 10 s sans position.

### Nom obligatoire, contact et fiche du point (D3)
- Popup « Ajouter un point » : Adresse · **Nom du point** (obligatoire, 60 caractères, proposé « Franprix Garibaldi » = enseigne + rue pour un magasin) · Type / Enseigne / Créneau · **Contact (facultatif)** : Téléphone (format FR/IT vérifié sans bloquer, « Numéro inhabituel » en gris), E-mail, Informations (3 lignes, 500 caractères). Bouton grisé tant que le nom est vide ; le toucher affiche « Donnez un nom au point ».
- Nom et contact enregistrés sur le lieu et repris dans les tournées types ; modifiables depuis le détail d'une tournée type (« Modifier le nom et le contact »).
- Migration locale `schemaVersion` 3 : lieu sans nom → enseigne + rue, sinon 1re partie de l'adresse ; aucune donnée perdue.
- Listes (Tournée prête, en cours, tournée type, historique) : ligne 1 = nom (16 px), ligne 2 = adresse (13 px gris). Le nom apparaît aussi dans la capsule « Arrêt terminé ».
- Import / export Excel-CSV : colonnes « Téléphone », « E-mail », « Informations » ; nom absent → ligne « douteuse » avec le nom proposé à valider.
- Scan d'adresse : Gemini peut proposer le nom du commerce ou de l'entreprise destinataire (jamais une personne ni un téléphone), affiché dans « Nom du point », modifiable.
- **Fiche du point** : toucher un marqueur ou une ligne d'arrêt (Tournée prête, en cours) ouvre une feuille par-dessus le panneau — nom 22 px / 700, type · enseigne, groupe « Livraison » (adresse, créneau, arrivée prévue, durée sur place, statut et heures), groupe « Contact » (Appeler `tel:`, Écrire `mailto:`, informations), lignes vides masquées, bouton « Y aller ». Fermeture par la croix, Échap ou glisser vers le bas ; les poignées de Réorganiser ne l'ouvrent pas.

### Tests
- Nouveaux : `tests/RouteGeometryTest.php` (13 contrôles D1), `tests/v112-lot-d.test.mjs` (91 contrôles D1–D3, 390 × 844 et 360 × 780), contrôles D3 ajoutés à `ImportExportTest` (22).
- `PwaTest` : contrôles de géolocalisation mis à jour pour D2 (suivi continu en tournée seulement).
- `tests/support/fake-osrm.php` renvoie des étapes par tronçon (tracé en escalier de 12 points).

### Version
- Version **1.1.2** (Réglages › À propos) ; `public/index.php` et `public/sw.js` alignés en `prime-v38` / `v38` ; `point-sheet.js` ajouté au précache.

## [1.1.1] — 2026-12-02

Lot C : correctifs de recette de la V1.1, sur la branche `v1.1`. Aucun push, aucune fusion, aucun tag.

### Fin de tournée (C1)
- La carte « Retour au dépôt » du récapitulatif est supprimée : quand la tournée finit au dépôt, on y est déjà.
- Le switch « Retour au dépôt » de « Tournée prête · Pour cette tournée seulement » est enregistré dans `tour.plan.returnToDepot` (persisté par `live-tour.js`) et relu par le récapitulatif, l'historique et l'export.
- La carte « Rentrer à la maison » est visible sans défiler en 390 × 844 ; notes exactes « Départ du dernier arrêt (pas de retour au dépôt) · trajet non compté », « Départ du dépôt · trajet non compté », « Départ de votre position · trajet non compté ».

### Tournée prête (C2)
- Le créneau d'un point chargé depuis une tournée type n'est plus perdu (`loadTourType` recopie `place.window`) : « · avant 7h ✓ » s'affiche de nouveau.
- Ligne d'arrêt : nom 16 px, sous-ligne 13 px grise **sous** le nom (type seul, sans durée) ; heures de créneau au format court partout (`windowLabel` : « avant 7h », « 7h–10h », « 7h30–10h »).

### Accueil (C3)
- Cause racine des pastilles d'enseigne invisibles : `el()` (`ui/dom.js`) ignorait la clé `style` ; elle est désormais appliquée. Pastilles limitées à 4, Boutique et Autre comprises.
- Le champ « Rechercher une adresse » a un fond blanc `#FFFFFF` et un liseré de séparation.

### Détail d'une tournée type (C4)
- Titre de la tournée à 22 px / 700 (interlettrage −0,4 px), chevron « › » 22 px `#AEAEB2`.

### En pause (C5)
- Dynamic Island : sous-texte « 12:34 · fin prévue décalée » (chrono de la pause en cours devant), mis à jour chaque seconde.
- Capsule de carte : plus de point vert devant le chrono pendant la pause ; la pilule « ❚❚ Pause » de l'en-tête n'a plus de barres décoratives.
- « APRÈS LA PAUSE » est une légende de section **au-dessus** de la ligne ; la ligne prend toute la largeur, avec à droite « ~09:31 » puis la durée du tronçon (« 8 min »).

### Repli OSRM quand TomTom est injoignable (C6)
- `LegTimer::leg()` convertit toute `RuntimeException` réseau (délai, DNS, « Appel sortant impossible ») en `TrafficUnavailableException` et passe sur OSRM : `optimize` et `predict` répondent 200 avec la mention « Estimation sans trafic en direct » au lieu d'un 503.
- Contrat public `traffic.source` normalisé en `tomtom` / `osrm` dans `optimize` et `predict` (le détail fournisseur reste dans `traffic.provider` / `prediction.source`).

### Captures et tests (C7)
- La migration recopie le dépôt V1.0 dans les Réglages **même quand `schemaVersion` vaut déjà 2** et que `settings.depot` est vide : `layout-responsive` T8 ne dépend plus de l'ordre des suites. Nouveau cas dans `v11-model` (41 contrôles).
- Avant chaque capture, attendre la disparition de `#app-loader` ; captures V1.1 refaites.

### Ménage (C8)
- Suppression de `tests/tmp-smoke-l3.mjs` et des six suites V1.0 périmées (`add-phase9`, `depot-touch`, `known-place-swipe`, `address-layout`, `visual-phase8bis`, `touch-sheet`) ; tableau « suite supprimée → contrôle repris dans » dans `docs/TESTS.md`.
- Worktree de comparaison `%TEMP%\pl-base` retiré de Git (`git worktree prune`).

### Version
- Version **1.1.1** dans Réglages › À propos ; cache `prime-v37` / `v37` (`public/sw.js` + `public/index.php`).

## [1.1.0] — 2026-12-02

Branche `v1.1`, neuf lots (L1 → L9), base `1ba90ab`. Aucun push, aucune fusion, aucun tag.

### Modèle de données et Réglages (L1)
- Nouveau modèle « tournées types » : `tourTypes` (nom, couleur, `durationsByKind` {magasin, boutique, autre}, `placeKinds`, `returnToDepot`, `returnHome`), `place-window` (créneau récurrent), persistés dans IndexedDB (`places`, `tourTypes` via `storage.js`).
- Réglages élargis : dépôt, domicile, retour/dépôt/domicile (interrupteurs), horaires, tournées types ; les réglages restent dans `localStorage` (`prime-logistics-v0:settings:{env}`).

### Moteur d'optimisation (L2)
- Créneaux répétitifs par point (« Avant 7h », « Avant midi », « Après 18h », fenêtre personnalisée) pris en compte au calcul (`TimeWindowPlanner.php`).
- Durée d'arrêt par type de point venant de la tournée type (`durationsByKind`), plus une valeur unique globale.
- Fin de tournée ouverte : retour au dépôt et/ou retour domicile optionnels (`returnToDepot` / `returnHome`), trajet domicile calculé depuis le dernier arrêt.

### Accueil et tournées types (L3)
- Nouvel écran « Tournées types » et son écran de détail (points, types, créneaux, durées, options de fin) ; rangée d'accueil par tournée type (« nom · n points · + Créer ») ; grande carte « Créez votre première tournée type » au premier lancement.
- L'import CSV / Excel peut alimenter une tournée type.

### Popup « Ajouter un point » (L4)
- Popup d'ajout rapide depuis la carte : adresse, type (magasin/boutique/autre), créneau, enregistrement dans le répertoire et la tournée type en cours ; correction d'un bug pré-existant (`withPlacesStore` fermait IndexedDB, blocant toute écriture après lecture).

### Écran « Tournée prête » avec créneaux (L5)
- Écran Tournée prête réécrit « Clarté iOS » : en-tête tournée type, ordre optimisé avec arrivées prévues par arrêt, créneau de chaque point, tronçons (dépôt → … → domicile), retards éventuels, pied Démarrer.

### Import / export Excel et CSV (L6)
- Import `.xlsx` et `.csv` (propre, sans dépendance nouvelle : lecteur PHP natif `ScheduleFileService.php`), écran « Vérifier l'import » (revue ligne par ligne, choix tournée type), export CSV des arrêts.
- Fixtures de test : `tests/fixtures/import-modele.csv` et `.xlsx`.

### Pause (L7)
- « Mettre en pause » (motif Déjeuner / Essence / Autre, modifiable pendant la pause), écran « En pause » avec chrono, chiffres Fin prévue / Décalage / Pauses et pied « Reprendre la tournée » ; pilule « ❚❚ Pause » dans l'en-tête live ; Dynamic Island persistante (brun/orange) au-dessus de la file ; capsule de carte « ❚❚ m:ss ».
- Données `pauses {count, totalS, history, current}` persistées (survit à un rechargement) ; `recomputeTotals` ajoute `pauseS` et exclut les pauses de Conduite / Sur place ; la prévision décale fin prévue et arrivées futures de la pause en cours ; le décalage affiché mesure le glissement total (pauses + retard).

### Fin de tournée (L8)
- Récapitulatif enrichi : sous-titre « nom · jour · 05:02 → 09:48 », deuxième grille Livrées / Échecs / **Pauses**, ligne « Fin réelle · prévue » avec étiquette colorée (retard réduit du temps de pause) ; carte : tournée + trajet domicile en pointillés, dernier arrêt en rond noir (`marker-last`), carte « Retour au dépôt » seulement si prévu ; pied **Exporter + Fermer** ; Island « Tournée enregistrée ».

### Finition (L9)
- Version `1.1` dans Réglages › À propos (`settings.js VERSION`) ; cache `prime-v36` / `v36` (`public/sw.js` + `public/index.php`), `screens/failure.js`, `backup.js`, `state-demo.js` ajoutés au précache.
- Nouveaux tests : `tests/v11-journey.test.mjs` (parcours complet 390 × 844 : accueil vide → réglages → tournée type → points → tournée prête → pause → reprise → fin → récap domicile → export → bord noir accueil) et `tests/v11-import.test.mjs` (CSV + XLSX) ; `tests/v11-model.test.mjs` (modèle, 40 contrôles) ; `tests/layout-responsive.test.mjs` adapté au design Clarté V1.1 (170 assertions, 0 échec).
- Correctif réel : `tourtype-actions.js` `loadTourType` transportait le créneau `window` ; feuille Navigation : lignes pleine largeur (`result-choice` au lieu du bouton rond `row-button` qui écrasait le texte).
- Captures 390 × 844 et 360 × 780 dans `docs/preuves/v1.1/` (22 fichiers).
- Documentation : `docs/SPEC-V1.1.md` (copie du brief), `docs/ETAT_PROJET.md`, `docs/TESTS.md`, `docs/JOURNAL.md`, ce fichier.
