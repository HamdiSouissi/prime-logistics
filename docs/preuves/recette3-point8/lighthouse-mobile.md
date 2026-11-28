# Recette n°3 — point 8 : Lighthouse Mobile / Performance (2026-11-28)

Outil : Lighthouse CLI 13.6.0, `--only-categories=performance --form-factor=mobile`,
Chrome headless, URL HTTPS du tunnel de recette. Les rapports JSON bruts restent dans le
répertoire temporaire de la machine de recette : ils contiennent dans `network-requests`
les URL des tuiles tierces avec leur clé, qui ne doit pas être versionnée. Seules les
mesures extraites sont archivées ici.

| Mesure | Avant correctif | Après correctif |
|---|---|---|
| Score Performance | 86 / 100 | 87 / 100 |
| LCP | 3,73 s (affiché 3,7 s) | 3,66 s (affiché 3,7 s) |
| TBT | 70 ms | 40 ms |
| CLS | 0 | 0 |
| Speed Index | 4,5 s | 4,3 s |

## Trois causes principales

1. **LCP tardif (3,7 s, note 0,57).** L'élément LCP est une tuile de fond de carte `@2x`
   créée par Leaflet après l'exécution du module principal. L'audit `lcp-discovery-insight`
   indique « requête non découvrable dans le document initial » et aucun
   `fetchpriority=high` : 569 ms de délai de découverte, puis 145 ms de transfert et
   64 ms de rendu.
2. **Feuilles de style bloquantes.** Sept fichiers CSS sont chargés dans le `<head>` ;
   `screens.css` à lui seul pèse 150 ms de blocage dans `render-blocking-insight`, et le total
   des ressources bloquantes avoisine 16 Kio.
3. **Durée de cache des statiques.** Le serveur PHP utilisé pour le tunnel ne renvoie pas
   d'en-tête `Cache-Control` sur les fichiers statiques (159 Kio économisables selon
   `cache-insight`). En production, `public/.htaccess` pose déjà
   `public, max-age=31536000, immutable` pour CSS, JS, polices et images.

## Correctif simple appliqué

`public/index.php` émet désormais un `<link rel="preconnect" ... crossorigin>` vers les
hôtes de tuiles déduits de `map.tiles_url` (quatre sous-domaines si le modèle contient
`{s}`, sinon l'hôte unique). La clé API n'est pas incluse dans ces liens : seul le nom
d'hôte est rendu public, comme c'était déjà le cas dans `data-tiles-url`.

Effet mesuré : score 86 → 87, LCP 3 728 → 3 661 ms, TBT 70 → 40 ms, Speed Index 4,5 → 4,3 s.
CLS reste nul. Aucune régression fonctionnelle : 78 assertions PHP vertes après la modification.

## Limite assumée

Le score reste sous 90. Les deux autres causes demandent des changements structurants
(regroupement ou inlining du CSS critique, génération serveur d'une URL de tuile à
précharger) ou dépendent du serveur de production ; elles ne sont pas appliquées pendant
la recette afin de ne pas modifier le rendu validé à l'étape précédente.
