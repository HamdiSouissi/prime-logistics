# Direction artistique — Épure

## Mots-clés

**Net, tendu, utilitaire.** Une interface d'outil de terrain : aucune décoration superflue, une seule couleur vive, information immédiate.

## Références réelles

- **Linjam** et **Wegfind** : cartes claires, typographie compacte, hiérarchie sans artifice.
- **Linear** (application mobile) : noir et blanc, une seule couleur d'accent, micro-interactions rapides.

> La direction validée « Épure » (section 8.1 du cahier) prime sur les règles générales de rayon faible : les rayons prescrits (28 px pour la feuille, 18 px pour les boutons) sont conservés tels quels.

## Palette

`--color-ink #0A0A0A`, `--color-muted #6B6B6B`, `--color-bg-map #F1F1EF`, `--color-surface #FFFFFF`, `--color-subtle #F6F6F5`, `--color-chip #F4F4F3`, `--color-border #EFEFEF`, `--color-border-strong #E2E2E2`, `--color-accent #FF4F00`, `--color-on-accent #0A0A0A`, `--color-accent-soft #FFF0E8`, `--color-accent-text #B33800`, `--color-success #12805C`, `--color-warning-bg #FFF3D6`, `--color-warning-text #8A5300`, `--color-danger #C2312B`.

Règle 60/30/10 : blanc et gris clairs (60), noir (30), orange (10) réservé aux arrêts, au tracé, au focus et au badge « Optimisée ».

## Typographie

Geist auto-hébergée, variable 400–800 (latin + latin-ext), repli `system-ui, sans-serif`. Chiffres clés 22 px / 800 ; titres 21–22 px / 700 ; corps 15 px / 400–500 ; secondaire 12–13 px. Aucun texte sous 12 px.

## Espacements et formes

Grille 4/8 px, marges latérales 20 px. Rayons : feuille 28 px, bouton principal et cartes 18 px, blocs d'info 14–16 px, boutons secondaires 12 px, pastilles 999 px. Cibles tactiles ≥ 44 × 44 px ; bouton principal 58 px. Ombres uniquement sur les éléments flottants au-dessus de la carte.

Marqueurs : dépôt carré 40 px / rayon 13 px / fond noir / icône maison blanche / bordure blanche 3 px ; arrêt rond 30 px / fond orange / numéro noir 800 / bordure blanche 3 px. Tracé : halo blanc 11 px + ligne orange 5 px.

## Animations

150–250 ms, `cubic-bezier(0.22, 1, 0.36, 1)`, uniquement `transform` et `opacity`. `prefers-reduced-motion: reduce` désactive les transitions.

## Règle des 3 clics

Accueil → « + Ajouter » → saisie/choix → retour accueil ; Accueil → « Planifier ma tournée » → tournée. Aucune destination à plus de 2 clics.

## Effet « wow » (un seul)

Le tracé orange se dessine sur la carte lors de l'affichage de la tournée (`stroke-dasharray`/`dashoffset`, 400 ms), avec le halo blanc posé dessous. Aucun autre effet décoratif.
