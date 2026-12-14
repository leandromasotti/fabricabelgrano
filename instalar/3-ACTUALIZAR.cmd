@echo off
rem ============================================================================
rem  PASO 3 - ACTUALIZAR UNA INSTALACION QUE YA ESTA ANDANDO
rem
rem  Esto NO es para instalar de cero. Si en esta computadora todavia no hay
rem  nada, van 1-REVISAR.cmd y despues 2-INSTALAR.cmd.
rem
rem  Primero muestra que encontro y que va a cambiar, y recien ahi pregunta.
rem  Mientras no escribas SI no se toca nada.
rem
rem  Sin acentos y sin BOM a proposito: cmd.exe muestra basura con cualquiera de
rem  las dos cosas, y este archivo lo abre alguien que no es programador.
rem ============================================================================

chcp 65001 > nul
cd /d "%~dp0"

rem Se vuelve a lanzar a si mismo con permisos de Administrador. Sin esto no se
rem puede parar ni arrancar el servidor, y se plantaria DESPUES de haber copiado
rem los archivos, que es el peor momento para plantarse.
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo.
  echo   Pidiendo permisos de Administrador...
  echo   Si Windows pregunta, hay que decir SI.
  echo.
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

echo.
echo ============================================================================
echo   ACTUALIZANDO EL SISTEMA DE PRODUCCION
echo.
echo   Busca sola la instalacion que ya esta andando, hace un backup de la
echo   base, reemplaza el programa y pone la base al dia.
echo.
echo   NO toca los datos cargados ni la clave de la base.
echo.
echo   El servidor se corta un momento. Las tablets que esten abiertas no
echo   pierden nada: lo que carguen mientras tanto queda en cola y se sube
echo   solo cuando vuelve.
echo ============================================================================
echo.

rem En el paquete que se manda a la fabrica estos .cmd estan en la raiz y los
rem scripts cuelgan de instalar\. En el repo estan los dos juntos. Anda igual en
rem los dos lados: lo que no puede pasar es que no arranque por eso.
set FB_PS1=%~dp0instalar\actualizar.ps1
if not exist "%FB_PS1%" set FB_PS1=%~dp0actualizar.ps1

powershell -ExecutionPolicy Bypass -NoProfile -File "%FB_PS1%" -Confirmar

echo.
echo ============================================================================
echo   Si arriba dice "listo" y "el servidor contesta", ya esta.
echo.
echo   Leele el ultimo cartel: queda un paso que no es de esta computadora,
echo   que es cambiar la direccion de la tablet compartida del yogur.
echo ============================================================================
echo.
pause
