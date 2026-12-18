@echo off
rem ==========================================================================
rem  Reparer les descriptions trop lourdes (styles copies d'un site)
rem  A poser A COTE de description-nettoyer.exe, puis double-cliquer.
rem
rem  1. Attend que PocketApp soit ferme.
rem  2. Copie la base (data.db + data.db-wal + data.db-shm).
rem  3. Simule. S'il y a le moindre refus : S'ARRETE sans rien ecrire.
rem  4. Ecrit.
rem  Tout est garde dans un journal, a cote de ce fichier.
rem ==========================================================================
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "PBDIR=%LOCALAPPDATA%\PocketReact\pb_data"
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmmss"') do set "QUAND=%%i"
set "JOURNAL=%~dp0journal-descriptions-%QUAND%.txt"
set "SAUVEGARDE=%PBDIR%\avant-descriptions-%QUAND%"

echo.
echo  Reparation des descriptions de produits
echo  ---------------------------------------
echo  Base     : %PBDIR%
echo  Journal  : %JOURNAL%
echo.

if not exist "%~dp0description-nettoyer.exe" (
  echo  ERREUR : description-nettoyer.exe doit etre dans le meme dossier que ce fichier.
  goto fin
)
if not exist "%PBDIR%\data.db" (
  echo  ERREUR : aucune base dans %PBDIR%
  goto fin
)

:attendre
rem L'installeur nomme l'executable pocket-react.exe (wails_tools.nsh) ;
rem le zip de version, PocketReact.exe. On guette les deux.
tasklist /fi "imagename eq pocket-react.exe" 2>nul | find /i "pocket-react.exe" >nul
if not errorlevel 1 goto ouvert
tasklist /fi "imagename eq PocketReact.exe" 2>nul | find /i "PocketReact.exe" >nul
if not errorlevel 1 goto ouvert
goto ferme

:ouvert
echo  PocketApp est OUVERT. Fermez-le, puis appuyez sur une touche...
pause >nul
goto attendre

:ferme
echo  1/3  Copie de securite de la base...
mkdir "%SAUVEGARDE%" 2>nul
copy /y "%PBDIR%\data.db*" "%SAUVEGARDE%\" >nul
if errorlevel 1 (
  echo  ERREUR : la copie de securite a echoue. Rien n'a ete modifie.
  goto fin
)
echo       %SAUVEGARDE%

echo  2/3  Simulation...
"%~dp0description-nettoyer.exe" -pb "%PBDIR%" > "%JOURNAL%" 2>&1
set "CODE=%errorlevel%"
type "%JOURNAL%"
if not "%CODE%"=="0" (
  echo.
  echo  ARRET : la simulation signale un probleme ^(code %CODE%^). Rien n'a ete modifie.
  goto fin
)

echo.
echo  3/3  Ecriture...
echo. >> "%JOURNAL%"
echo ===== ECRITURE ===== >> "%JOURNAL%"
"%~dp0description-nettoyer.exe" -pb "%PBDIR%" -apply >> "%JOURNAL%" 2>&1
set "CODE=%errorlevel%"
powershell -NoProfile -Command "Get-Content -Encoding UTF8 '%JOURNAL%' | Select-Object -Last 3"
echo.
if "%CODE%"=="0" (
  echo  TERMINE. Vous pouvez relancer PocketApp.
) else (
  echo  ATTENTION : l'ecriture a signale un probleme ^(code %CODE%^).
  echo  Ne relancez pas PocketApp, et envoyez le journal.
  echo  La base d'avant est dans %SAUVEGARDE%
)

:fin
echo.
echo  Appuyez sur une touche pour fermer.
pause >nul
endlocal
