# Message pour Big Pickle — Phase 7 bis : marque, chargement, animations et partage

Mode d'emploi : dépose ce fichier dans le dossier `docs/` du projet, puis écris à Big Pickle : « Lis docs/MESSAGE-Phase7bis-Big-Pickle.md en entier et réalise la Phase 7 bis. » (après son compte rendu de la Phase 7).

> **Document historique.** Les logos, le rouge `#E5202E` et le chargeur blanc décrits ci-dessous ont été remplacés en Phase 8 par `prime-logo.svg` / `prime-logo-white.svg`, le rouge `#FC1723` et un chargeur noir. Les anciens lockups n'existent plus. Ce message est conservé pour mémoire des demandes initiales.

---

```
Nouvelles demandes validées, à réaliser en « Phase 7 bis » avant la Phase 8. Les règles du projet restent valables (pas de framework, accessibilité, prefers-reduced-motion, compte rendu à la fin).

1. LOGO OFFICIEL
Le logo est validé. Crée les fichiers ci-dessous exactement tels quels dans public/assets/brand/ :
- prime-logo.svg / prime-logo-white.svg : mot « Prime », lettres en trait unique, le « me » dessiné en camionnette (toit, pare-brise, deux roues), point du i rouge #E5202E.
- prime-logistics-lockup(-white).svg : « Prime » + « logistics » en dessous, même style de trait.
- prime-icon.svg : icône d'appli (P blanc + point rouge sur carré noir arrondi).
- prime-icon-maskable.svg : même icône, fond plein bord à bord, motif dans la zone de sécurité de 80 %.
Utilisation :
- Remplace l'icône actuelle de l'appli : régénère TOUS les PNG (192, 512, maskable 512, apple-touch 180, favicon 32 et 16) à partir de prime-icon.svg et prime-icon-maskable.svg, puis mets à jour le manifest.
- Pastille en haut de l'écran d'accueil : prime-icon.svg (32 px) + texte « Prime Logistics ».
- Le rouge #E5202E est réservé au logo. L'interface garde l'orange #FF4F00 comme couleur d'action.

2. ÉCRAN DE CHARGEMENT (au démarrage de l'appli)
- Fond blanc plein écran. Au centre : prime-logistics-lockup.svg (largeur ~220 px).
- En dessous : une barre de progression horizontale fine (2 px, gris #E2E2E2) entre un point « A » à gauche (petit rond noir, libellé A) et un point « B » à droite (petit rond orange, libellé B). Une petite camionnette (icône SVG minimaliste, trait noir, style du logo) roule le long de la barre de A (0 %) à B (100 %), la partie parcourue de la barre devient noire, et le pourcentage s'affiche sous la camionnette (0 % → 100 %). Petite oscillation verticale de la camionnette (1–2 px) pour donner l'impression qu'elle roule.
- Tout en bas de l'écran, centré, discret (12 px, #6B6B6B) : « Développé par Prime Vision Solutions · 2026 ». Respecte la zone sûre du bas (env(safe-area-inset-bottom)).
- Durée : MINIMUM 2 secondes, même si tout est chargé avant. La progression suit le vrai chargement (polices, Leaflet, état local, service worker) mais ne dépasse jamais le temps écoulé sur 2 s. Si le chargement dure plus longtemps, la camionnette ralentit vers 90 % puis termine quand tout est prêt.
- Sortie : fondu + léger zoom (300 ms) vers l'écran d'accueil.
- Affiché une fois par lancement de l'appli (pas à chaque changement d'écran).
- Le HTML/CSS du chargeur est dans index.php et s'affiche immédiatement, avant le chargement des modules JS (pas d'écran blanc).
- prefers-reduced-motion : pas de déplacement, juste la barre qui se remplit et un fondu.

3. ANIMATIONS (donner de la vie à l'appli, sobrement)
Durées 150–350 ms, courbe ease-out ou ressort léger. Seulement transform et opacity (fluidité 60 i/s). Tout désactivé ou réduit à un fondu si prefers-reduced-motion.
- Transitions entre écrans : glissement + fondu.
- Panneau du bas : ouverture/fermeture avec un léger effet ressort ; la poignée suit le doigt.
- Liste des adresses : chaque nouvelle adresse apparaît en glissant (décalage en cascade de 40 ms) ; suppression : la ligne glisse vers la gauche et se replie.
- Marqueurs : apparition avec un petit rebond (« drop ») ; marqueur sélectionné légèrement agrandi.
- Tournée : tracé dessiné progressivement du dépôt au dépôt (~1 s), puis les numéros des arrêts apparaissent dans l'ordre.
- Chiffres de la tournée (distance, durée, arrêts) : compteur animé de 0 à la valeur (600 ms).
- Boutons : retour tactile à l'appui (scale 0.97) ; bouton « Planifier ma tournée » avec une étincelle discrète au survol/appui.
- Chargements : squelettes avec reflet (shimmer) au lieu de pages vides ; géocodage ligne par ligne avec petit indicateur animé.
- Toasts et popups : glissement depuis le bas + fondu ; fond assombri en fondu.
- Coche verte d'adresse trouvée : tracé animé de la coche.

4. BOUTON « ACTUALISER »
- Bouton icône (flèche circulaire) dans la barre du haut de l'écran d'accueil, à côté de « Recentrer », aria-label « Actualiser l'application ».
- Au clic : popup (feuille du bas) « Actualiser l'application » avec 3 choix :
  a) « Recharger l'application » (bouton principal noir) : vérifie s'il existe une nouvelle version du service worker, l'active, puis recharge la page. Les données sont conservées.
  b) « Tout effacer et recharger » (bouton rouge #C2312B, texte explicite : « Supprime le dépôt, les adresses et la tournée enregistrés sur ce téléphone. ») : demande une 2e confirmation (« Cette action est définitive »), puis vide localStorage et Cache Storage, désinscrit le service worker et recharge.
  c) « Annuler ».
- Toast après rechargement : « Application à jour » ou « Données effacées ».

5. PARTAGE PAR QR CODE
- Bouton « Partager l'application » (icône partage) accessible depuis l'écran d'accueil (menu de la barre du haut ou bas du panneau).
- Ouvre une feuille avec :
  - un QR code (noir sur blanc, ~220 px, marge blanche suffisante) qui encode l'URL publique de l'appli ;
  - l'URL en clair, un bouton « Copier le lien » et un bouton « Partager » (Web Share API si disponible) ;
  - le texte : « Scannez avec l'appareil photo de votre téléphone pour ouvrir et installer Prime Logistics (iPhone et Android). »
- L'URL encodée vient de la config : app.public_url (ex. https://prime-logistics.exemple.com). En dev, si app.public_url est vide, utilise l'origine actuelle et affiche un avertissement « Lien local : ne fonctionne que sur ce réseau ».
- Génération du QR code : j'autorise UNE bibliothèque pour ce besoin : « qrcode-generator » de Kazuhiko Arase (licence MIT, un seul fichier JS, sans dépendance), copiée dans assets/vendor/qrcode/ avec sa licence. Rendu en SVG ou canvas, côté téléphone, sans aucun service externe.
- Quand on arrive sur l'appli via le QR code (paramètre ?src=qr dans l'URL), le guide d'installation (point 6) s'affiche directement.

6. NOTIFICATION ET GUIDE D'INSTALLATION
- Détection : appli déjà installée si display-mode standalone (matchMedia) ou navigator.standalone (iOS), ou après l'événement appinstalled.
- Si NON installée : bandeau discret en haut du panneau « Installez Prime Logistics sur votre téléphone » avec boutons « Installer » et « Plus tard ». « Plus tard » le masque 3 jours (mémorisé).
- « Installer » ouvre un guide adapté à l'appareil :
  - Android / Chrome / Edge / Samsung Internet : bouton qui déclenche beforeinstallprompt ; si indisponible, étapes illustrées « Menu ⋮ → Installer l'application / Ajouter à l'écran d'accueil ».
  - iPhone / iPad (Safari) : 3 étapes illustrées avec icônes : 1) touchez « Partager » (carré avec flèche), 2) « Sur l'écran d'accueil », 3) « Ajouter ».
  - iPhone dans un autre navigateur (Chrome, appli de scan QR, Instagram…) : message « Ouvrez ce lien dans Safari pour installer l'application » + bouton « Copier le lien ».
  - Ordinateur : message « Prime Logistics est conçue pour le téléphone » + QR code (point 5).
- Une fois l'appli installée : le bandeau et le guide disparaissent DÉFINITIVEMENT (ne plus jamais les afficher dans l'appli installée).
- Il s'agit d'une notification dans l'appli (bandeau), pas de notifications push (hors périmètre V0).
- Illustrations des étapes : icônes SVG inline dans le style de l'appli, pas d'images externes.

Critères de réussite :
1. Nouvelles icônes visibles : onglet du navigateur, écran d'accueil Android et iPhone, manifest valide (Lighthouse).
2. Chargeur : durée ≥ 2 s mesurée, progression 0 → 100 %, camionnette de A à B, mention Prime Vision Solutions visible, pas d'écran blanc avant le chargeur.
3. Animations listées présentes, fluides en 390 × 844 ; avec prefers-reduced-motion activé, plus aucun déplacement.
4. Actualiser : rechargement simple conserve les données ; effacement total → appli comme au premier lancement (localStorage, caches et service worker vidés).
5. QR code scanné depuis un iPhone et un Android → l'appli s'ouvre (avec l'URL publique, donc testé via le tunnel HTTPS ou après mise en ligne) et le guide s'affiche.
6. Guide : bon contenu selon l'appareil ; disparaît définitivement une fois l'appli installée.
7. Commit Git « Phase 7 bis ».

Arrête-toi à la fin pour ton compte rendu.
```

---

## Fichiers du logo (à donner à Big Pickle avec le message)

`public/assets/brand/prime-logo.svg`
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 290 124"><path d="M24 92 V22 H44 a18 18 0 0 1 0 36 H24 M80 92 V54 M80 70 C80 58 88 54 100 54 M118 92 V58 M140 92 V54 M140 68 a14 14 0 0 1 28 0 V92 M168 68 a14 14 0 0 1 28 0 V92 M207 73 H245 A19 19 0 1 0 239 87" stroke="#0A0A0A" stroke-width="11" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M140 38 H226 L272 62 V92" stroke="#0A0A0A" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="160" cy="108" r="7" fill="#0A0A0A"/><circle cx="234" cy="108" r="7" fill="#0A0A0A"/><circle cx="118" cy="34" r="8.5" fill="#E5202E"/></svg>
```

`public/assets/brand/prime-logo-white.svg`
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 290 124"><path d="M24 92 V22 H44 a18 18 0 0 1 0 36 H24 M80 92 V54 M80 70 C80 58 88 54 100 54 M118 92 V58 M140 92 V54 M140 68 a14 14 0 0 1 28 0 V92 M168 68 a14 14 0 0 1 28 0 V92 M207 73 H245 A19 19 0 1 0 239 87" stroke="#FFFFFF" stroke-width="11" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M140 38 H226 L272 62 V92" stroke="#FFFFFF" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="160" cy="108" r="7" fill="#FFFFFF"/><circle cx="234" cy="108" r="7" fill="#FFFFFF"/><circle cx="118" cy="34" r="8.5" fill="#E5202E"/></svg>
```

`public/assets/brand/prime-logistics-lockup.svg`
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 290 184"><path d="M24 92 V22 H44 a18 18 0 0 1 0 36 H24 M80 92 V54 M80 70 C80 58 88 54 100 54 M118 92 V58 M140 92 V54 M140 68 a14 14 0 0 1 28 0 V92 M168 68 a14 14 0 0 1 28 0 V92 M207 73 H245 A19 19 0 1 0 239 87" stroke="#0A0A0A" stroke-width="11" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M140 38 H226 L272 62 V92" stroke="#0A0A0A" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="160" cy="108" r="7" fill="#0A0A0A"/><circle cx="234" cy="108" r="7" fill="#0A0A0A"/><circle cx="118" cy="34" r="8.5" fill="#E5202E"/><g transform="translate(0 0)"><path d="M24 124 V160 M62 148 A12 12 0 1 0 38 148 A12 12 0 1 0 62 148 M99 148 A12 12 0 1 0 75 148 A12 12 0 1 0 99 148 M99 136 V166 a8 8 0 0 1 -8 8 H77 M112 140 V160 M142 140 C139 136.5 135 136 133 136 C128 136 125 139 125 142 C125 146 129 147 134 148 C139 149 143 151 143 155 C143 158 140 160 135 160 C131 160 127 159 125 156 M160 126 V154 a6 6 0 0 0 6 6 H168 M154 138 H168 M181 140 V160 M215 141 A12 12 0 1 0 215 155 M246 140 C243 136.5 239 136 237 136 C232 136 229 139 229 142 C229 146 233 147 238 148 C243 149 247 151 247 155 C247 158 244 160 239 160 C235 160 231 159 229 156" stroke="#0A0A0A" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="112" cy="128" r="3.6" fill="#0A0A0A"/><circle cx="181" cy="128" r="3.6" fill="#0A0A0A"/></g></svg>
```

`public/assets/brand/prime-logistics-lockup-white.svg`
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 290 184"><path d="M24 92 V22 H44 a18 18 0 0 1 0 36 H24 M80 92 V54 M80 70 C80 58 88 54 100 54 M118 92 V58 M140 92 V54 M140 68 a14 14 0 0 1 28 0 V92 M168 68 a14 14 0 0 1 28 0 V92 M207 73 H245 A19 19 0 1 0 239 87" stroke="#FFFFFF" stroke-width="11" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M140 38 H226 L272 62 V92" stroke="#FFFFFF" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="160" cy="108" r="7" fill="#FFFFFF"/><circle cx="234" cy="108" r="7" fill="#FFFFFF"/><circle cx="118" cy="34" r="8.5" fill="#E5202E"/><g transform="translate(0 0)"><path d="M24 124 V160 M62 148 A12 12 0 1 0 38 148 A12 12 0 1 0 62 148 M99 148 A12 12 0 1 0 75 148 A12 12 0 1 0 99 148 M99 136 V166 a8 8 0 0 1 -8 8 H77 M112 140 V160 M142 140 C139 136.5 135 136 133 136 C128 136 125 139 125 142 C125 146 129 147 134 148 C139 149 143 151 143 155 C143 158 140 160 135 160 C131 160 127 159 125 156 M160 126 V154 a6 6 0 0 0 6 6 H168 M154 138 H168 M181 140 V160 M215 141 A12 12 0 1 0 215 155 M246 140 C243 136.5 239 136 237 136 C232 136 229 139 229 142 C229 146 233 147 238 148 C243 149 247 151 247 155 C247 158 244 160 239 160 C235 160 231 159 229 156" stroke="#FFFFFF" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="112" cy="128" r="3.6" fill="#FFFFFF"/><circle cx="181" cy="128" r="3.6" fill="#FFFFFF"/></g></svg>
```

`public/assets/brand/prime-icon.svg`
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="23" fill="#0A0A0A"/><path d="M36 78 V24 H52 a14 14 0 0 1 0 28 H36" stroke="#FFFFFF" stroke-width="10" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="74" cy="72" r="7.5" fill="#E5202E"/></svg>
```

`public/assets/brand/prime-icon-maskable.svg`
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#0A0A0A"/><g transform="translate(10 10) scale(0.8)"><path d="M36 78 V24 H52 a14 14 0 0 1 0 28 H36" stroke="#FFFFFF" stroke-width="10" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="74" cy="72" r="7.5" fill="#E5202E"/></g></svg>
```
