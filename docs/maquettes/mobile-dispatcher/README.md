# Maquette validée — admin et dispatcher sur mobile (Liquid Glass)

Source : canevas validé le 03/12/2026 (https://claude.ai/artifact/3x1VvwPtWFE1ZDP3bE9vk5), exporté tel quel.
Spécification écrite : `docs/DESIGN-Mobile-Dispatcher-LiquidGlass.md`.

**Ces fichiers sont la référence absolue.** Chaque `.html` s'ouvre directement dans Chrome (390 × 844) ;
`png/` contient le rendu de référence de chaque écran à 390 × 844.
Le CSS commun est dans le bloc `<helmet><style>` de chaque fichier (identique d'un écran à l'autre) ;
le reste est en styles en ligne : tailles, couleurs, marges, rayons, ombres, SVG des icônes.

| Fichier | Écran de l'appli |
|---|---|
| Connexion.html | Connexion (commune aux 3 rôles) |
| Planning.html | Planning · jour |
| Affecter.html | Feuille « Affecter une tournée » |
| SuiviDirect.html | En direct |
| SuiviDetail.html | Détail d'une tournée en cours |
| TourneesTypes.html | Tournées types |
| TourneeType.html | Tournée type · détail |
| Equipe.html | Équipe |
| Utilisateur.html | Fiche utilisateur (admin) |
| Reglages.html | Réglages |
| Statistiques.html | Statistiques (contenu en V1.4) |

Pas de maquette pour **Points** et **Importer** : ils se construisent avec les mêmes composants
(fenêtre `.win`, barre `.tb`, cartes `.gc`, lignes `.row`, légendes `.cap`, pilules `.pill`).

Captures de l'appli AVANT la refonte : `docs/captures/avant-refonte/` (mobile 390 × 844 et ordinateur 1440 × 900).
Données de démonstration proches de la maquette : `php tests/support/seed-maquette.php <base_de_test>`.
