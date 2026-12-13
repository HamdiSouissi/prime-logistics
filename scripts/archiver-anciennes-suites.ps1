# Deplace les 14 anciennes suites JS dans tests/archive/ (avec git mv : l'historique est garde).
# A lancer une seule fois depuis la racine du projet :  .\scripts\archiver-anciennes-suites.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
New-Item -ItemType Directory -Force -Path 'tests/archive' | Out-Null
$suites = @(
  'full-journey', 'install-capsule', 'layout-responsive', 'reorder-island', 'route-map',
  'v11-journey', 'v112-lot-d', 'v12-auth', 'v12-equipe', 'v12-home', 'v12-planning',
  'v13-animations', 'v13-maquette', 'webkit-sheet'
)
foreach ($s in $suites) {
  $source = "tests/$s.test.mjs"
  if (Test-Path $source) {
    git mv $source "tests/archive/$s.test.mjs"
    Write-Host "archivee : $s"
  } else {
    Write-Host "deja absente : $s"
  }
}
Write-Host 'Termine. Commit propose : git commit -m "test: archivage des 14 anciennes suites (design avant V1.3)"'
