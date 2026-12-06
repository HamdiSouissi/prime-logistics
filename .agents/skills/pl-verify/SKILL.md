---
name: pl-verify
description: Vérifier le travail sur Prime Logistics V1.x avec les commandes les moins coûteuses (syntaxe, version, tests ciblés). À utiliser après une modification, avant un commit ou quand Hamdi demande de vérifier.
---

# Vérifier (du moins cher au plus cher)

PowerShell, depuis la racine. S'arrêter au premier échec et le corriger.

1. **Syntaxe des fichiers modifiés seulement** :
   ```powershell
   git diff --name-only HEAD | Where-Object { $_ -like '*.php' } | ForEach-Object { php -l $_ }
   git diff --name-only HEAD | Where-Object { $_ -like '*.js' -or $_ -like '*.mjs' } | ForEach-Object { node --check $_ }
   ```
2. **Version des assets** (si CSS/JS modifié) : `Select-String -Path public/index.php,public/sw.js -Pattern "assetVersion = |ASSET_VERSION = "` → mêmes valeurs ; nouveaux fichiers présents dans `SHELL_ASSETS`.
3. **Tests ciblés** (commandes exactes : 10 premières lignes de `docs/TESTS.md`) — seulement ceux du domaine touché :
   - Coquille, cache, CSP : `php tests/PwaTest.php`
   - Droits / actions API : `php tests/PermissionsTest.php` · connexion : `php tests/AuthTest.php`
   - Serveur V1.3 : `php tests/V13ServeurTest.php` · V1.2 : `php tests/V12ServeurTest.php`
   - Chauffeur non cassé (si le bureau / la séparation des interfaces a changé) : `node tests/v11-journey.test.mjs` et `node tests/v112-lot-d.test.mjs`
   - Bureau : `node tests/v12-planning.test.mjs`, `node tests/v12-equipe.test.mjs`, `node tests/v13-maquette.test.mjs`
4. **Suite complète** : seulement au lot final ou sur demande de Hamdi.

Sortie : n'afficher que les échecs et le total (ex. « syntaxe OK · PwaTest OK · v13-maquette 2 écarts »), jamais la sortie complète.
