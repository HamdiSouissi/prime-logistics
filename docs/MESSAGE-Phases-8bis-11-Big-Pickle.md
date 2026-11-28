# Message pour Big Pickle — Phases 8 bis à 11

*Rédigé le 28/11/2026, version 3 du même jour : alignée sur le design « D · Clarté iOS » mis à jour (écrans Tournée prête, Échec, Scan, Fin de tournée, Réglages ; cartes de chiffres sur une ligne), 20 min d'arrêt par point, départ habituel à 5 h, prédiction de l'heure de fin.*

## Mode d'emploi

1. Copie ces fichiers du projet dans le dossier `docs/` du dépôt (remplace les anciennes versions) :
   - `docs/DESIGN-D-Clarte-iOS.md`
   - `docs/ROADMAP-Phases-8-10.md`
   - `docs/TRAFIC-Temps-reel-TomTom.md`
   - `docs/PREDICTION-Fin-de-tournee.md`
   - `docs/DOMICILE-Retour-maison.md`
   - `docs/SCAN-Adresse-Camera.md`
   - `docs/MESSAGE-Phases-8bis-11-Big-Pickle.md` (ce fichier)
2. Avant la Phase 10 : crée un compte développeur TomTom (gratuit, sans carte bancaire) et récupère une clé API. La clé Gemini déjà en place sert pour le scan.
3. Écris à Big Pickle : « Lis docs/MESSAGE-Phases-8bis-11-Big-Pickle.md en entier, puis réalise la Phase 8 bis. »
4. Après chaque compte rendu : « Phase suivante. »

---

```
Nouvelles demandes validées, à réaliser en 4 phases, UNE PAR UNE, dans l'ordre. Arrête-toi à la fin de chaque phase pour ton compte rendu et un commit Git. Ne commence jamais la phase suivante sans mon accord.

Les règles du projet restent valables : PHP natif, JS natif (modules ES), aucun framework, aucune base de données, aucune nouvelle bibliothèque sans mon accord, services externes gratuits et sans carte bancaire uniquement, clés API côté serveur uniquement, accessibilité (cibles ≥ 44 px, contrastes ≥ 4,5:1, rôles ARIA), prefers-reduced-motion respecté, appli 100 % mobile (référence 390 × 844, à vérifier aussi en 360 × 780).

CONTEXTE MÉTIER (important pour tous les calculs)
- Livraisons en magasin avec mise en rayon : 20 minutes d'arrêt en moyenne par point.
- La tournée commence à 5 h du matin la plupart des jours, mais pas toujours : elle traverse donc l'heure de pointe du matin.

DOCUMENTS DE RÉFÉRENCE (dans docs/, à lire avant de coder)
- DESIGN-D-Clarte-iOS.md : apparence de TOUTE l'appli, écran par écran (§5.1 à §5.9). Fait foi pour le visuel.
- ROADMAP-Phases-8-10.md : recherche d'adresses + carnet de lieux connus (sa « Phase 8 »), mode tournée (sa « Phase 9 »), historique (sa « Phase 10 »).
- TRAFIC-Temps-reel-TomTom.md, PREDICTION-Fin-de-tournee.md, DOMICILE-Retour-maison.md, SCAN-Adresse-Camera.md : fonctionnalités complètes avec leurs tests d'acceptation.
Numérotation dans le dépôt : la Phase 8 « Finitions » est déjà livrée. Les sections de la feuille de route deviennent donc Phase 9 (recherche), Phase 10 (tournée), Phase 11 (historique).
Maquettes visuelles : https://claude.ai/artifact/1qJiycLhmAtThzNAw1VnoG (je te ferai des captures si tu ne peux pas l'ouvrir ; le document DESIGN suffit pour coder).

ARBITRAGES (en cas de contradiction entre documents, CE MESSAGE fait foi)
A1. Couleurs : l'orange #FF4F00 disparaît partout. Actions = --color-ink (noir), arrêts et étape en cours = --color-stop (#D11F2B), rouge #E5202E réservé au logo. Le point « ma position » reste bleu #007AFF.
A2. Notifications : TOUTES passent par la capsule noire en haut (style Dynamic Island, DESIGN §3) : toasts, annulation 5 s, invitation à installer, nouvelle version, adresse lue, tournée enregistrée, erreurs. Plus aucun toast en bas. Le bandeau d'installation de la Phase 7 bis devient une capsule (même logique : « Plus tard » = masqué 3 jours, disparition définitive une fois l'appli installée).
A3. Suggestions d'adresses (DESIGN §5.5) : jusqu'à 3 lieux connus (carnet local) en haut, puis jusqu'à 5 résultats réseau IGN + Photon fusionnés et dédoublonnés (8 max au total), puis la ligne « Utiliser « … » ».
A4. Barre en verre du haut de l'accueil = Historique · Réglages · Partager l'application. « Actualiser l'application » est une ligne de Réglages ; quand le service worker détecte une nouvelle version, capsule « Nouvelle version disponible » + « Mettre à jour ». Contenu de Réglages = DESIGN §5.9.
A5. Heure de départ : pré-remplie selon PREDICTION §2 (avant l'heure habituelle → aujourd'hui 05:00 ; après 12 h → demain 05:00 ; le matin après l'heure habituelle → maintenant, arrondi aux 5 min). Toujours modifiable. TomTom utilise departAt = heure de départ prévue (trafic historique si future, trafic en direct si maintenant). Au clic « Démarrer la tournée », tout repart de l'heure réelle.
A6. Heures prévues et fin de tournée : calcul ÉTAPE PAR ÉTAPE selon PREDICTION §3 (chaque trajet calculé à son heure réelle de départ, + durée d'arrêt de chaque point). Durée d'arrêt : apprise du lieu (≥ 3 passages) > moyenne apprise du livreur (≥ 10 arrêts) > réglage par défaut 20 min (1200 s). Toujours affiché avec « ~ ». Ce point REMPLACE, dans TRAFIC-Temps-reel-TomTom.md, « departAt=now » et « 3 requêtes par planification » : l'ordre retenu est celui qui FINIT LE PLUS TÔT (§3.3), et le quota suit le §3.4.
A7. Bouton de clôture : « Fin de tournée » (rouge, en bas de la liste des arrêts) → confirmation dont le bouton est « Terminer la tournée » ; si des arrêts restent à faire : « 2 arrêts non livrés seront marqués « Non visité » ». Statut 'skipped' (Non visité), distinct de 'failed' (Échec).
A8. Échec : écran DESIGN §5.4 (motifs Absent · Adresse introuvable · Accès impossible · Refusé · Autre + note facultative) → status 'failed', failedAt, failReason, failNote. Annulable 5 s via la capsule, comme « Terminé ».
A9. Bouton scanner : icône caméra dans le champ de recherche, à droite (avant le bouton effacer), sur l'écran Ajouter et dans le réglage Domicile. Aria-label « Scanner une adresse ».
A10. Stockage : le module storage.js (IndexedDB natif) est créé dès la Phase 9 (le carnet de lieux connus en a besoin), avec les stores places, tours et learning. localStorage reste pour les réglages et la liste en cours de saisie. Appeler navigator.storage.persist() au premier ajout.
A11. Quota TomTom : la limite mensuelle est une valeur de config (traffic.monthly_quota), pas une constante dans le code. Je la règlerai selon mon tableau de bord TomTom.
A12. Fournisseurs IA : texte (nettoyage d'adresses, résumé) = Groq comme aujourd'hui ; vision (scan) = Gemini Flash. Les deux restent configurables. L'IA n'intervient PAS dans la prédiction : calcul déterministe + apprentissage statistique local.
A13. Cartes de chiffres (DESIGN §4) : libellé et valeur chacun sur UNE seule ligne, jamais de retour à la ligne ; taille de la valeur adaptée à la largeur de la case et à la longueur du texte, de 13 à 20 px (container queries + clamp, repli fitText() en JS). Composant unique réutilisé partout (accueil, Tournée prête, Tournée en cours, Fin de tournée).
A14. Accueil : la carte de 4 chiffres est Arrêts · Départ · Distance · Fin prévue (« — » tant que non planifié). Après « Planifier ma tournée », on passe à l'écran Tournée prête (DESIGN §5.2) : on ne démarre plus directement depuis l'accueil.

══════════════════════════════════════
PHASE 8 bis — Refonte visuelle « D · Clarté iOS »
══════════════════════════════════════
Objectif : appliquer DESIGN-D-Clarte-iOS.md à l'existant, SANS changer le fonctionnement actuel. Pas de nouvelle fonctionnalité métier, sauf l'écran Réglages (DESIGN §5.9) avec ce qui existe déjà (Actualiser, À propos) ; les autres lignes sont en place mais désactivées avec la mention « Bientôt ».
1. tokens.css réécrit avec TOUS les jetons du DESIGN §4 (couleurs, y compris --color-success-soft et --color-traffic-*, typo système Apple, rayons, verre). Supprimer toute couleur codée en dur dans les autres CSS.
2. Panneau du bas (DESIGN §2) : 70dvh par défaut, position réduite, poignée cliquable ET glissable avec aimantation, animation 0.42s cubic-bezier(.32,.72,0,1), contenu qui défile dedans, bouton principal fixé en bas avec safe-area. Carte assombrie (12–18 %) pour les écrans de saisie. Cadrage Leaflet avec paddingBottomRight = hauteur du panneau, pour que les points restent visibles au-dessus.
3. Composant capsule unique (ui/island.js, DESIGN §3) : API show({icon, title, detail, action, duration, role, spinner}) ; animation de sortie depuis la pastille centrale ; file d'attente ; boutons flottants décalés sous la capsule quand elle est visible ; remplace tous les toasts existants (A2).
4. Composant carte de chiffres (ui/stats.js + CSS) selon A13.
5. Carte Leaflet : marqueurs et tracés du DESIGN §4 (dépôt noir, domicile blanc bordé de noir, arrêts rouges, à vérifier orange, livrés gris avec coche, prochain arrêt agrandi avec halo, tracé noir 5 px sur halo blanc, aperçu épingle rouge) ; fond de carte au rendu proche de Plans si possible avec les tuiles gratuites déjà utilisées (sinon garder les tuiles actuelles, pas de fournisseur payant).
6. Accueil « Planifier » conforme au DESIGN §5.1 et à A14 (la valeur « Fin prévue » reste « — » ou l'estimation actuelle tant que la Phase 10 n'est pas faite).
7. Icônes : inline SVG style SF Symbols (traits 1,9–2,2 px) ; pastilles carrées colorées 30 px dans Réglages.
8. Meta iOS : apple-mobile-web-app-status-bar-style black-translucent, manifest display standalone, theme_color cohérent.
9. Conserver logo, écran de chargement (remplacer l'orange du point B par --color-stop), animations, QR code, guide d'installation.
Critères de réussite : plus aucune trace de #FF4F00 (grep) ; panneau 70 % / réduit au toucher et au glisser ; toutes les notifications en capsule en haut ; cartes de chiffres sans aucun retour à la ligne en 360 et 390 px de large, même avec une valeur longue (« 142,8 km », « ~11:40 ») ; points de la carte jamais cachés par le panneau ; rendu fidèle aux maquettes ; contrastes OK ; prefers-reduced-motion = plus de déplacement ; aucune régression sur le parcours actuel (ajouter dépôt + adresses → planifier → voir la tournée). Commit « Phase 8 bis — Design Clarté iOS ».

══════════════════════════════════════
PHASE 9 — Recherche d'adresses, carnet de lieux connus, scan caméra
══════════════════════════════════════
Spécifications : ROADMAP §« Phase 8 » complète (y compris 8.1 carnet) + SCAN-Adresse-Camera.md + DESIGN §5.5 et §5.6 + arbitrages A3, A9, A10.
1. storage.js (IndexedDB) : stores places, tours et learning, petites fonctions get/put/delete/query, gestion d'erreur propre si IndexedDB indisponible (navigation privée) → repli en mémoire + capsule d'avertissement. Le modèle Place inclut dès maintenant serviceSamples (tableau vide), utilisé ensuite pour la prédiction.
2. Proxy PHP de recherche : IGN Géoplateforme (index=address,poi) + Photon en parallèle (curl_multi), fusion, dédoublonnage < 50 m, IGN prioritaire en France, table d'abréviations (config/abbreviations.php, réutilisée côté JS via un JSON généré ou un endpoint), cache fichier, User-Agent identifié, limite de débit, Nominatim en dernier recours pour la saisie libre seulement.
3. Écran Ajouter (DESIGN §5.5) : combobox accessible, carnet local instantané dès 2 caractères, réseau dès 3 caractères avec debounce 300 ms et AbortController, affichage A3 (étoile « Favori », horloge « utilisé N fois », épingle grise réseau), partie tapée en gras, distance au dépôt, aperçu sur la carte assombrie, contrôle segmenté « Une adresse / Coller une liste ».
4. Secours : appui long sur la carte → point posé (libellé modifiable) ; collage de coordonnées GPS ou d'un lien Google Maps → point ajouté.
5. Carnet de lieux connus : enregistrement automatique à chaque ajout (dépôt compris), mise à jour au lieu de doublon < 50 m, classement favoris > score (correspondance + fréquence + récence), limite 500 sans jamais toucher aux favoris, glisser pour supprimer / épingler. Activer la ligne « Lieux connus » dans Réglages (nombre + gestion + « Tout effacer »).
6. Scan (SCAN-Adresse-Camera.md + DESIGN §5.6) : ui/scan.js + action API scan_address + GeminiProvider::readAddressFromImage() (réduction 1600 px, adresse du destinataire, jamais d'invention, pas de nom ni téléphone, JSON validé, 15 s max, photo jamais stockée ni journalisée, limite 10 scans/min/IP). Capsules « Lecture de l'adresse… » / « Adresse lue sur l'étiquette », carte « ✦ Corrigé par l'IA » avec le texte lu, avertissement si confiance < 0,6, choix si plusieurs adresses, meilleur résultat présélectionné, boutons « Ajouter à la tournée » et « Scanner le suivant », erreurs en capsule.
Critères de réussite : TOUS les tests d'acceptation de la ROADMAP (Phase 8 et 8.1) et de SCAN-Adresse-Camera.md §8. En particulier : « orly terminal 3 » et « cdg terminal 1 » trouvés ; « CDG » seul → Roissy ; adresse à Parme via Photon ; « orl » en mode avion → lieu connu en premier ; « terminal 3 orly » retrouvé. Commit « Phase 9 — Recherche, carnet, scan ».

══════════════════════════════════════
PHASE 10 — Tournée prête, mode tournée, trafic, prédiction, échec, fin, domicile
══════════════════════════════════════
Spécifications : ROADMAP §« Phase 9 » (9.0 à 9.7) + TRAFIC-Temps-reel-TomTom.md + PREDICTION-Fin-de-tournee.md §1 à §3, §5, §6 + DOMICILE-Retour-maison.md + DESIGN §5.2, §5.3, §5.4, §5.7, §5.9 + arbitrages A5 à A8, A11, A14.
1. D'abord le modèle Tour (ROADMAP 9.0) complété : statuts 'pending' | 'en_route' | 'arrived' | 'done' | 'failed' | 'skipped' ; failedAt, failReason, failNote ; plan.trafficUsed, plan.trafficDelayS ; etaAt et serviceSPredicted par arrêt ; bloc prediction (PREDICTION §5). Toutes les durées recalculées depuis les horodatages ISO. Sauvegarde dans IndexedDB à CHAQUE action, reprise automatique d'une tournée in_progress au lancement.
2. Réglages : activer Application de navigation, Domicile, Heure de départ habituelle (05:00) et Durée moyenne d'un arrêt (20 min). Champ Départ de l'accueil pré-rempli selon A5.
3. Prédiction (PREDICTION §3) : LegTimer.php (trajet à une heure donnée : TomTom departAt, sinon OSRM × coefficients horaires de config), action API predict, calcul étape par étape avec les durées d'arrêt (A6). TspSolver renvoie 3 ordres, chacun évalué sur l'heure de fin ; le plus tôt fini est retenu (règle des 20 arrêts / 70 % de quota pour économiser). Cache par trajet + tranche de 15 min + jour de semaine. Bascule OSRM × coefficients si TomTom est indisponible, avec « Estimation sans trafic en direct ».
4. Écran Tournée prête (DESIGN §5.2) : « ‹ Modifier », « Recalculer », badge « Optimisée », carte « Fin prévue ~HH:MM » + fourchette (± 10 % sans historique) + pastille trafic, 4 chiffres Départ · Distance · Conduite · Arrêts, « Ordre optimisé » avec heure d'arrivée et temps de trajet par arrêt, retour au dépôt, bouton « Démarrer la tournée ». Mettre aussi à jour « Fin prévue » sur l'accueil.
5. Démarrer la tournée : heure + position (géolocalisation demandée à ce moment-là seulement, jamais bloquante), Wake Lock, prédiction recalée sur l'heure réelle et figée comme référence (endAtPredicted), bascule vers l'écran Tournée en cours.
6. Écran Tournée en cours (DESIGN §5.3) : pastille « Départ | ● chrono | x/n », prochain arrêt, 3 chiffres Arrivée prévue · Fin prévue · En retard / En avance de X min, 4 boutons sur une ligne (Y aller / Arrivé / Terminé / Échec, 64 px), ligne « Waze · Changer » + pastille « ↻ +X min trafic · Recalculer », liste de TOUS les arrêts avec leurs états (livrée barrée + heure verte, échec barré + heure rouge, non visité, en cours sur fond rouge pâle, à venir « ~HH:MM »), retour au dépôt avec son « Y aller », bouton « Fin de tournée ».
7. Après chaque action : recalcul local de la fin prévue (PREDICTION §3.5), sans requête réseau. « Recalculer » (trafic actuel) : réordonne uniquement les arrêts pending depuis la position actuelle, avec TomTom.
8. Y aller (liens par coordonnées de la ROADMAP 9.3, appli choisie dans Réglages, sauvegarde AVANT d'ouvrir le lien) ; Arrivé (heure + position, alerte douce si > 300 m) ; Terminé (serviceS) ; Échec (écran DESIGN §5.4, A8) ; Annuler 5 s via la capsule.
9. Fin de tournée (A7) → écran Tournée terminée (DESIGN §5.7) : Temps total · Conduite · Sur place ; Livrées · Échecs · Non visités ; « Fin réelle HH:MM · prévue HH:MM » + écart ; enregistrement status 'completed' + capsule « Tournée enregistrée ». Carte « Rentrer à la maison » (DOMICILE §2-3 : départ dépôt sauf si fin à > 1 km, TomTom puis OSRM, Y aller, Plus tard, mention de départ ; lien « Ajouter mon domicile » sinon ; trajet exclu des totaux ; domicile jamais journalisé ; marqueur domicile et tracé en pointillés).
Critères de réussite : tests d'acceptation de TRAFIC §5, DOMICILE §5 et PREDICTION §7 (sauf ceux qui demandent un historique, en Phase 11) ; tournée de 10 arrêts au départ de 05:00 → fin prévue = conduite étape par étape + 10 × 20 min, trajets après 7 h plus longs qu'à 5 h ; tournée complète simulée sur iPhone en PWA installée en ouvrant Waze/Plans entre chaque arrêt → aucune donnée perdue, reprise exacte ; position refusée → tout fonctionne avec des positions vides ; totaux corrects vérifiés à la main sur une tournée test de 3 arrêts ; tous les écrans conformes au DESIGN. Commit « Phase 10 — Tournée, trafic, prédiction, domicile ».

══════════════════════════════════════
PHASE 11 — Historique, calendrier, apprentissage, sauvegarde
══════════════════════════════════════
Spécifications : ROADMAP §« Phase 10 » + DESIGN §5.8 et §5.9 + PREDICTION §4.
1. Écran Historique (DESIGN §5.8) : carte en haut avec le trajet réel de la tournée sélectionnée, calendrier mensuel JS natif (lundi en premier, « LUN. … DIM. », un point noir par tournée, aujourd'hui en rouge, jour sélectionné rond noir), liste des tournées du jour (« 05:02 → 08:17 », arrêts / livrées / échecs / km, durée réelle, « prévu HH:MM · ±X » en rouge si retard, vert si avance).
2. Détail d'une tournée : chronologie (départ, arrivées, temps sur place, échecs avec motif et note), totaux, « Prévu · Réel » pour la fin et pour chaque arrêt, suppression avec confirmation. État vide « Aucune tournée ce mois-ci ».
3. Apprentissage (core/learning.js, PREDICTION §4) : à chaque tournée terminée, durées d'arrêt par lieu (10 dernières) et globales (30 dernières), facteurs de correction de conduite par tranche horaire et jour ouvré / week-end (médiane des 20 derniers, valeurs aberrantes ignorées), fourchette par percentiles 20–80 dès 5 tournées. La prédiction utilise automatiquement ces valeurs ; la légende « 20 min sur place par arrêt » de Tournée prête devient « durées apprises » quand c'est le cas. Dans Réglages, groupe « Données sur ce téléphone » : ajouter « Prévisions » (nombre de tournées apprises) + « Réinitialiser l'apprentissage » (confirmation).
4. Export / Import JSON dans Réglages : historique + carnet + favoris + apprentissage + réglages (domicile compris). Import = fusion par id, avec résumé avant validation ; fichier invalide refusé proprement.
Critères de réussite : tournées de la Phase 10 visibles au bon jour ; navigation entre mois ; détail exact ; tests de PREDICTION §7 liés à l'historique (magasin livré 3 fois en 35 min → 35 min prévues pour ce magasin, 20 min pour les autres ; fourchette ajustée après 5 tournées) ; export puis effacement total puis import → tout revient à l'identique ; 50 tournées fictives → calendrier fluide. Commit « Phase 11 — Historique et apprentissage ».

À CHAQUE COMPTE RENDU : liste des fichiers créés/modifiés, tests réalisés avec leur résultat, écarts éventuels par rapport aux documents et pourquoi, points à valider de mon côté (sur iPhone notamment).
```
