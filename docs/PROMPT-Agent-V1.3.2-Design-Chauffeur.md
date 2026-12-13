Nouvelle mission sur Prime Logistics, dossier C:\laragon\www\prime-logistics-v1.1.

# MISSION — V1.3.2 « Design chauffeur Liquid Glass »

Donner à l'application du CHAUFFEUR (téléphone) la même matière que la version admin/dispatcher : style macOS « Liquid Glass » (carte plein écran, fenêtre de verre, Dock en verre). Le design « D · Clarté iOS » est REMPLACÉ pour l'apparence côté chauffeur. Le FONCTIONNEMENT ne change pas : mêmes écrans, mêmes données, mêmes règles (prédiction, échec, domicile, réorganiser, pause, scan, synchronisation). Seule l'apparence change, plus le nouvel écran Calendrier.

# RÈGLES STRICTES

- Développement uniquement : aucun fichier de test créé, modifié ou exécuté, pas de Playwright, pas de serveur, pas de navigateur. Tu peux lancer seulement `php -l`, `node --check` et git (php : C:\laragon\bin\php\<version>\php.exe si besoin).
- Tu ne pousses JAMAIS sur GitHub. Un commit local par lot : « V1.3.2 — Lot N : … ».
- Ne lis, n'affiche et ne modifie jamais config/config.php.
- Aucune bibliothèque ajoutée. Pas de nouveau framework CSS.
- Ne touche PAS à l'interface admin/dispatcher (#bureau-root, Dock bureau, fenêtres bureau, Répartition), ni à « Voir en tant que » (voir-en-tant-que.js, bouton « Revenir » en haut de l'écran, lecture seule), ni au serveur (sauf si un écran a besoin d'une donnée déjà présente en base : alors une action en LECTURE seule, filtrée par entreprise_id, requête préparée PDO, déclarée dans Roles.php).
- Réutilise l'existant : composants et classes Liquid Glass de liquid-glass.css (.win, .tb, .lg, cartes, pilules, lentille, Dock), animations de lg-animations.js (Échelle, Génie, notifications), système de fenêtres de lg-windows.js (pastilles réduire / agrandir / fermer). Pas de système parallèle.
- Économise le contexte : recherche ciblée, lecture et modification par plages de lignes.
- Animations : transform et opacity, courbe cubic-bezier(.32, .72, 0, 1), `prefers-reduced-motion` respecté (fondu simple).
- Textes en français, boutons qui commencent par un verbe, accessibilité (aria-label, focus visible, zones tactiles ≥ 44 px).
- En cas de doute : choisis le plus simple, note-le dans le compte rendu et continue.
- IMPORTANT : vérifie à la main que chaque nom importé (`import { x } from '…'`) est bien exporté par le module cible. `node --check` ne le détecte pas et une erreur d'import rend TOUTE l'application blanche.

# 0. DÉMARRAGE

1. `git status` doit être propre sur la branche v1.3.1. Sinon ARRÊTE-TOI et liste les fichiers modifiés (Hamdi doit d'abord commiter les correctifs V1.3.1).
2. `git checkout -b v1.3.2`.
3. Repère : les écrans chauffeur (public/assets/js/screens : home, tour, live, failure, summary, history, settings, add, addpoint), app.js (rendu, en-tête #app-header, capsule « island »), ui/island.js (notifications), ui/sheet.js (panneau du bas Clarté), map.js (marqueurs et tracés), install.js (installation PWA), liquid-glass.css / clarte.css / screens.css, lg-windows.js (pastilles, réduite / agrandie / fermée), la version du cache PWA (sw.js VERSION et ASSET_VERSION, index.php $assetVersion) et SHELL_ASSETS.
4. Crée docs/DESIGN-Chauffeur-LiquidGlass.md avec le texte de la section « SPÉCIFICATION » ci-dessous (c'est la référence ; les maquettes ne te sont pas lisibles).
5. Fais un plan court, puis enchaîne sans attendre. Après chaque lot : relis ton diff, `php -l` / `node --check`, vérification des imports, commit.

# SPÉCIFICATION (validée le 05/12/2026, écran de référence 390 × 844)

## 1. Éléments communs (repris du dispatcher)
- Fond : carte plein écran. La tournée du chauffeur est tracée à la couleur de sa tournée type (T1 #D11F2B, T2 #0A84FF, T3 #248A3D, T4 #C77700, T5 #8E5CF5). Dépôt : rond noir #1C1C1E + maison blanche, bordure blanche 3 px. Arrêts à faire : rond couleur de la tournée, numéro blanc ; prochain arrêt plus grand + halo 16 % ; livrés : gris #B9B9BE + coche ; à venir en tournée : rond blanc bordé de noir. En tournée : fait en plein (atténué), tronçon en cours plus épais, reste en pointillés. Camion du chauffeur : rond couleur + initiales.
- Fenêtre .win : left/right 8 px, bottom 109 px (au-dessus du Dock), rayon 24, fond linear-gradient(160deg, rgba(248,248,250,.62), rgba(240,240,245,.5)), blur(30px) saturate(200%), liseré inset 0 1px 1px rgba(255,255,255,.9) + ombre 0 24px 60px rgba(0,0,0,.2). Hauteur selon l'écran : top 300 px (Tournée, Tournée en cours), 250 px (Fin de tournée), 54 px (Calendrier, Réglages). Le contenu défile À L'INTÉRIEUR de la fenêtre ; boutons du bas fixés (.foot, padding 8px 12px 12px). Elle remplace le panneau du bas de Clarté (ui/sheet.js) côté chauffeur.
- Barre de titre .tb : 46 px, titre 17 px 700 à gauche, filet .5px rgba(0,0,0,.08). À droite : l'information de l'écran (date en rouge #C2312B, compteur « ● 0:51:24 · 2/12 », « ‹ Sem. 49 › »…) PUIS les boutons de fenêtre (§3).
- Verre .lg, cartes (rgba(255,255,255,.5), rayon 14, séparateurs .5px rgba(0,0,0,.1)), légendes 12 px 600 #545458 en majuscules, pilules 44 px (principal noir rgba(10,10,10,.9), secondaire verre rgba(255,255,255,.5)), lentille pour le choix actif : identiques au dispatcher.
- Cartes de chiffres : grille de 3 ou 4 cases dans une carte rgba(255,255,255,.5), libellé 12 px gris, valeur 18 px 700, chacun sur UNE seule ligne (la taille du texte s'adapte à la largeur, règle de Clarté conservée).
- Notifications : plus de capsule noire. Carte .lg en haut (left/right 10, top 12, rayon 24, padding 12) : icône carrée 38 px (rayon 10), « PRIME LOGISTICS · maintenant » 12 px, titre 14 px 600, détail 13 px, bouton en lentille (« Annuler »…). Même file d'attente et mêmes durées que Clarté. Pendant « Voir en tant que », la bande du haut (≤ 50 px) porte le bouton « Revenir » : décale alors la notification sous ce bouton (classe body.apercu-actif).
- Pastilles d'état : Optimisée #1E6B32 sur rgba(230,244,234,.9) ; trafic #7A4A00 sur rgba(255,246,229,.95) ; ligne en cours rgba(255,228,228,.55).

## 2. Dock chauffeur
Même Dock en verre que le dispatcher (rayon 30, 10 px des bords et du bas, padding 8px 10px 5px, icônes 50 px rayon 13,5 dans des cases de 66 px, nom 12 px 500 dessous, point noir 4 px sous l'écran ouvert, reflet + ombre), 4 icônes, SANS défilement, réparties sur la largeur :
1. Tournée — blanc #FFFFFF → #E7E9EE, camionnette noire + 2 points rouges.
2. Calendrier — #5AB0FF → #0A6CE0, calendrier blanc.
3. Installer — #8E8CF5 → #5856D6, flèche blanche qui descend dans un plateau. Disparaît quand l'appli est installée (mode standalone) : le Dock passe à 3 icônes. Ouvre l'installation existante (invite native sur Android, guide « Partager → Sur l'écran d'accueil » sur iPhone).
4. Réglages — #C7C7CC → #7C7C82, roue crantée.

## 3. Boutons de fenêtre et 3 états
- À droite de la barre de titre, dans l'ordre : réduire (jaune #FEBC2E, « − ») · agrandir (vert #28C840, deux flèches) · fermer (rouge #FF5F57, « × », tout au bord). Pastilles 14 px, liseré inset 0 0 0 .5px rgba(0,0,0,.2), symboles toujours visibles, zone tactile 28 × 44 px chacune, aria-label Réduire / Agrandir (« Taille normale » quand agrandie) / Fermer. Réutilise lg-windows.js (la version mobile admin/dispatcher y gère déjà réduite / agrandie / fermée) en l'étendant aux fenêtres chauffeur, sans casser le bureau.
- Réduite : la fenêtre descend au-dessus du Dock, hauteur ~112 px : barre de titre + une ligne essentielle (en tournée : numéro de l'arrêt, nom, « 8 min · 2,9 km · retard 4 min », pilule noire « Y aller » 38 px). La carte prend tout le reste. Jaune ou vert → taille normale.
- Agrandie : left/right 10 px, top 54 px, bottom 109 px ; le Dock reste visible ; la carte reste visible autour et à travers. Toute la liste visible. Vert → taille normale.
- Fermée : la fenêtre disparaît, la tournée continue (chrono, position, notifications). Le point reste sous « Tournée » dans le Dock ; une pastille .lg (52 px, rayon 26, au-dessus du Dock) « ● Tournée 1 · 2/12 · Boulangerie Paul dans 8 min » + « Ouvrir » en lentille rouvre la fenêtre. Toucher l'icône du Dock rouvre aussi.
- L'état choisi est retenu par écran sur le téléphone (localStorage protégé par try/catch). Animations : réduire = la fenêtre glisse vers le bas, fermer = Génie vers l'icône du Dock, fondu simple si prefers-reduced-motion.

## 4. Écrans
- Tournée (prête au départ) : carte avec le tracé de la tournée ; en haut pastille verre logo « Prime Logistics » à gauche, bouton verre « Recentrer » 44 px à droite. Fenêtre « Tournée » + date en rouge. Carte : pastille couleur + « Tournée 1 » + « Préparée par [dispatcher] · publiée hier 18:20 » (si la donnée n'existe pas : masquée, ne rien inventer) + badge « Optimisée » ; chiffres Départ (souligné, modifiable) · Arrêts · Distance · Fin prévue ; ligne « Entre 10:25 et 10:55 » + pastille trafic. « ORDRE DE PASSAGE · N ARRÊTS » : dépôt, 3 premiers arrêts (nom, type · créneau, « ~HH:MM »), « Voir les N autres arrêts ». Bas : « Ajouter » (verre, ajout/scan d'adresse) + « Démarrer la tournée » (noir, icône lecture). « ⇅ Réorganiser » garde sa place actuelle dans la liste.
- Tournée en cours : notification verre « Livraison n° 2 terminée · … · 05:51 » + « Annuler ». Fenêtre « Tournée 1 » + compteur. « PROCHAIN ARRÊT · 3 SUR 12 » rouge, nom 22 px 700, adresse · créneau, à droite temps (22 px) et distance. Chiffres Arrivée prévue · Fin prévue · En retard de (rouge) / En avance de (vert). 4 boutons 64 px rayon 16 sur une ligne : Y aller (noir), Arrivé, Terminé (coche verte), Échec (croix rouge) en verre. « Waze · Changer » + pastille « ↻ +6 min trafic · Recalculer ». « TOUS LES ARRÊTS · 2/12 » (livrés barrés + « Livrée HH:MM » vert, en cours rosé « En route », à venir « ~HH:MM »). « Fin de tournée » texte rouge sur pilule verre. Pause et fiche du point : conservées, restylées.
- Échec de livraison : carte assombrie rgba(0,0,0,.16), feuille .lg left/right 14, top 96, rayon 24, padding 16px 14px 14px : titre 20 px + bouton fermer rond 32 px, « Arrêt 3 · nom · adresse » ; « MOTIF » (Absent · Adresse introuvable · Accès impossible · Refusé · Autre, choix en gras + coche) ; « NOTE (FACULTATIF) » ; « Annuler » (verre) / « Enregistrer l'échec » (fond #C2312B, texte blanc) ; « Annulable pendant 5 secondes · le bureau est prévenu ».
- Fin de tournée : notification « Tournée enregistrée · Le bureau voit votre bilan ». Carte : trajet dépôt → domicile en pointillés noirs. Fenêtre « Tournée terminée » + « 05:02 → 10:51 ». Chiffres Temps total · Conduite · Sur place ; Livrées (vert) · Échecs (rouge) · Non visités ; « Fin réelle 10:51 · prévue 10:40 » + pastille « +11 min ». « RENTRER À LA MAISON » : icône maison sur carré noir, « Domicile » + adresse, durée 26 px, « 18,4 km · arrivée ~11:18 », « +4 min de trafic », « Plus tard » (verre) / « Y aller » (noir), « Départ du dépôt · trajet non compté dans la tournée ».
- Calendrier (remplace l'Historique et ajoute le planning publié par le bureau) : fenêtre « Calendrier » + « ‹ Sem. 49 › » (boutons verre 36 px). Bande Lun.–Sam. (aujourd'hui en rouge, jour choisi en rond noir, un point à la couleur de la tournée du jour). Chiffres Tournées · Livrées · À l'heure (x sur y). « CETTE SEMAINE » : une ligne par jour — jours passés « 05:01 → 10:47 · 12 livrées » + écart (« +7 min » rouge / « −6 min » vert / « À l'heure ») et « prévu HH:MM » ; repos « Repos » estompé ; aujourd'hui rosé + « Ouvrir » (noir) ; jours à venir « 10 points · départ 05:30 → ~10:20 » + « Prévue ». « HISTORIQUE » : « Toutes mes tournées » → calendrier mensuel actuel restylé. Données : historique existant (history.list / stockage local) + affectations publiées du chauffeur ; s'il manque une action pour lire SES affectations de la semaine, ajoute `planning.mine` (lecture seule, rôle chauffeur, uniquement ses propres affectations publiées, filtrée par entreprise_id).
- Réglages : profil (initiales sur rond couleur de la tournée habituelle, nom, « Chauffeur · e-mail ») ; « APPLICATION DE NAVIGATION » capsule .lg Waze | Plans | Google Maps (choix en lentille) ; « TOURNÉE » : Domicile · Durée moyenne d'un arrêt · Position partagée (« Seulement pendant une tournée démarrée ») ; « APPLICATION » : Actualiser l'application · À propos (« Version 1.3.2 ») ; « Se déconnecter » rouge ; pastille « Développé par Prime Vision Solutions · 2026 ».
- Ajouter / Scanner une adresse : feuille .lg comme Échec, bascule « Saisir | Scanner » en capsule avec lentille, contenu fonctionnel actuel restylé avec les composants ci-dessus.

# LOTS

- Lot 1 — Socle : classe body du mode chauffeur Liquid Glass, fenêtre .win chauffeur (remplace le panneau du bas), barre de titre, Dock chauffeur 4 icônes (Installer masqué en standalone), notifications en carte de verre, 3 états de fenêtre + pastille « fenêtre fermée ». Les écrans existants s'affichent dans la nouvelle fenêtre sans perte de fonction.
- Lot 2 — Tournée prête, Tournée en cours (y compris Réorganiser, Pause, fiche du point), Échec, Fin de tournée + retour maison, Ajouter / Scanner.
- Lot 3 — Calendrier (+ `planning.mine` si nécessaire), Réglages, marqueurs et tracés de carte à la couleur de la tournée.
- Lot 4 — Finitions : version 1.3.2, cache PWA +1 et nouveaux fichiers dans SHELL_ASSETS, docs/JOURNAL.md (section « V1.3.2 — Design chauffeur »), relecture complète de `git diff v1.3.1` (bureau, répartition, « Voir en tant que » et mode sans compte intacts).

# COMPTE RENDU FINAL (dans le chat)

Par lot : hash du commit, Fait / Partiel, fichiers touchés. Puis : les choix faits seul, la liste « À valider par Hamdi », les points à tester en priorité (dont : un admin en « Voir en tant que » chauffeur voit bien le nouveau design avec le bouton « Revenir », et toute action d'écriture y est refusée).
