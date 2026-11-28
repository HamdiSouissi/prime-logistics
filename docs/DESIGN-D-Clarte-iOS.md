# Prime Logistics — Direction visuelle « D · Clarté iOS »

*Validée le 28/11/2026, mise à jour le 28/11/2026 (écrans des nouvelles fonctionnalités, prédiction de fin de tournée, cartes de chiffres sur une ligne). **Remplace la direction « Épure »** (section 8 du PROMPT-OpenCode) pour tout ce qui touche à l'apparence. Les contraintes techniques ne changent pas : PHP natif, JS natif, pas de framework, pas de base de données. En cas de contradiction, `MESSAGE-Phases-8bis-11-Big-Pickle.md` (arbitrages A1–A12) fait foi.*

Maquettes de référence (canevas) : https://claude.ai/artifact/1qJiycLhmAtThzNAw1VnoG
- Rangée « D · Clarté iOS » : Planifier, Tournée en cours, Ajouter une adresse, Historique.
- Rangée « D · Nouvelles fonctionnalités » : Tournée prête (trafic TomTom), Scanner une adresse, Échec de livraison, Fin de tournée + retour maison, Réglages.

---

## 1. Principes

- Suivre les **Apple Human Interface Guidelines** : apparence d'une appli iOS native, claire, sobre, premium.
- **Carte en plein écran** derrière, **panneau du bas (bottom sheet)** par-dessus.
- **Toutes les informations utiles visibles sans action** (pas d'info cachée derrière un menu).
- Couleurs tirées du **logo** : noir pour les actions, rouge pour les arrêts et l'étape en cours. **Plus d'orange, plus de bleu** pour les actions.
- Cibles tactiles ≥ 44 × 44 px partout. Contrastes texte ≥ 4,5:1.
- Les points affichés sur la carte doivent rester dans la partie visible au-dessus du panneau (cadrage Leaflet avec `paddingBottomRight` = hauteur du panneau).

## 2. Panneau du bas (règle centrale)

- **Hauteur par défaut : 70 % de l'écran** (`70dvh`, soit 591 px sur un écran de 844 px).
- **Réductible** : position basse d'environ 200–236 px (selon l'écran) qui garde l'essentiel visible.
- Poignée en haut (36 × 5 px, `#C7C7CC`, rayon 3 px). **Toucher la poignée** ou le chevron alterne entre les deux hauteurs ; **glisser** la poignée doit aussi fonctionner (la poignée suit le doigt, puis s'aimante à la hauteur la plus proche).
- Animation de hauteur : `0.42s cubic-bezier(.32,.72,0,1)` ; `prefers-reduced-motion` → changement instantané.
- Fond du panneau `#F2F2F7`, coins du haut 22 px, ombre `0 -8px 30px rgba(0,0,0,.12)`.
- Le contenu long défile **à l'intérieur** du panneau ; le bouton principal reste fixé en bas (zone sûre : `env(safe-area-inset-bottom)`, ~34 px).
- **Tous les écrans** (Ajouter, Scanner, Tournée prête, Échec, Fin de tournée, Historique, Réglages) utilisent le même panneau à 70 %, avec la carte visible au-dessus (assombrie à ~12–18 % quand le panneau est une saisie : Ajouter, Scanner, Échec, Réglages).

## 3. Notifications façon Dynamic Island

- **Toutes** les notifications de l'appli (confirmation, annulation, installation, nouvelle version, adresse lue, tournée enregistrée, erreurs…) s'affichent dans une **capsule noire en haut de l'écran**, jamais en bas.
- Position : `top: calc(env(safe-area-inset-top) + 11px)`, marges latérales 12 px, hauteur min 62 px, rayon 31 px, fond `#000`, texte blanc, ombre `0 10px 30px rgba(0,0,0,.25)`.
- Contenu : icône ronde 38 px à gauche (ex. coche verte `#30D158` sur `#1E3A24`), titre 15 px graisse 600, ligne de détail 13 px `#AEAEB2`, bouton d'action en pastille (`#2C2C2E` texte blanc, ou blanc texte noir pour l'action principale), croix de fermeture 44 px si besoin.
- Animation : la capsule « sort » d'une petite pastille centrée (≈126 × 37 px) en s'élargissant (scale + opacité, ~350 ms, léger ressort), puis se rétracte. Durée d'affichage : 5 s (annulation) ; reste affichée tant qu'une action est attendue (installation, nouvelle version). File d'attente si plusieurs messages.
- `role="status"` (ou `alert` pour une erreur). Une PWA ne peut pas utiliser la vraie Dynamic Island : on la **dessine** sous la barre d'état (manifest `display: standalone`, meta `apple-mobile-web-app-status-bar-style: black-translucent`).
- Les boutons flottants du haut se placent **sous** la capsule quand elle est visible (top ≈ 86 px), sinon à ≈ 52 px.
- Exemples de textes : « Livraison n° 2 terminée · 8 place Bellecour · 06:02 » + « Annuler » ; « Échec enregistré · Absent » + « Annuler » ; « Adresse lue sur l'étiquette · Vérifiez-la avant de l'ajouter » ; « Lecture de l'adresse… » (avec indicateur) ; « Tournée enregistrée · Disponible dans l'historique » ; « Installer Prime Logistics · Sur l'écran d'accueil » + « Installer » + croix ; « Nouvelle version disponible » + « Mettre à jour ».

## 4. Jetons de design (`tokens.css`)

| Variable | Valeur | Usage |
|---|---|---|
| `--color-ink` | `#0A0A0A` | Boutons principaux, tracé de la tournée, dépôt, liens |
| `--color-label` | `#1C1C1E` | Texte principal |
| `--color-secondary` | `#6C6C70` | Texte secondaire (contraste OK sur blanc et `#F2F2F7`) |
| `--color-tertiary` | `#8E8E93` / `#AEAEB2` | Icônes inactives, valeurs vides « — » |
| `--color-sheet` | `#F2F2F7` | Fond du panneau |
| `--color-card` | `#FFFFFF` | Groupes de listes, cartes d'info, boutons secondaires |
| `--color-fill` | `#E3E3E8` | Champ de recherche, contrôle segmenté, petits boutons ronds |
| `--color-separator` | `#E5E5EA` | Séparateurs de liste |
| `--color-stop` | `#D11F2B` | Marqueurs d'arrêts, prochain arrêt, étape en cours (rouge du logo assombri pour la lisibilité des numéros blancs) |
| `--color-stop-soft` | `#FFF4F4` | Fond de la ligne de l'arrêt en cours / résultat sélectionné |
| `--color-brand-red` | `#E5202E` | Uniquement dans le logo et l'icône |
| `--color-success` | `#248A3D` | Livrée, adresse localisée, bouton Terminé (icône) |
| `--color-success-soft` | `#E6F4EA` (texte `#1E6B32`) | Badge « Optimisée » |
| `--color-danger` | `#C2312B` | Échec, « Fin de tournée », « Enregistrer l'échec », effacement |
| `--color-warning` | `#F5A623` (texte noir dessus) | Adresse à vérifier (plusieurs résultats) |
| `--color-traffic-bg` / `--color-traffic-text` | `#FFF6E5` / `#7A4A00` | Retard dû au trafic (« +12 min »), écart réel/estimé |
| `--color-user` | `#007AFF` | Uniquement le point « ma position » (convention iOS) |
| `--color-map-land` | `#F2EFE9` | Fond de carte (style proche de Plans) |

**Typographie** : police système Apple — `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Geist", system-ui, sans-serif`.
- Titre de panneau : 22 px, 700, `letter-spacing -0.4px`.
- Adresse du prochain arrêt / temps : 24 px, 700.
- Lignes de liste : 16–17 px, 400 (600 pour l'arrêt en cours / l'option choisie).
- Secondaire : 13–15 px. Légendes : 12–13 px, jamais en dessous de 12 px.
- Chiffres : `font-variant-numeric: tabular-nums`.

**Formes** : groupes de listes et cartes 12 px ; boutons principaux 14 px (hauteur 50 px) ; boutons d'action de tournée 14 px (hauteur 64 px) ; pastilles flottantes et capsule : rayon = moitié de la hauteur ; contrôle segmenté 9 px (segment 7 px).

**Éléments flottants sur la carte** : verre clair `rgba(255,255,255,.86)` + `backdrop-filter: blur(20px) saturate(180%)` + ombre `0 1px 3px rgba(0,0,0,.08), 0 6px 16px rgba(0,0,0,.08)`.

**Cartes de chiffres (Départ, Distance, Durée, Fin prévue…)** : une grille de 3 ou 4 cases dans une carte blanche. Dans chaque case, le libellé (12 px, gris) et la valeur tiennent **chacun sur une seule ligne**, jamais de retour à la ligne. La **taille de la valeur s'adapte à la largeur de la case et à la longueur du texte** : de 13 px (minimum) à 20 px (maximum).
- Implémentation CSS (sans JS) : chaque case a `container-type: inline-size; min-width: 0` ; la valeur a `white-space: nowrap; font-size: clamp(13px, calc(100cqi / (var(--n) * .58)), 20px)`, où `--n` = nombre de caractères de la valeur (posé en JS au rendu, minimum 4). Le libellé : `white-space: nowrap; overflow: hidden; text-overflow: ellipsis` (12 px fixe).
- Repli si `cqi` n'est pas supporté : petite fonction `fitText(el)` qui réduit la taille par pas de 1 px tant que `scrollWidth > clientWidth` (au rendu et sur `resize`).
- Marges intérieures des cases : 8 px.

**Icônes** : traits 1,9–2,2 px, style SF Symbols (inline SVG). Réglages : pastilles carrées 30 px colorées (noir, rouge, vert, gris) avec icône blanche.

**Carte (Leaflet)** :
- Dépôt : rond noir `#1C1C1E` (≈30–34 px) avec maison blanche, bordure blanche 3 px.
- Domicile : rond blanc bordé de noir 3 px avec maison noire.
- Arrêt à faire : rond `--color-stop`, numéro blanc 700, bordure blanche 3 px. Arrêt à vérifier : `--color-warning`, numéro noir.
- Arrêt livré : rond gris `#B9B9BE` avec coche blanche. Prochain arrêt : plus grand + halo rouge 16 %.
- Arrêts suivants (en tournée) : rond blanc bordé de noir, numéro noir.
- Tracé planifié : noir 5 px sur halo blanc 10 px. En tournée : déjà parcouru en gris `#B9B9BE` ; tronçon en cours en noir 7 px sur halo blanc 11 px ; reste en pointillés noirs à 60 %. Retour maison : pointillés noirs sur halo blanc.
- Aperçu d'une adresse (Ajouter / Scanner) : épingle rouge avec halo + étiquette blanche.

## 5. Écrans

### 5.1 Planifier (accueil)
- Haut : capsule de notification si besoin ; pastille logo à gauche (`prime-icon.svg` 30 px + « Prime Logistics » 16 px 600) ; à droite une barre en verre de 3 boutons : **Historique** · **Réglages** (engrenage) · **Partager l'application**. « Actualiser » est dans Réglages (A4). Bouton rond **Recentrer** juste au-dessus du panneau (il suit le panneau).
- Panneau 70 % : titre « Ma tournée » + « Samedi 28 nov. · N arrêts » + chevron réduire/agrandir ; carte de 4 chiffres (Arrêts · Départ [pré-rempli 05:00 selon les règles de PREDICTION §2, modifiable, souligné] · Distance · Fin prévue — « — » tant que non planifié) ; champ « Rechercher une adresse » (ouvre l'écran Ajouter) ; liste groupée : dépôt (« Dépôt · départ et retour ») puis adresses numérotées avec statut (« Localisée » en vert, ou « Vérifier » si plusieurs résultats) ; bouton noir fixe **« Planifier ma tournée »**.
- Réduit : titre + « Dépôt Lyon 8e · 1 adresse à vérifier » + bouton.
- L'invitation à installer l'appli passe par la capsule (« Installer Prime Logistics · Sur l'écran d'accueil », boutons « Installer » et croix « Plus tard »).

### 5.2 Tournée prête (après « Planifier ma tournée ») — NOUVEAU
- Carte : tracé noir de la tournée optimisée, dépôt noir, arrêts rouges numérotés. En haut à gauche bouton verre **« ‹ Modifier »** (retour à la liste), à droite **« Recalculer »**.
- Panneau 70 % : titre « Tournée optimisée » + badge vert « ✓ Optimisée » ; sous-titre « Samedi 28 nov. · 5 arrêts ».
  1. **Carte « Fin prévue »** (PREDICTION-Fin-de-tournee.md) : à gauche « Fin prévue » + **« ~08:07 »** (26 px, 700) ; à droite la fourchette « entre 07:55 et 08:25 » et une pastille trafic (`--color-traffic-*`) « Trafic +9 min · pointe 7 h – 9 h 30 ». Si TomTom indisponible : pastille grise « Estimation sans trafic en direct ».
  2. Carte de 4 chiffres : **Départ 05:00** (modifiable, souligné) · Distance · **Conduite** · **Arrêts** (somme des durées d'arrêt).
  3. « ORDRE OPTIMISÉ » + légende « 20 min sur place par arrêt » (ou « durées apprises » quand l'historique suffit) ; liste : numéro rouge, adresse + quartier, à droite **heure d'arrivée « ~HH:MM »** (calcul étape par étape) et temps de trajet du tronçon ; dernière ligne « Retour au dépôt ».
  4. Bouton noir fixe **« Démarrer la tournée »** (icône lecture).

### 5.3 Tournée en cours
- Haut : capsule (ex. « Livraison n° 2 terminée · 8 place Bellecour · 06:02 » + « Annuler ») ; icône de l'appli à gauche ; à droite pastille « Départ 05:02 | ● 1:10:24 | 2/5 ».
- Panneau 70 % :
  1. « Prochain arrêt · 3 sur 5 » (rouge), adresse 24 px, quartier + « en route depuis 06:02 » ; à droite temps (8 min) et distance (2,9 km).
  2. Carte de 3 chiffres : Arrivée prévue « ~06:14 » · **Fin prévue « ~08:12 »** (recalculée en local après chaque action) · **« En retard de » 5 min** (rouge `--color-danger`) ou **« En avance de » 8 min** (vert `--color-success`), écart par rapport à la prévision figée au départ.
  3. **4 boutons sur une seule ligne** (64 px), largeur égale, icône au-dessus du libellé : **Y aller** (noir plein), **Arrivé** (blanc), **Terminé** (blanc, icône coche verte), **Échec** (blanc, icône croix rouge → écran 5.4).
  4. Ligne : à gauche « Waze · Changer » (appli de navigation choisie) ; à droite pastille trafic **« ↻ +6 min trafic · Recalculer »** = « Recalculer avec le trafic actuel » (réordonne les arrêts restants depuis la position actuelle).
  5. **« Tous les arrêts · x/n »** + légende « « ~ » estimé avec trafic » : liste de TOUS les points dans l'ordre, retour au dépôt compris. Livrés : coche verte, **adresse barrée**, à droite **« Livrée HH:MM »** en vert. Échec : croix rouge, adresse barrée, « Échec HH:MM » en rouge. Non visité (après fin anticipée) : tiret gris, adresse barrée, « Non visité ». En cours : numéro rouge, ligne sur fond `--color-stop-soft`, « En route » (ou « Arrivé HH:MM »). À venir : numéro cerclé noir, « ~HH:MM ». Lignes 44 px, adresse sur une ligne avec « … ».
  6. Bouton **« Fin de tournée »** (rouge, en bas de la liste) → confirmation « Terminer la tournée » (A7).
- Réduit : prochain arrêt + les 4 boutons + ligne navigation/trafic.

### 5.4 Échec de livraison — NOUVEAU (A8)
- Carte assombrie, arrêt en cours mis en avant ; pastille chrono en haut à droite.
- Panneau 70 % : titre « Échec de livraison », sous-titre « Arrêt 3 · 51 cours Vitton, Lyon 6e », bouton fermer (= annuler).
  1. « MOTIF » : liste à choix unique (`radiogroup`) : **Absent** · Adresse introuvable · Accès impossible · Refusé · Autre ; choix = texte en gras + coche noire à droite.
  2. « NOTE (FACULTATIF) » : zone de texte 2 lignes (« Ex. : interphone en panne, avis laissé »).
  3. Bouton rouge fixe **« Enregistrer l'échec »** + mention « Vous pourrez annuler pendant 5 secondes ». Puis capsule « Échec enregistré · Absent » + « Annuler ».

### 5.5 Ajouter des adresses (mis à jour)
- Carte assombrie (≈18 %) au-dessus, avec aperçu de la suggestion sélectionnée (épingle rouge + étiquette blanche).
- Panneau 70 % : titre + bouton fermer ; contrôle segmenté **« Une adresse » / « Coller une liste »** ; libellé visible « Adresse de livraison » ; champ (contour noir 2 px au focus) avec, à droite, **bouton caméra « Scanner une adresse »** (40 px, fond `#F2F2F7`, A9) puis bouton effacer.
- **Suggestions (A3)** : jusqu'à 3 **lieux connus** en tête (icône étoile + étiquette « Favori », ou icône horloge + « utilisé N fois »), puis jusqu'à 5 résultats **IGN + Photon** (icône épingle grise, POI compris), partie tapée en gras, code postal + ville, distance au dépôt à droite ; dernière ligne « Utiliser « … » » (saisie libre). Ligne sélectionnée sur fond `#F2F2F7`. Note : « Lieux connus d'abord, puis IGN et Photon autour du dépôt ».
- Bouton noir « Ajouter cette adresse ». Accessibilité : `combobox` + `listbox`, flèches, Entrée, Échap.

### 5.6 Scanner une adresse — NOUVEAU (SCAN-Adresse-Camera.md)
- Pendant la lecture : capsule « Lecture de l'adresse… » (indicateur animé) + bouton « Annuler ».
- Résultat : capsule « Adresse lue sur l'étiquette · Vérifiez-la avant de l'ajouter ». Carte avec l'épingle du meilleur résultat.
- Panneau 70 % (même écran qu'Ajouter) : champ rempli avec l'adresse corrigée, modifiable ; carte blanche **« ✦ Corrigé par l'IA »** + « Lu sur l'étiquette : « texte brut » » ; si confiance < 0,6 : mention « Vérifiez l'adresse avant d'ajouter » ; si plusieurs adresses sur l'étiquette : liste de choix.
- « RÉSULTAT SUR LA CARTE » : meilleur résultat présélectionné (fond `--color-stop-soft`, épingle rouge, coche rouge, « 69003 Lyon · 4,6 km du dépôt ») puis autres résultats.
- Deux boutons fixes : noir **« Ajouter à la tournée »** ; blanc **« Scanner le suivant »** (icône caméra).
- Erreurs en capsule : « Adresse illisible · Reprenez la photo » + « Reprendre » ; « Lecture impossible · Saisissez l'adresse ».

### 5.7 Fin de tournée + retour à la maison — NOUVEAU (A7, DOMICILE-Retour-maison.md)
- Capsule « Tournée enregistrée · Disponible dans l'historique ». Carte : trajet dépôt → domicile en pointillés, marqueur domicile.
- Panneau 70 % : titre « Tournée terminée », sous-titre « Samedi 28 nov. · 05:02 → 08:17 », bouton fermer.
  1. Carte 3 chiffres : Temps total · Conduite · Sur place.
  2. Carte 3 chiffres : **Livrées** (vert) · **Échecs** (rouge) · Non visités.
  3. Ligne **« Fin réelle 08:17 · prévue 08:07 »** + pastille écart (`--color-traffic-*`, ex. « +10 min »).
  4. « RENTRER À LA MAISON » : carte blanche avec icône maison (carré noir), « Domicile » + adresse ; **durée 24 px** + « 18,4 km · arrivée ~08:43 » + « +4 min de trafic » ; boutons **« Y aller »** (noir) et **« Plus tard »** (gris) ; mention « Départ du dépôt · trajet non compté dans la tournée » (ou « Départ de votre position » si fin à > 1 km du dépôt).
- Sans domicile : la carte « Rentrer à la maison » est remplacée par le lien « Ajouter mon domicile ».

### 5.8 Historique
- Carte en haut : trajet réel de la tournée sélectionnée (tracé noir, arrêts numérotés, échecs en rouge) ; pastille « 27 nov. · Tournée 1 ».
- Panneau 70 % : titre « Historique » + fermer ; calendrier mensuel dans une carte blanche (« Novembre 2026 », flèches mois précédent/suivant 44 px, semaine commençant le **lundi**, libellés « LUN. … DIM. ») ; sous chaque jour un point noir par tournée ; **aujourd'hui en rouge** ; jour sélectionné = rond noir, numéro blanc. Dessous : « Vendredi 27 novembre · 2 tournées » puis une ligne par tournée : « 08:02 → 11:47 », « 7 arrêts · 6 livrées · 1 échec · 42,3 km », à droite durée réelle (3 h 45) et **« prévu 11:30 · +17 »** (heure de fin prévue + écart en minutes : rouge si en retard, vert si en avance), chevron vers le détail. Le détail affiche « Prévu 11:30 · Réel 11:47 ».

### 5.9 Réglages — NOUVEAU (A4)
- Carte assombrie ; pastille logo en haut à gauche.
- Panneau 70 % : titre « Réglages » + fermer ; contenu qui défile ; listes groupées iOS :
  1. « APPLICATION DE NAVIGATION » : contrôle segmenté **Waze | Plans | Google Maps**.
  2. « DOMICILE » : ligne icône maison (carré noir) + adresse + ville + chevron (ou « Ajouter mon domicile »).
  3. « TOURNÉE » : **Heure de départ habituelle** (05:00) · **Durée moyenne d'un arrêt** (20 min) ; note : « Utilisées pour prédire l'heure de fin. Ajustées automatiquement avec vos tournées. »
  4. « DONNÉES SUR CE TÉLÉPHONE » : **Lieux connus** (nombre, chevron → gestion : glisser pour supprimer / épingler, « Tout effacer ») · **Exporter la sauvegarde** · **Importer une sauvegarde**.
  5. « APPLICATION » : **Actualiser l'application** · **À propos** (« Version 0.11 »).
  6. Pied : « Développé par Prime Vision Solutions · 2026 » (12 px, centré).

## 6. À conserver des phases précédentes

Logo officiel, écran de chargement, animations (Phase 7 bis), partage QR code, guide d'installation, recherche d'adresses et carnet (Phase 9), mode tournée, trafic et domicile (Phase 10), historique (Phase 11) : le fonctionnement suit les documents de spécification ; l'apparence suit ce document. Remplacer toute couleur d'action orange `#FF4F00` par `--color-ink`, et les marqueurs/tracé orange par `--color-stop` / `--color-ink` comme décrit ci-dessus.
