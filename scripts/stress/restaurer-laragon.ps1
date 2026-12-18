# Restaure les fichiers de configuration Laragon (Apache, PHP, MySQL) sauvegardés avant le stress test,
# arrête les processus lancés par scripts/stress/serveurs.mjs (par PID, jamais par nom) et vérifie le résultat.
# Usage : powershell -File scripts/stress/restaurer-laragon.ps1 [-Nettoyer]   (-Nettoyer supprime aussi runtime/)
param([switch]$Nettoyer)
$ErrorActionPreference = 'Stop'
$racine = Split-Path -Parent $PSScriptRoot | Split-Path -Parent
$runtime = Join-Path $PSScriptRoot 'runtime'
$sauvegarde = Join-Path $runtime 'sauvegarde-laragon'
$manifeste = Join-Path $sauvegarde 'manifeste.json'

# 1. Arrêt des processus lancés par le stress test (PID notés dans runtime/pids.json)
$fichierPids = Join-Path $runtime 'pids.json'
if (Test-Path $fichierPids) {
    $pids = Get-Content $fichierPids -Raw | ConvertFrom-Json
    foreach ($p in $pids.PSObject.Properties) {
        $id = [int]$p.Value
        if ($id -gt 0 -and (Get-Process -Id $id -ErrorAction SilentlyContinue)) {
            Write-Host "Arrêt $($p.Name) (PID $id)"
            & taskkill /PID $id /T /F | Out-Null
        }
    }
    Remove-Item $fichierPids -Force
}

# 2. Restauration des fichiers Laragon si leur contenu a changé
if (-not (Test-Path $manifeste)) { Write-Host 'Aucune sauvegarde : rien à restaurer.'; exit 0 }
$m = Get-Content $manifeste -Raw | ConvertFrom-Json
$ecarts = 0
foreach ($f in $m.fichiers) {
    $copie = Join-Path $sauvegarde $f.copie
    $actuel = if (Test-Path $f.origine) { (Get-FileHash $f.origine -Algorithm SHA256).Hash } else { '' }
    if ($actuel -ne $f.sha256) {
        Write-Host "Restauration : $($f.origine)"
        Copy-Item $copie $f.origine -Force
        $ecarts++
    }
}
# 3. Vérification
$ko = 0
foreach ($f in $m.fichiers) {
    if ((Get-FileHash $f.origine -Algorithm SHA256).Hash -ne $f.sha256) { Write-Host "ECHEC : $($f.origine)"; $ko++ }
}
if ($ko -eq 0) { Write-Host "Laragon intact : $($m.fichiers.Count) fichiers vérifiés, $ecarts restaurés." } else { exit 1 }
if ($Nettoyer) {
    foreach ($d in 'mysql-data', 'logs', 'tmp') { $c = Join-Path $runtime $d; if (Test-Path $c) { Remove-Item $c -Recurse -Force } }
    Write-Host 'runtime/ nettoyé (hors sauvegarde).'
}
