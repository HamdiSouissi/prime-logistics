# Cahier des charges — Prime Logistics V0

## 1. Contexte et objectif

Application web **mobile, installable (PWA)** de planification de tournées de livraison. L'utilisateur saisit un dépôt et des adresses, puis obtient l'ordre de passage optimal, le tracé, la distance et la durée. Objectif : réduire le temps de préparation d'une tournée. Aucun compte, aucune donnée serveur persistée.

## 2. Personas

- **Livreur indépendant** : prépare sa tournée sur son téléphone, une seule main, avec une connexion parfois instable.
- **Exploitant de petite flotte** : saisit une liste d'adresses reçue par SMS ou e-mail et vérifie chaque point sur la carte avant de valider.

## 3. Fonctionnalités MVP (V0)

- En tant qu'utilisateur, je veux définir un dépôt afin que la tournée commence et se termine au même point.
- Je veux ajouter 1 à 25 arrêts, un par un ou par collage d'une liste, afin de préparer ma journée.
- Je veux voir les points sur une carte interactive afin de vérifier leur position.
- Je veux lancer le calcul et obtenir l'ordre optimal, le tracé, la distance et la durée, afin de partir avec un itinéraire fiable.
- Je veux que mes données restent sur mon téléphone et que l'application s'installe hors ligne.

**Règles transverses** : durées **sans trafic temps réel** (mention obligatoire) ; l'IA ne décide jamais de l'ordre de passage et reste facultative ; autocomplétion interdite via Nominatim, autorisée via Photon à partir de la Phase 9 (voir extension V1).

## 4. Hors périmètre V0

Plusieurs livreurs, comptes, administration, suivi GPS continu, statistiques, facturation, historique serveur, autocomplétion Nominatim, trafic temps réel. L'autocomplétion Photon, le mode tournée et l'historique local sont déplacés en extension V1.

## 5. Arborescence (≤ 3 clics depuis l'accueil)

Accueil (carte + dépôt + liste) → Ajouter des adresses → Tournée optimisée.
Les trois écrans sont accessibles depuis le panneau inférieur ou un bouton flottant.

## 6. Modèle de données

Aucune table. État local `localStorage` : `depot {label, lat, lng}`, `stops [{id, label, lat, lng}]`, `tour` (résultat en mémoire). API JSON sans état côté serveur.

## 7. Stack et justification

PHP 8.1+ natif (API sans état), JavaScript natif en modules ES, Leaflet.js seul, CARTO Positron avec repli OSM, Nominatim via serveur, OSRM pour matrices et tracés, TSP en PHP, Groq puis Gemini puis repli local pour l'IA. Aucun framework, Composer ni npm.

## 8. Contraintes

- Sécurité : validation serveur, Origine + en-têtes, rate limit, CSP, logs hors racine web.
- Conditions d'usage : Nominatim 1 req/s global, cache 30 jours, User-Agent, pas d'autocomplétion ; OSRM démo non commercial ≤ 1 req/s ; CARTO clé gratuite obligatoire depuis le 25/09/2026, cache tuiles ≤ 30 jours ; clés API côté serveur uniquement.
- Accessibilité : cibles ≥ 44 px, contrastes ≥ 4,5:1, focus visible, pas d'information portée par la seule couleur.

## 9. Critères d'acceptation

Un parcours complet sur mobile 390 × 844 : dépôt + 5 adresses réelles → carte → planification → tournée affichée → fermeture et réouverture sans perte. Test TSP vert. Aucune trace PHP ni erreur console. PWA installable.

---

## Extension V1 — Phases 9 à 11 (cadrage du 2026-11-28)

**Statut :** cadrage validé le 2026-11-28. Aucune ligne de code n'était écrite avant le feu vert.

**Numérotation retenue :** la Phase 8 « Finitions » est déjà livrée (`ad530c6`). La feuille de route reçue est donc lue ainsi : **Phase 9 = Autocomplétion**, **Phase 10 = Mode tournée**, **Phase 11 = Historique et calendrier**.

### 1. Contexte et objectif

La V0 sait préparer et optimiser une tournée, mais oblige à saisir chaque adresse intégralement et ne suit pas l'exécution sur le terrain. L'extension vise à : réduire le temps de saisie, rendre la tournée exécutable sur téléphone même si l'application est suspendue par une application de navigation, et retrouver les tournées passées sans serveur.

Objectif mesurable : préparer une tournée de 5 adresses en moins de 2 minutes, exécuter les 5 points avec reprise après suspension, puis retrouver la tournée dans l'historique du mois.

### 2. Personas

- **Livreur indépendant** : une seule main, téléphone en poche, navigation externe, réseau parfois instable.
- **Exploitant de petite flotte** : saisit une liste reçue par message, vérifie les positions, puis consulte le réel vs l'estimé en fin de journée.

### 3. Fonctionnalités Must (MVP V1)

**Phase 9 — Autocomplétion**
- En tant qu'utilisateur, je veux taper 3 caractères et voir jusqu'à 5 suggestions proches de la zone du dépôt, afin de gagner du temps.
- Je veux choisir une suggestion au doigt ou au clavier, avec coordonnées directes, afin d'éviter un second géocodage.
- Je veux rester libre de saisir une adresse que Photon ne connaît pas, avec le géocodage Nominatim actuel comme secours.

**Phase 10 — Mode tournée**
- En tant que livreur, je veux démarrer la tournée avec l'heure et la position, puis voir la prochaine livraison en gros, afin de conduire sans lire une longue liste.
- Je veux appuyer sur « Y aller », « Arrivé », « Terminé » et « Échec / Absent », avec annulation possible, afin de capturer la réalité du terrain.
- Je veux que chaque action soit sauvegardée immédiatement et que la tournée reprenne là où elle était si Waze ou Plans a fermé la PWA.
- Je veux terminer la tournée et voir temps réel, temps sur place, conduite, livrées, échecs et comparaison avec l'estimation OSRM.

**Phase 11 — Historique et calendrier**
- En tant qu'utilisateur, je veux un calendrier mensuel avec une pastille sur les jours avec tournée, afin de retrouver une journée rapidement.
- Je veux ouvrir le détail d'une tournée avec carte ordonnée et chronologie, puis supprimer une tournée après confirmation.
- Je veux exporter et importer un JSON, afin de conserver mes tournées lors d'un changement de téléphone ou d'un nettoyage Safari.

### 4. Fonctionnalités Should / Could

- Should : réglage global de l'application de navigation, mémorisé localement ; indication douce si le point « Arrivé » est à plus de 300 m du point prévu ; Wake Lock quand supporté.
- Could : note courte libre sur un échec ; intensité de la pastille selon le nombre de tournées du jour.
- Won't cette fois : suivi GPS continu, comptes, synchronisation serveur, base de données, export PDF/CSV, traduction, modèle réutilisable de tournée.

### 5. Arborescence (≤ 3 clics depuis l'accueil)

```text
Accueil
├── Ajouter des adresses (autocomplétion + saisie libre)
├── Tournée optimisée
│   └── Démarrer → Tournée en cours → Récapitulatif
└── Historique
    └── Jour sélectionné → Détail d'une tournée
```

Tout reste dans la même page ; les écrans sont des vues, pas des routes serveur.

### 6. Modèle de données

Aucune table, aucune session serveur. Le format `Tour` suit la feuille de route : `id`, `createdAt`, `status` (`planned` / `in_progress` / `completed`), `depot`, `plan`, `startedAt`, `startPos`, `endedAt`, `endPos`, `stops[]`, `totals`. Chaque stop porte `order`, `label`, `lat`, `lon`, `status`, `navLaunchedAt`, `arrivedAt`, `arrivedPos`, `doneAt`, `serviceS`, `note`. `Pos = { lat, lon, accuracyM, at } | null`.

Règles : horodatages ISO 8601, affichage en heure locale, **durées toujours recalculées depuis les horodatages**, jamais depuis un compteur. Historique en IndexedDB via un petit module maison ; `localStorage` garde les réglages et la saisie en cours. `navigator.storage.persist()` est demandé sans être bloquant.

Migration : la dernière tournée actuellement en `localStorage` est importée une seule fois dans IndexedDB, sans suppression de la source tant que l'import n'est pas confirmé.

### 7. Stack et justification

- **Photon** pour la recherche pendant la frappe : gratuit, sans clé, adapté à l'autocomplétion. **Nominatim reste le géocodage final** pour la saisie libre, conformément au choix retenu. Geoapify est écarté pour V1.
- Proxy PHP `autocomplete` : User-Agent identifié, cache fichier clé sur texte normalisé + zone, limite de débit simple, `OriginGuard` et `RateLimiter`.
- JavaScript natif : `AbortController`, `debounce` 300 ms, `listbox` accessible, Wake Lock quand supporté, Pointer Events déjà en place.
- IndexedDB natif pour l'historique ; aucun framework ni nouvelle dépendance.
- Le service worker ne met **jamais** en cache l'autocomplétion ni `/api/`.

### 8. Contraintes

- HTTPS obligatoire pour la géolocalisation ; autorisation demandée au premier clic « Démarrer », pas au lancement (décision validée, voir section 10).
- Aucune position persistée automatiquement : seules les captures ponctuelles aux clics sont enregistrées dans la tournée.
- « Y aller » sauvegarde avant d'ouvrir le lien externe. Liens par coordonnées, jamais par texte d'adresse.
- Accessibilité : cibles ≥ 44 px, `listbox` avec flèches / Entrée / Échap, états « Recherche… », « Aucun résultat », « Service indisponible — saisie libre possible ».
- Résilience iOS : sauvegarde à chaque action et reprise d'une tournée `in_progress` au lancement.
- Sécurité : clés serveur uniquement, validation des entrées, origines exactes, quotas par IP, aucune donnée personnelle envoyée à Photon au-delà du texte saisi par l'utilisateur.

### 9. Critères d'acceptation

- **Phase 9** : 3 caractères minimum, 300 ms de debounce, requête précédente annulée, 5 suggestions max, libellé court + code postal/ville, biais dépôt, choix sans second géocodage, clavier et états vides/erreur vérifiés.
- **Phase 10** : tournée démarrée puis reprise après fermeture simulée de l'application ; chaque action horodatée ; « Y aller » sauvegarde avant ouverture ; « Terminé » calcule `serviceS` ; « Échec » demande une note ; annulation 5 s ; récapitulatif cohérent avec les horodatages.
- **Phase 11** : mois de lundi au dimanche en français, pastilles, liste du jour, détail carte + chronologie, suppression confirmée, export/import JSON valide, état vide explicite.
- Transverse : 0 erreur console, Lighthouse maintenu à 100/100/100, tests PHP et JS verts, recette sur tunnel HTTPS puis arrêt du tunnel.

### 10. Décisions validées le 2026-11-28

1. **Permission GPS** : la demande est déplacée au premier « Démarrer », conformément à la feuille de route. La demande automatique après le chargeur est retirée ; une capture ponctuelle est faite au clic. Cette décision modifie la recette n°2 point 2 et sera couverte par un test de non-régression.
2. **Historique** : import unique de la dernière tournée `localStorage` vers IndexedDB, sans suppression de la clé source. Un marqueur d'import évite les doublons.
3. **Échec / Absent** : intégré au Must de la Phase 10, avec note courte obligatoire et annulation possible dans le toast 5 s.
4. **Navigation par défaut** : Waze si l'utilisateur l'a explicitement choisi, sinon Plans sur iPhone et Google Maps sur Android ; le choix est mémorisé dans les réglages.

### 11. Phase 8 bis — refonte visuelle « D · Clarté iOS » (2026-11-28)

Source : `docs/MESSAGE-Phases-8bis-11-Big-Pickle.md` (Phase 8 bis, arbitrages A1, A2, A4, A13, A14) et `docs/DESIGN-D-Clarte-iOS.md` §1–§4, §5.1, §5.9. Le message fait foi en cas de contradiction ; le point 3 de la section 10 est remplacé sur la forme par A2 : l'annulation 5 s passe en capsule haute, plus aucun toast.

**Contexte et objectif.** L'application de livraison est utilisée sur iPhone, surtout en mobilité. L'objectif de cette phase est uniquement visuel : appliquer la direction « D · Clarté iOS » à l'existant, sans changer le fonctionnement ni introduire les fonctionnalités des phases 9 à 11.

**Personas.** Livreur en tournée matinale (départ 05:00, 20 min d'arrêt en moyenne, téléphone tenu d'une main) ; préparateur qui saisit la liste des adresses la veille.

**Must (MVP).**
- En tant que livreur, je veux un panneau à 70 % avec un cran réduit stable et une poignée cliquable/glissable, afin de voir la carte et mes points sans geste superflus.
- En tant que livreur, je veux toutes les notifications dans une capsule haute unique avec action et file d'attente, afin de ne rien manquer et de pouvoir annuler.
- En tant que préparateur, je veux les chiffres (Arrêts · Départ · Distance · Fin prévue) chacun sur une ligne lisible, afin de vérifier la tournée d'un coup d'œil.
- En tant qu'utilisateur, je veux un écran Réglages avec les actions déjà disponibles (Actualiser, À propos) et les autres lignes désactivées « Bientôt », afin de comprendre ce qui existe sans changer le métier.
- En tant qu'utilisateur, je veux les mêmes couleurs que le logo (noir pour les actions, rouge pour les arrêts) et zéro orange, afin d'avoir une interface cohérente.

**Hors périmètre.** Recherche IGN/Photon, carnet IndexedDB, scan caméra, TomTom, prédiction étape par étape, écrans Tournée prête / Échec / Fin / Domicile / Historique complets, apprentissage, export/import : ces éléments restent documentés pour les phases 9 à 11.

**Contrainte technique.** PHP natif, modules ES natifs, aucune bibliothèque ni base ajoutée, clés côté serveur, cibles ≥ 44 px, contrastes ≥ 4,5:1, `prefers-reduced-motion`, 360 et 390 px, lot CSS/JS versionné `prime-v18` / `v18`.

**Critères d'acceptation.** `grep '#FF4F00'` vide ; panneau 70 %/réduit au toucher et au glisser ; notifications toutes en capsule ; cartes de chiffres sans retour à la ligne avec « 142,8 km » et « ~11:40 » ; points non masqués par le panneau ; contrastes et mouvement réduit vérifiés ; parcours dépôt + adresses → planifier → tournée intact ; un seul commit « Phase 8 bis — Design Clarté iOS », puis arrêt.

### 12. Phase 9 — recherche, carnet et scan (2026-11-28)

Source faisant foi : `docs/MESSAGE-Phases-8bis-11-Big-Pickle.md` §Phase 9 et arbitrages A3, A9, A10, A12. Les documents plus anciens appellent « Phase 9 » l'autocomplétion Photon déjà livrée ; dans la numérotation retenue désormais, cette autocomplétion est le socle de la Phase 9, qui comprend aussi le carnet et le scan.

**Contexte et objectif.** La saisie d'adresses reste le point lent de la préparation. L'objectif mesurable est de retrouver « orly terminal 3 », « cdg terminal 1 », « CDG » et une adresse à Parme, de retrouver un lieu connu « orl » en mode avion, et de lire une étiquette photo sans taper l'adresse.

**Personas.** Préparateur qui saisit une liste la veille ; livreur qui photographie un colis sur le terrain avec une seule main.

**Must (MVP).**
- En tant qu'utilisateur, je veux jusqu'à 3 lieux connus en tête puis 5 résultats IGN + Photon dédupliqués, afin de choisir sans retaper ni regéocoder.
- En tant qu'utilisateur, je veux un appui long sur la carte et le collage de coordonnées ou d'un lien Google Maps, afin de poser un point même si le service est indisponible.
- En tant qu'utilisateur, je veux que chaque point ajouté alimente un carnet local avec favoris et suppression, afin de gagner du temps aux tournées suivantes.
- En tant que livreur, je veux photographier une étiquette et vérifier l'adresse lue avant de l'ajouter, afin d'éviter une saisie manuelle tout en gardant la main sur le résultat.

**Hors périmètre.** TomTom, prédiction étape par étape, tournée prête / en cours / échec / fin / domicile, apprentissage de durées, export/import : phases 10 et 11.

**Contrainte technique.** PHP 8.1 natif, JS natif, IndexedDB natif avec repli mémoire, aucune dépendance ni base serveur, IGN sans clé (repli Photon), Gemini Flash pour la vision uniquement, photo jamais stockée ni journalisée, 10 scans/min/IP, 15 s max, lot CSS/JS `prime-v19` / `v19`, cibles 44 px, contrastes ≥ 4,5:1, 360 et 390 px.

**Critères d'acceptation.** Tous les tests de la ROADMAP §8/8.1 et de SCAN §8 ; aucun second géocodage après choix ; carnet disponible hors ligne ; données personnelles absentes de la réponse scan ; capsule haute pour chaque retour ; un seul commit « Phase 9 — Recherche, carnet, scan », puis compte rendu.
