# Prime Logistics (V1.1 → V1.3) — règles de l'agent (toujours actives)

## Projet
PWA de tournées de livraison. PHP 8.3 natif + MySQL/PDO + JS natif (modules ES) + Leaflet. Aucun framework, ni Composer, ni bundler. 3 rôles : chauffeur (design mobile « Clarté iOS »), admin et dispatcher (design « Liquid Glass » façon macOS). Windows + Laragon, PowerShell. Branche de travail actuelle : `v1.7.1`.

## Carte (ne pas re-explorer le dépôt à chaque tâche)
- `public/index.php` coquille + CSP · `public/sw.js` service worker (`SHELL_ASSETS`) · `public/api/index.php` (garde + routeur) + `src/Api/` (routes par domaine, `Metier/` = API métier) API JSON
- `src/` services PHP · `database/` migrations MySQL
- Chauffeur : `public/assets/js/screens/*.js`, `public/assets/css/clarte.css`, `screens.css`, `components.css`
- Bureau (admin/dispatcher) : `public/assets/js/screens/bureau.js`, `liquid-glass.js`, `live-direct.js`, `planning.js`, `equipe.js`, `tourtypes.js`, `public/assets/css/liquid-glass.css`
- Maquettes bureau (référence absolue) : `docs/maquettes/mobile-dispatcher/*.html` + `png/`
- Plan de la refonte design : `docs/REFONTE-DESIGN-V1.3.md` (lire seulement la section du lot en cours)
- Tests : lire seulement les 10 premières lignes de `docs/TESTS.md` pour les commandes.
- `config/config.php` = clés API et base : NE JAMAIS lire, afficher ni modifier.

## Économie de tokens (obligatoire)
1. Chercher avant de lire : `rg -n "motif" public src` puis lire uniquement les lignes utiles, jamais un fichier entier de plus de 300 lignes (sauf un fichier de maquette `.html` de l'écran en cours, qui se lit en entier).
2. Ne jamais ouvrir : `node_modules/`, `public/assets/vendor/`, `storage/`, `docs/preuves/`, `docs/captures/avant-refonte/`, `tests/output/`, `.zip`, `.log`.
3. `docs/JOURNAL.md` (> 180 Ko), `docs/ETAT_PROJET.md`, `docs/SPEC-*.md` : ne jamais les lire en entier ; `rg` pour retrouver une info ; ajout au journal avec `Add-Content`, sans lire.
4. Modifier par remplacements ciblés, jamais en réécrivant un fichier complet.
5. Ne pas relire un fichier qu'on vient de modifier : vérifier avec `/pl-verify`.
6. Petite tâche (< 3 fichiers) : exécuter directement, sans plan.
7. Réponses courtes, pas de recopie de code dans le chat. Compte rendu final : `/pl-rapport`.
8. Exploration large (> 5 fichiers) : déléguer à `pl-scout`. Relecture avant commit : `pl-reviewer`.
9. Navigateur intégré : seulement pour un contrôle visuel final ; préférer les scripts Playwright du dépôt (captures dans un fichier, pas d'enregistrement vidéo).

## Règles du projet
- Interface 100 % en français ; noms de code (JS) en anglais ; commentaires en français.
- PHP : `declare(strict_types=1)`, types partout ; SQL : requêtes préparées uniquement.
- JS : `textContent` pour toute donnée externe.
- Clés API uniquement côté serveur ; services externes gratuits et sans carte bancaire.
- Tout CSS/JS servi qui change = version +1 : `$assetVersion` dans `public/index.php` ET `ASSET_VERSION` dans `public/sw.js` (identiques) ; nouveau fichier ajouté à `SHELL_ASSETS`.
- Tests : base de TEST uniquement, jamais la base principale. Ne jamais affaiblir un test.
- Tests pendant le développement d'une version : on n'écrit, ne modifie ni ne lance aucun test. Tout se fait dans la phase de tests, une fois le développement complet de la version terminé, avec `node scripts/tests-complets.mjs`.
- `tests/archive/` : suites anciennes, ne jamais les lancer ni les corriger.
- Côté chauffeur : aucun changement visuel sans demande explicite.
- Git : un commit par lot ; ne JAMAIS pousser (`git push`) : Hamdi pousse lui-même.
- En cas de doute sur une décision métier : s'arrêter et poser UNE question courte.
