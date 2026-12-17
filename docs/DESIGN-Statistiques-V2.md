# Prime Logistics — Page Statistiques (V1.5)

*Validée par Hamdi le 17/12/2026 (proposition « V2 »). Maquette : https://claude.ai/artifact/XjJrpnxcouyu2eFnN3syDi (artboards « V2 · ordinateur » et « V2 · mobile »). Copie HTML dans le dépôt : `docs/maquettes/statistiques/`. Les chiffres de la maquette sont des exemples.*

## Ordinateur (1440 × 900)
- Fenêtre Liquid Glass 1360 × 768, à 40 px de la gauche et 44 px du haut, rayon 24 px, carte en fond, barre de menus en haut, Dock en bas (Statistiques actif).
- **Barre latérale** 214 px, verre blanc 40 % : titre « Statistiques », 6 sections (icône au trait 17 px + libellé, 38 px de haut, choix en lentille blanche) ; en bas, carte « Période analysée » (dates, nombre de tournées et de chauffeurs).
- **Barre d'outils** 56 px : 7 jours · 30 jours (défaut) · 3 mois · Année ; « Toutes les tournées ▾ » ; « Tous les chauffeurs ▾ » ; à droite « Exporter » (noir), filet, puis les boutons de fenêtre.
- **Boutons de fenêtre à droite** : réduire (jaune `#FEBC2E`, −), agrandir (vert `#28C840`, +), fermer (rouge `#FF5F57`, ×, au bord), 18 px, symboles toujours visibles.
- Contenu défilant, padding 14 px, écarts 12 px, cartes blanches 78 %, rayon 18 px.

## Sections
1. **Vue d'ensemble**
   - 6 chiffres avec mini-courbe et évolution (vert = mieux, rouge = moins bien) : Livraisons, À l'heure, Écart de fin, Taux d'échec, Périmés, Km / livraison.
   - Ponctualité jour par jour (courbe `#0E8F9C`, ligne d'objectif 95 %, pire jour entouré en rouge) | Où passe la journée (anneau : Sur place, Conduite, Chargement, Pause).
   - Retards par jour et par heure (grille de chaleur rouge) | Échecs par motif (barres) | Recommandation du jour (carte noire `#17181B`, « Rééquilibrer » / « Ignorer »).
2. **Tournées** : tableau Tournée, Passages, Points, Durée moy., Conduite, Sur place, Km, À l'heure, Écart de fin ; barres « Km par tournée » et « Chargement au dépôt » (prévu 30 min).
3. **Chauffeurs** : tableau Chauffeur, Tournées, Livraisons, À l'heure, Sur place, Départ moy., Km, Échecs, Écarts BL ; barres « Livraisons par heure travaillée » et « Étapes complètes du premier coup » (photos + signature).
4. **Magasins** : tableau Magasin (n° + nom), Enseigne, Passages, Sur place, Arrivée moy., Cagettes, Périmés, Écarts BL, Échecs ; barres « Temps sur place par enseigne » et « Périmés par enseigne ».
5. **Produits & périmés** : tableau Produit, Livrés, Périmés, Taux, Manquants, Refus magasin, Conseil ; barres « Pourquoi les BL sont modifiés » et « Périmés retirés par semaine ».
6. **Recommandations** : grille 2 colonnes de cartes (titre ✦, constat, « Gain estimé : … », bouton d'action noir + « Ignorer ») ; mention « Rédigées par l'IA à partir de chiffres agrégés. 4 semaines d'historique minimum. »

Valeurs en alerte : texte `#A61B15`, graisse 600.

## Mobile (390 × 844)
- Fenêtre de verre (10 px des côtés, 54 px du haut, 100 px du bas), Dock en bas.
- Titre « Statistiques » + boutons réduire / agrandir / fermer à droite (26 px).
- Onglets en pastilles (choix en noir) : Résumé · Tournées · Chauffeurs · Magasins (rangée défilable, les autres sections à la suite).
- Résumé défilant : 4 chiffres en grille 2 × 2 (Livraisons, À l'heure, Échecs, Périmés), Recommandation du jour, Où passe la journée, Retards par jour et par heure, Échecs par motif.
- Seul le Résumé est maquetté ; les autres sections reprennent les mêmes données que sur ordinateur, les tableaux en listes de cartes.

## Règles
- Données réelles uniquement (tournées, arrêts, V1.4 : livraisons, lignes BL, périmés, chargements), filtrées par entreprise, la période, la tournée et le chauffeur choisis.
- Agrégats calculés en SQL/PHP ; l'IA ne reçoit que des chiffres agrégés.
- Donnée absente : état vide, jamais de chiffre inventé. Moins de 4 semaines d'historique : pas de recommandations, message d'attente.
- Accès : administrateur et dispatcher.
