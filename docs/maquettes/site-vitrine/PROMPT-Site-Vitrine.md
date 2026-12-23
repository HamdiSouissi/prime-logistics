# Prime Logistics : réaliser le site vitrine

Maquettes validées par Hamdi le 22/12/2026. Ce document et les maquettes sont la référence.

But : un site public de 7 pages, plus 3 pages légales, qui présente l'application Prime Logistics et amène le visiteur à l'essai gratuit de 14 jours. Rendu identique aux maquettes, rapide, bien référencé, facile à déposer sur un hébergement mutualisé IONOS.

## 0. Dossiers et règles de travail

| Dossier | Rôle |
|---|---|
| `C:\laragon\www\prime-logistics-v1.1\docs\maquettes\site-vitrine\` | **SOURCE, lecture seule.** Maquettes, images, captures et ce prompt |
| `C:\laragon\www\prime-logistics-site\` | **CIBLE, à créer.** Le site. Tout ce que tu écris va ici |

- Ne modifie, ne déplace et ne supprime **rien** dans `prime-logistics-v1.1`. C'est l'application en production. Tu y lis seulement le dossier SOURCE.
- Si le dossier CIBLE existe déjà et n'est pas vide, arrête-toi et demande.
- Le site ne dépend pas de l'application : pas de fichier partagé, pas de base de données. Copie dans la CIBLE les images dont tu as besoin.
- `git init` dans la CIBLE, un commit par lot, **aucun push**.
- PHP natif 8.2 ou plus, CSS et JavaScript natifs. Pas de framework, de Composer, de npm, de React ni d'étape de compilation.
- Fais les 8 lots d'une traite. N'écris aucun test automatique : la phase de tests viendra avec un autre prompt. Le contrôle visuel du lot 8 est à faire.
- N'invente ni page, ni texte commercial, ni chiffre, ni avis client, ni logo de client. S'il manque une information, mets-la dans la liste « À fournir par Hamdi » du compte rendu.
- Commentaires et textes en français, sans tiret long. Espace insécable avant `?`, `!`, `:`, `;`, `€`, `%` et à l'intérieur des « guillemets ».

## 1. Lire les maquettes

```
site-vitrine/
  accueil/   Main (page d'accueil), Bureau (ordinateur + téléphone), Phone (téléphone du chauffeur), Essai (bouton fixe), images/, support.js
  pages/     LeBureau, Optimisation, Chauffeur, Preuves, Tarifs, Aide,
             Desk (grand bureau), Telephone (tournée à faire), Livraison (livraison A B C D), Essai, images/, support.js
  captures/  14 images de pages entières, ordinateur (1440 px) et téléphone (390 px)
```

**Pour les voir** : Laragon lancé, ouvre `http://localhost/prime-logistics-v1.1/docs/maquettes/site-vitrine/accueil/Main.dc.html` et `…/pages/LeBureau.dc.html`. Par une adresse http, jamais en double-cliquant. Si Laragon ne sert pas ce dossier : `php -S localhost:8099` depuis `site-vitrine`. Regarde chaque page à 1440 px et à 390 px, fais-la défiler et touche tout ce qui se touche **avant** de la coder. Si tu ne peux pas ouvrir un navigateur, pars des captures et du code.

**Format `.dc.html`** : c'est un format de maquette, pas du code à reprendre tel quel.
- `<x-dc>` contient le HTML ; `<helmet>` contient les polices et le CSS de la page.
- `{{nom}}` affiche une valeur, `<sc-for list="{{liste}}" as="x">` répète, `<sc-if value="{{condition}}">` affiche sous condition, `<dc-import name="Desk">` insère `Desk.dc.html`.
- `<script data-dc-script>` contient `class Component extends DCLogic`. `renderVals()` fournit les valeurs, `setState` redessine, `componentDidMount` démarre, `paint()` tourne au défilement, `stageAll()` déclare les animations d'apparition.
- **À reprendre** : textes, tailles, couleurs, espacements, courbes et durées d'animation, calculs (ville, tournées, prix, trafic), listes `FAQ`, `PLANS`, `FOOTER`.
- **À ne pas reprendre** : `support.js`, les balises `x-dc`, `sc-for`, `sc-if`, `dc-import`, la classe `DCLogic`, les liens entre fichiers `.dc.html`, et la partie `vh > 1500` ou `innerHeight > 1500` (affichage figé des planches).
- Les `style="…"` en ligne deviennent des classes CSS.

En cas de doute, l'ordre de priorité est : ce prompt, puis la maquette, puis la capture.

## 2. Pages et adresses

| Adresse | Maquette | Titre visible |
|---|---|---|
| `/` | `accueil/Main` | Toutes vos tournées, dans le bon ordre. |
| `/bureau` | `pages/LeBureau` | Toute la journée sur un écran. |
| `/optimisation` | `pages/Optimisation` | Posez vos arrêts. L'ordre suit. |
| `/chauffeur` | `pages/Chauffeur` | Une main suffit. |
| `/preuves` | `pages/Preuves` | Livré, montré, signé. |
| `/tarifs` | `pages/Tarifs` | Un prix par chauffeur. Le bureau est inclus. |
| `/aide` | `pages/Aide` | Une question ? Cherchez, ou écrivez-nous. |
| `/mentions-legales`, `/conditions-de-vente`, `/donnees-personnelles` | pas de maquette, voir lot 7 | |
| page 404 | pas de maquette | même style : « Cette page n'est pas sur la tournée. », lien vers l'accueil |

- Adresses sans `.php`, une seule adresse par page (redirection 301 pour `.php`, barre finale et `index.php`). Fonctionne à la racine d'un domaine **et** dans un sous-dossier Laragon : aucune adresse écrite en dur, une fonction `url()` partout.
- Menu commun : Le bureau, L'optimisation, Le chauffeur, Les preuves, Tarifs, Questions, puis « Se connecter » et « Essayer gratuitement ». Page active soulignée en rouge, `aria-current="page"`. Sur téléphone, les maquettes montrent seulement le logo et « Se connecter » : ajoute un bouton « Menu » discret qui ouvre ces liens en plein écran (Jost 300, fond blanc, fermeture par Échap, focus gardé dedans).
- Pied de page commun : les 5 colonnes de la maquette. « Démonstration », « Nous écrire », « Demandez un devis » et « Demander une place » ouvrent `/aide` avec la bonne demande déjà choisie : `/aide?sujet=demo|question|devis|fondateur#ecrire`.

## LOT 1 : Socle

```
prime-logistics-site/
  public/            seul dossier servi : index.php (routeur), .htaccess, robots.txt, favicon, assets/{css,js,img,fonts}
  src/               routeur, url(), échappement, envoi d'e-mail, limite d'envois
  pages/             un fichier PHP par page
  partials/          head, menu, pied de page, appel final, ligne d'appel, questions, bouton fixe
  donnees/           forfaits.php, questions.php, menu.php
  config/            config.example.php (commenté) ; config.php ignoré par git
  storage/           journaux et compteurs, hors du dossier public
  docs/              MISE-EN-LIGNE.md
  README.md
```

- Le HTML complet est produit par PHP : tous les textes, prix et questions sont dans la page **sans JavaScript**. Le JavaScript ajoute les démonstrations et les animations.
- `donnees/forfaits.php` est la **seule** source des prix et limites, utilisée par l'accueil et par `/tarifs` (lot 5).
- `config` : `site_url`, `indexable` (`false` par défaut), `app_url` (`https://logistics.primevisionsolutions.fr`), `essai_url` (`https://logistics.primevisionsolutions.fr/inscription`), `essai_ouvert` (`false` par défaut), `contact_email` (`contact@primevisionsolutions.fr`), bloc `mail` (SMTP), bloc `editeur` (mentions légales).
- `.htaccess` : tout vers `index.php` sauf les fichiers, compression, cache d'un an pour `assets/` avec numéro de version dans l'adresse, HTTPS forcé hors local.
- En-têtes : CSP sans script ni style en ligne (`script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; frame-ancestors 'none'`), `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`. Une valeur dynamique passe par `element.style` ou une variable CSS posée en JavaScript, jamais par un attribut `style` dans le HTML.
- **Aucun appel à un autre site** : polices hébergées sur place, ni statistiques, ni carte externe, ni cookie. Donc pas de bandeau cookies.

## LOT 2 : Design commun

**Couleurs**, et rien d'autre hors captures : blanc `#FFFFFF`, gris perle `#F3F4F6`, noir `#141414`, rouge `#E5202E`, rouge pour texte `#B8141F`, rouge sur fond noir `#FF4B57`, gris `#4A4F55`, `#6B7178`, `#8E949B`, `#C3C8CE`, `#DADDE2`, `#DFE2E6`. Le rouge sert à l'action et à l'élément actif. Le ciel de la page chauffeur est la seule exception.

**Polices** : Jost 300 et 400 (titres, heures, prix), Hanken Grotesk 400, 500 et 600 (texte). Fichiers `woff2` dans `assets/fonts/` avec leur licence, `font-display: swap`, préchargement des deux principales. Texte jamais sous 16 px, sauf dans les écrans d'application reproduits.

**Éléments communs**
- Largeur 1240 px, marges 24 px, bascule téléphone à 899 px.
- Boutons arrondis de 54 px de haut : rouge, noir ou contour noir.
- Appel final : grand panneau gris perle, rayon 44 px.
- Pied de page en forme de tournée : la route se noircit au défilement, les 5 arrêts passent au rouge, le camion arrive **au bout** quand la page est tout en bas.
- Ligne d'appel : filet noir, phrase à gauche, bouton « Essayer gratuitement » à droite.

**Appel à l'essai : un seul libellé partout, « Essayer gratuitement ».**
- Bouton fixe en bas de l'écran sur toutes les pages (`Essai.dc.html`). Ordinateur : capsule blanche, « 14 jours, sans carte bancaire » et bouton rouge. Téléphone : bouton pleine largeur, avec `env(safe-area-inset-bottom)`.
- Il s'efface devant l'appel final et le pied de page, le grand bouton de l'accueil, les boutons « Choisir » de `/tarifs`, et pendant la saisie dans un champ sur téléphone. Caché, il n'est plus atteignable au clavier (`inert`). Il ne couvre jamais l'élément qui a le focus.
- Si `essai_ouvert` vaut `true`, tous ces boutons mènent à `essai_url`, et « Choisir … » ajoute `?forfait=essentiel`, `pro` ou `frais`.
- Si `essai_ouvert` vaut `false`, ils mènent à `/aide?sujet=essai#ecrire`. La demande « Commencer l'essai » s'ajoute alors aux choix du formulaire, avec la phrase « Je voudrais commencer l'essai gratuit. ».

## LOT 3 : Moteur d'animation

Un petit fichier commun `assets/js/base.js`, puis un fichier par page, en modules avec `defer`.
- Une seule boucle `requestAnimationFrame`, réveillée par le défilement et le redimensionnement, arrêtée quand rien ne bouge. Lis les mesures d'abord, écris ensuite.
- Apparitions : reprends la fonction `scene(déclencheur, seuil, animations)` des maquettes avec l'API Web Animations. Chaque scène joue une fois. Titres dévoilés de bas en haut (950 ms, `cubic-bezier(.16,1,.3,1)`), tracés dessinés, chiffres qui défilent.
- Seulement `transform`, `opacity`, `clip-path` et `stroke-dashoffset`. 60 images par seconde sur un téléphone moyen.
- **`prefers-reduced-motion`** : aucune animation, tout est visible dans son état final.
- Sans JavaScript, ou en cas d'erreur, tout reste visible. N'utilise jamais `opacity: 0` dans le CSS en attendant un script.
- Une démonstration lourde démarre quand elle approche de l'écran et se met en pause quand elle en sort.
- Piège déjà rencontré : après un changement d'état, l'animation doit se rejouer. Garde l'état précédent toi-même.

## LOT 4 : Accueil

Sections dans l'ordre de `accueil/Main` : accueil et carte, le bureau, l'optimisation, la matinée du chauffeur, sans réseau, autres fonctions, tarifs, questions, appel final.
- **Accueil** : menu sur une bande blanche, la carte commence en dessous et **ne le recouvre jamais**. Cinq tournées se tracent, des camions roulent.
- **Le bureau** (`Bureau.dc.html`) : ordinateur et téléphone montrent le même écran. 5 boutons visiblement cliquables, changement toutes les 6 s, pause au survol, arrêt au clic. Ordinateur : effet génie de macOS sur un `canvas` (fenêtre aspirée dans son icône du Dock). Il utilise les images `-fond`, qui sont les mêmes écrans sans fenêtre. Téléphone : passage d'application façon iPhone et Dynamic Island.
- **L'optimisation** : le tracé en désordre devient une boucle au défilement.
- **La matinée** (`Phone.dc.html`) : 05:00, 05:02, 05:53, 06:09, 10:51. Téléphone fixe, écran qui change comme sur iPhone, ciel qui s'éclaircit, retour en arrière quand on remonte. Sur téléphone, un écran par étape.
- **Tarifs** : curseur de 2 à 20 chauffeurs, mensuel ou annuel, tableau à déplier.
- Le texte de l'essai est celui de cette copie de la maquette : **les fonctions d'Essentiel seulement**.

## LOT 5 : Le bureau, L'optimisation, Le chauffeur, Les preuves

Reprends chaque section, dans l'ordre, avec ses textes et sa démonstration.

**`/bureau`** (`LeBureau`, `Desk`) : Dock cliquable et 6 fenêtres avec effet génie ; une souris en ouvre 5 une seule fois, tant que le visiteur ne clique pas. Répartition de 52 livraisons calculée selon le nombre de chauffeurs (2 à 6). Planning et liste « À régler ». Barre d'état parcourue par un cadre rouge. Arrêt déplacé vers une autre tournée, avec Annuler. Fiche de preuve qui se remplit. Statistiques qui se dessinent.

**`/optimisation`** : carte à toucher, 14 arrêts au maximum, ordre et heure de retour recalculés. Trois camions sur la même horloge. Ligne de temps de 4 h à 9 h. Téléphone fixe avec cinq explications. Liste à réordonner **à la souris, au doigt et au clavier**. Durée apprise au troisième passage. Garde les calculs de la maquette et la mention « Ville et vitesses d'exemple ».

**`/chauffeur`** (`Telephone`) : tournée de 5 arrêts à faire vraiment sur le téléphone (Démarrer, Y aller, Arrivé, Terminé ou Échec avec motif, Annuler, retour). Grande horloge et ciel. Notification puis calendrier. Interrupteur réseau et file d'envoi. Curseur de partage de position. Installation en trois gestes, iPhone et Android.

**`/preuves`** (`Livraison`) : livraison A, B, C, D à faire sur le téléphone, preuve qui s'écrit à côté, signature dessinée au doigt puis verrouillage. Curseur avant et après de la vitrine. Chargement avec une cagette manquante. Étapes à activer. Garde les mentions « Pro » et « Frais & Magasins ».

## LOT 6 : Tarifs, Questions et contact

### 6.1 `/tarifs`
Prix et limites dans `donnees/forfaits.php` :

| | Essentiel | Pro | Frais & Magasins |
|---|---|---|---|
| Mensuel HT par chauffeur | 39 € | 55 € | 69 € |
| Annuel, −10 %, par mois | 35,10 € | 49,50 € | 62,10 € |
| 10 premiers clients, −20 %, 12 mois | 31,20 € | 44 € | 55,20 € |
| Arrêts par tournée | 25 | 50 | 50 |
| Points de livraison | 500 | 2 000 | illimités |
| Historique | 6 mois | 12 mois | 24 mois |
| Comptes bureau | illimités | illimités | illimités |

- De 2 à 20 chauffeurs, au-delà sur devis. TVA 20 %. L'annuel se paie en une fois pour 12 mois. Calcule en centimes, affiche à la française (`12 830,40 €`).
- Contrôle : 6 chauffeurs en Pro, mensuel = 330 € HT, 396 € TTC, 2,50 € par chauffeur et par jour travaillé (22 jours). 18 chauffeurs en Pro, annuel = 10 692 € HT, 12 830,40 € TTC, économie de 1 188 € HT.
- Trois panneaux (gris, noir, gris), une scène dessinée par forfait, rejouée au survol. Tableau complet, bouton « Seulement les différences », un forfait à la fois sur téléphone.
- Essai : 14 jours, sans carte, fonctions d'Essentiel, trafic estimé, 3 chauffeurs, 2 comptes bureau, 30 tournées, 20 arrêts par tournée, 200 points. Rappels les jours 10 et 13, consultation seule au jour 15, effacement au jour 45.

### 6.2 `/aide`
- Recherche dans les 29 questions : accents ignorés, mots-clés prévus, mots trouvés soulignés. Le camion avance sur la route et le point rouge s'allume quand une réponse existe. Sans réponse, la question est recopiée dans le message.
- Un trait rouge suit le thème lu. Questions dans `donnees/questions.php`, lisibles sans JavaScript.
- `?sujet=` choisit la demande et fait défiler jusqu'au formulaire.

### 6.3 Envoi du formulaire
- Adresse `POST /contact`. Avec JavaScript : la lettre glisse dans l'enveloppe **seulement après** la réponse positive du serveur. Sans JavaScript : envoi classique et page de confirmation.
- En cas d'échec, rien n'est perdu : le texte reste, avec « Votre lettre n'est pas partie. Réessayez, ou écrivez à contact@primevisionsolutions.fr. »
- Contrôle côté serveur : nom, entreprise, e-mail obligatoires ; téléphone facultatif ; message obligatoire pour une question, 1 200 caractères au plus ; chauffeurs de 1 à 200.
- Envoi par SMTP authentifié avec un petit client natif : expéditeur du domaine, `Reply-To` du visiteur, retours à la ligne interdits dans les en-têtes, texte simple. Sans SMTP configuré : fichier dans `storage/mails/` en local, erreur claire en production.
- Protection : jeton CSRF, champ piège, temps minimum de 3 s, 5 envois par heure et par adresse IP (IP hachée, compteurs effacés après 24 h). Pas de CAPTCHA.
- Aucun message n'est conservé sur le site, et aucun contenu ne va dans les journaux.

## LOT 7 : Pages légales, référencement, performance

### 7.1 Pages légales
Une colonne de 720 px, titre Jost 300, sommaire à gauche sur ordinateur, date de mise à jour. Aucune animation sauf le titre. Le bouton fixe y est absent.
- **Mentions légales** : PRIME VISION SOLUTIONS, SASU, 25 rue de Ponthieu, 75008 Paris, SIRET 13049357000019, TVA FR71130493570, 01 88 31 89 12, contact@primevisionsolutions.fr. Hébergeur : IONOS SARL, 7 place de la Gare, 57200 Sarreguemines, 09 70 80 89 11. **Manquent** : capital, RCS et ville, directeur de la publication.
- **Conditions de vente** et **données personnelles** : prépare la structure et les titres (vente : objet, essai, prix, paiement, durée et arrêt, données, responsabilité, droit applicable ; données : responsable, formulaire de contact, application, positions des chauffeurs, photos et signatures, sous-traitants, durées, droits, CNIL). **N'écris pas le texte juridique.**
- Chaque information absente vient de `config` et s'affiche `[À COMPLÉTER]`.
- **Sécurité** : tant qu'il reste un `[À COMPLÉTER]`, le site garde `noindex` même si `indexable` vaut `true`, et `php outils/verifier.php` renvoie une erreur.

### 7.2 Référencement
- `title` (60 caractères au plus) et description (155 au plus) propres à chaque page, un seul `h1`, `canonical`, Open Graph avec une image 1200 × 630 par page, faite depuis les visuels existants.
- Données structurées JSON-LD : `Organization`, `SoftwareApplication` avec les 3 offres lues dans `forfaits.php`, `BreadcrumbList`. Aucune note ni avis. Autorise ces blocs dans la CSP par leur empreinte.
- `sitemap.xml` et `robots.txt` générés. `indexable = false` : `noindex` partout.

### 7.3 Performance et accessibilité
- Images en WebP, `width`, `height`, `srcset` pour les grandes captures, `loading="lazy"` sous la première vue, visuel principal prioritaire. Les images `-fond` se chargent seulement quand l'effet génie va servir.
- Objectifs sur mobile : LCP sous 2,5 s, CLS sous 0,05, INP sous 200 ms, moins de 900 Ko au premier affichage, JavaScript sous 120 Ko par page une fois compressé.
- WCAG 2.2 AA : tout au clavier, focus visible, contrastes, zones tactiles de 44 px, `alt` utiles, démonstrations décrites, `aria-live` sur les résultats, champs avec libellé visible et erreur reliée.

## LOT 8 : Contrôle et mise en ligne

1. Compare **chaque page** à sa maquette, à 1440 px et 390 px, puis vérifie 768, 1024 et 1366 × 768. Corrige les écarts de taille, d'espace, de couleur et de texte.
2. Aucun défilement horizontal, aucune erreur dans la console, aucun appel vers un autre domaine.
3. Essaie toutes les démonstrations à la souris, au doigt et au clavier, puis avec « réduire les animations », puis sans JavaScript.
4. Vérifie le formulaire : envoi correct, champs vides, SMTP absent, double envoi, limite atteinte.
5. `outils/verifier.php` : config, dossiers accessibles en écriture, liens internes, textes `[À COMPLÉTER]`, noms d'enseignes interdits (Franprix, Monoprix, Monop', Carrefour, Intermarché, Auchan, G20, Biocoop, Paul en tant que boulangerie).
6. `docs/MISE-EN-LIGNE.md` : domaine IONOS pointé sur `public/`, solution si le domaine ne peut viser que la racine, `config.php`, SMTP, HTTPS, passage de `indexable` puis de `essai_ouvert` à `true`.

**À vérifier avec Hamdi avant l'ouverture** (écris cette liste dans `MISE-EN-LIGNE.md`) :
- L'inscription en ligne et le paiement (V1.7) fonctionnent. Avant cela, `essai_ouvert` reste à `false`.
- La lettre de voiture et le déplacement d'un arrêt vers une autre tournée (V1.6) sont en production.
- La durée apprise dès 3 passages et la marge apprise dès 5 tournées sont actives dans l'application.
- Les positions sont bien effacées après 12 mois, et Prime Logistics n'a pas accès aux tournées de ses clients.
- Les noms d'enseignes fictives sont disponibles.
- Les textes légaux sont relus par un professionnel.

## Compte rendu attendu

Par lot : fait ou non fait, fichiers, commit. Puis : écarts restants avec les maquettes, poids et temps de chargement mesurés par page, liste « À fournir par Hamdi », points non terminés dits clairement. N'annonce comme vérifié que ce que tu as vraiment ouvert et essayé.
