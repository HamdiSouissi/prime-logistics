@echo off
setlocal

set "CF=C:\Program Files (x86)\cloudflared\cloudflared.exe"
set "TARGET=http://localhost:80"

rem Depannage : tools\tunnel.bat fallback (si Apache n'est pas demarre).
if "%~1"=="fallback" set "TARGET=http://localhost:8000"

if not exist "%CF%" (
    echo cloudflared introuvable.
    echo Installation : winget install --id Cloudflare.cloudflared
    exit /b 1
)

echo Prime Logistics - tunnel Cloudflare
echo Cible : %TARGET%
echo Copiez l'URL https://*.trycloudflare.com affichee ci-dessous.
echo Mettez a jour allowed_origins et app.public_url dans config/config.php.
echo Arretez le tunnel avec Ctrl+C apres la recette.
echo.

"%CF%" tunnel --url %TARGET% --http-host-header prime-logistics.test
