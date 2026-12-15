@echo off
rem ============================================================================
rem  PROBAR LA CONEXION CON EL HOSTING
rem
rem  No instala nada. No cambia nada. No toca la base ni el servidor. Se puede
rem  correr en el medio de la produccion sin que nadie lo note.
rem
rem  Abre unas conexiones de prueba hacia afuera, mira si llegan, y deja el
rem  resultado en CONEXION.txt, al lado de este archivo.
rem
rem  Sin acentos y sin BOM a proposito: cmd.exe muestra basura con cualquiera de
rem  las dos cosas, y este archivo lo abre alguien que no es programador.
rem ============================================================================

chcp 65001 > nul
cd /d "%~dp0"

echo.
echo   Probando si esta computadora puede mandar datos al hosting.
echo   Son unos segundos. No se instala ni se cambia nada.
echo.

rem En el paquete que se manda a la fabrica estos .cmd estan en la raiz y el
rem instalador cuelga de instalar\. En el repo estan los dos juntos. Anda igual
rem en los dos lados: lo que no puede pasar es que no arranque por eso.
set FB_PS1=%~dp0instalar\probar-conexion.ps1
if not exist "%FB_PS1%" set FB_PS1=%~dp0probar-conexion.ps1

powershell -ExecutionPolicy Bypass -NoProfile -File "%FB_PS1%" > "%~dp0CONEXION.txt" 2>&1

type "%~dp0CONEXION.txt"

echo.
echo ============================================================================
echo   Esto quedo guardado en:
echo   %~dp0CONEXION.txt
echo.
echo   Mandale ESE archivo a Leandro.
echo ============================================================================
echo.
pause
