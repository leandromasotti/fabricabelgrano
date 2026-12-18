#Requires -Version 5.1
<#
  Actualiza una instalación QUE YA ESTÁ ANDANDO en el servidor de la planta.

  SIN -Confirmar NO TOCA NADA. Revisa, dice a qué base apunta y qué migraciones
  correría, y se va. Es la misma regla que siguen planta.ps1 y las migraciones del
  proyecto: primero mirar, después escribir.

      powershell -ExecutionPolicy Bypass -File instalar\actualizar.ps1
      powershell -ExecutionPolicy Bypass -File instalar\actualizar.ps1 -Confirmar

  POR QUÉ NO ALCANZA CON 2-INSTALAR.cmd

  Porque el instalador arma el esquema con `mudar-base.mjs --solo-esquema`, y eso, sobre
  una base que YA TIENE TABLAS, no toca nada: "El destino ya tiene N tablas; no toco el
  esquema". En una instalación nueva está perfecto. En una que ya corre significa que
  las columnas nuevas no llegan nunca.

  Y eso no es cosmético. El código nuevo inserta columnas que en PostgreSQL todavía no
  existirían, así que FALLARÍA CADA REGISTRO de las tablets. Copiar el código sin migrar
  la base deja a la planta sin poder cargar nada.

  LA OTRA TRAMPA, QUE POR ESO ESTÁ RESUELTA ACÁ Y NO EN UN INSTRUCTIVO

      node migraciones\013-....js              -> Base: SQLite (data/fabrica.db)
      node --env-file-if-exists=.env.local ...  -> Base: PostgreSQL en .../fabrica_belgrano

  Sin ese flag la migración apunta a SQLite y no a la base de la planta. No falla y no
  avisa: dice "listo" sobre la base equivocada.

  EL ORDEN IMPORTA

    1. backup de la base            <- lo único verdaderamente irrecuperable
    2. copia del código actual      <- para poder volver atrás
    3. parar el servidor
    4. reemplazar archivos, conservando .env.local, data\ e instalar\entorno.ps1
    5. migrar la base
    6. arrancar y comprobar que contesta

  Si la migración falla, vuelve el código viejo y el servidor arranca de nuevo: la planta
  queda como estaba y el backup del paso 1 sigue ahí.
#>

param(
  # Sin esto no escribe nada. Igual que --confirmar en las migraciones.
  [switch]$Confirmar,

  # La instalación a actualizar. Si no se pasa, se busca sola por la tarea programada.
  [string]$Destino,

  [int]$Puerto = 3000,

  # Para correrlo sin que pregunte (por AnyDesk, o desde otro script).
  [switch]$SinPreguntar,

  # El nombre de la tarea programada. Es parámetro para poder probar este script
  # contra una instalación de mentira sin tocar la de verdad.
  [string]$Tarea = 'FabricaBelgrano'
)

$ErrorActionPreference = 'Stop'

# La salida de node viene en UTF-8, y PowerShell 5.1 la decodifica con la codificación de
# la consola, que por defecto no lo es. Sin esta línea los acentos de las migraciones
# llegan rotos y cualquier búsqueda de texto sobre ellas falla sin decir por qué.
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }

# De dónde sale lo nuevo: la carpeta recién descomprimida donde vive este script.
$PAQUETE = Split-Path -Parent $PSScriptRoot
$TAREA = $Tarea

# Lo que NO se pisa nunca: es lo único de la instalación que no está en el paquete.
#   .env.local            la contraseña de la base de ESTA máquina
#   data\                 la base SQLite si la hubiera, los backups y los logs
#   instalar\entorno.ps1  la ruta real a node.exe en ESTA máquina
$CONSERVAR_CARPETAS = @('data')
$CONSERVAR_ARCHIVOS = @('.env.local', 'entorno.ps1')

# ---------------------------------------------------------------- impresión

$script:Problemas = @()
$script:Avisos = @()

function Titulo($t) {
  Write-Host ''
  Write-Host "=== $t " -ForegroundColor Cyan -NoNewline
  Write-Host ('=' * [Math]::Max(0, 60 - $t.Length)) -ForegroundColor Cyan
}
function Ok($t) { Write-Host '  ok   ' -ForegroundColor Green -NoNewline; Write-Host $t }
function Mal($t) {
  Write-Host '  FALTA' -ForegroundColor Red -NoNewline; Write-Host "  $t"
  $script:Problemas += $t
}
function Ojo($t) {
  Write-Host '  ojo  ' -ForegroundColor Yellow -NoNewline; Write-Host $t
  $script:Avisos += $t
}
function Dato($t) { Write-Host '       ' -NoNewline; Write-Host $t -ForegroundColor DarkGray }
function Haria($t) { Write-Host '  haría' -ForegroundColor Magenta -NoNewline; Write-Host "  $t" }
function Morir($t) {
  Write-Host ''
  Write-Host "  ABORTADO: $t" -ForegroundColor Red
  Write-Host ''
  exit 1
}

# ---------------------------------------------------------------- 1. la instalación

Titulo 'qué se va a actualizar'

function EsInstalacion($ruta) {
  if (-not $ruta) { return $false }
  if (-not (Test-Path $ruta)) { return $false }
  foreach ($x in @('server\index.js', 'package.json')) {
    if (-not (Test-Path (Join-Path $ruta $x))) { return $false }
  }
  return $true
}

# La tarea programada sabe dónde está instalado mejor que cualquier persona: es la que
# lo viene arrancando todos los días. Preguntarle a ella evita que alguien escriba una
# ruta de más y actualice una copia vieja mientras la de verdad sigue como estaba.
function InstalacionSegunLaTarea {
  $t = Get-ScheduledTask -TaskName $TAREA -ErrorAction SilentlyContinue
  if (-not $t) { return $null }
  foreach ($a in $t.Actions) {
    if ($a.WorkingDirectory -and (EsInstalacion $a.WorkingDirectory)) { return $a.WorkingDirectory }
    if ($a.Arguments -and ($a.Arguments -match '-File\s+"?([^"]+servidor\.ps1)"?')) {
      $cand = Split-Path -Parent (Split-Path -Parent $Matches[1])
      if (EsInstalacion $cand) { return $cand }
    }
  }
  return $null
}

if (-not $Destino) {
  $Destino = InstalacionSegunLaTarea
  if ($Destino) { Ok "la encontré sola, por la tarea '$TAREA'" }
}

if (-not $Destino) {
  Morir @"
no encontré ninguna instalación.

  Busqué por la tarea programada '$TAREA' y no existe o no apunta a una carpeta
  válida. Si el sistema está instalado en otro lado, pasá la ruta a mano:

      powershell -ExecutionPolicy Bypass -File instalar\actualizar.ps1 -Destino "C:\ruta\de\la\instalacion"

  Y si NO hay nada instalado todavía, esto no es lo que va: usá 1-REVISAR.cmd y
  después 2-INSTALAR.cmd.
"@
}

$Destino = (Resolve-Path $Destino).Path
if (-not (EsInstalacion $Destino)) {
  Morir "en '$Destino' no hay una instalación (falta server\index.js o package.json)"
}

# Actualizar la carpeta sobre sí misma borraría la copia de seguridad del código mientras
# la está haciendo. Mejor plantarse que dejar a medias algo que no se puede deshacer.
if ($Destino.TrimEnd('\') -ieq $PAQUETE.TrimEnd('\')) {
  Morir @"
el paquete nuevo y la instalación son la MISMA carpeta.

  Descomprimí el zip en otro lado -el Escritorio está bien- y corré esto desde ahí.
  La instalación que se va a actualizar es la que ya está andando.
"@
}

Ok "instalación:  $Destino"
Ok "paquete nuevo: $PAQUETE"

$envLocal = Join-Path $Destino '.env.local'
if (-not (Test-Path $envLocal)) {
  Ojo '.env.local no existe en la instalación: va a trabajar sobre SQLite'
}

# ---------------------------------------------------------------- 2. la base

Titulo 'la base'

# Gana el ÚLTIMO DATABASE_URL sin comentar, que es la misma regla que aplica Node al leer
# el archivo y la que ya usa backup.ps1. Si acá elegiéramos el primero, podríamos migrar
# una base distinta de la que el sistema está usando y nadie se enteraría.
$urlBase = $null
if (Test-Path $envLocal) {
  foreach ($linea in (Get-Content $envLocal)) {
    if ($linea -match '^\s*DATABASE_URL\s*=\s*(.+?)\s*$') { $urlBase = $Matches[1].Trim('"', "'") }
  }
}

$esPostgres = [bool]$urlBase
if ($esPostgres) {
  try {
    $u = [uri]$urlBase
    # La URL lleva la contraseña: se muestra sólo host y base, como hace el servidor.
    Ok "PostgreSQL en $($u.Host):$(if ($u.Port -gt 0) { $u.Port } else { 5432 })$($u.AbsolutePath)"
  } catch {
    Morir 'DATABASE_URL está en .env.local pero no parece una URL'
  }
} else {
  Ojo 'sin DATABASE_URL: la instalación usa SQLite (data\fabrica.db)'
  # server/db-sqlite.js resuelve la ruta de la base contra SU PROPIO archivo, no contra
  # el directorio de trabajo. Sin esto, repasar las migraciones NUEVAS -que viven en el
  # paquete- leería la base DEL PAQUETE y no la de la instalación, y el plan que se
  # muestra sería el de otra base. Con PostgreSQL no pasa: ahí manda el .env.local,
  # que sí se lee desde la instalación.
  $env:DB_PATH = Join-Path $Destino 'data\fabrica.db'
  Dato "base: $env:DB_PATH"
}

# ---------------------------------------------------------------- 3. node

Titulo 'node'

# El de instalar\entorno.ps1 ES el que usa el servidor en esta máquina. Importa: la tarea
# corre como SYSTEM y puede tener otro node que el del usuario que abre esta ventana.
$nodeExe = $null
$entornoDestino = Join-Path $Destino 'instalar\entorno.ps1'
if (Test-Path $entornoDestino) {
  $NODE = $null
  . $entornoDestino
  if ($NODE -and (Test-Path $NODE)) {
    $nodeExe = $NODE
    Ok "el mismo que usa el servidor: $nodeExe"
  }
}
if (-not $nodeExe) {
  $c = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($c) {
    $nodeExe = $c.Source
    Ojo "instalar\entorno.ps1 no dio una ruta; uso el del PATH: $nodeExe"
  }
}
if (-not $nodeExe) { Morir 'no encontré node.exe' }

$vNode = (& $nodeExe '--version')
Dato "versión $vNode"

# ---------------------------------------------------------------- 4. qué cambia

Titulo 'qué cambia en la base'

$migraciones = @(Get-ChildItem (Join-Path $PAQUETE 'migraciones') -Filter '0*.js' |
  Sort-Object Name)
if (-not $migraciones.Count) { Morir 'el paquete no trae migraciones - no parece un paquete completo' }

Dato "se van a repasar las $($migraciones.Count) migraciones, en orden."
Dato 'Son idempotentes: la que ya está aplicada dice "ya estaba" y no toca nada.'
Write-Host ''

# SIMULACIÓN, antes de tocar un solo archivo: se corren las migraciones NUEVAS contra la
# base VIEJA, sin --confirmar. Así se ve exactamente qué va a cambiar mientras todavía
# no cambió nada, que es la parte que no se puede deshacer.
$pendientes = 0
Push-Location $Destino
try {
  foreach ($m in $migraciones) {
    # El error de node va a un archivo y no a la consola. Si se lo deja suelto sale
    # ANTES que la salida normal -que viene en bloque, al final- y el cartel queda
    # arriba de todo, desordenado y lejos de la migración que lo causó.
    $errTmp = Join-Path $env:TEMP "fb-migracion-$PID.txt"
    $salida = & $nodeExe '--env-file-if-exists=.env.local' (Join-Path $PAQUETE "migraciones\$($m.Name)") 2>$errTmp
    # Si una migración falla, mejor saberlo AHORA: el mismo error después de copiar los
    # archivos deja la planta con código nuevo y base vieja.
    if ($LASTEXITCODE -ne 0) {
      Write-Host ($salida -join [Environment]::NewLine) -ForegroundColor DarkGray
      if (Test-Path $errTmp) { Write-Host (Get-Content $errTmp -Raw) -ForegroundColor DarkGray }
      Remove-Item $errTmp -Force -ErrorAction SilentlyContinue
      # NO se nombra una causa. Esto decía "no pudo leer la base, revisá que PostgreSQL
      # esté andando" y la primera vez que fallo de verdad PostgreSQL andaba perfecto:
      # era una migración que preguntaba por una columna que ella misma todavía no
      # había creado. El cartel mandó a mirar al lugar equivocado.
      Morir ("$($m.Name) falló en la SIMULACIÓN y no se tocó nada. El error de verdad " +
             "está acá arriba: si habla de conexión, revisá PostgreSQL; si habla de una " +
             "tabla o una columna, es la migración y hay que avisar.")
    }
    Remove-Item $errTmp -Force -ErrorAction SilentlyContinue
    # Se busca 'HAR' y no 'HARÍA' a propósito: el acento depende de la codificación de
    # la consola, y este filtro no puede romperse por eso.
    $hay = @($salida | Where-Object { $_ -match '^\s*HAR' })
    if ($hay.Count) {
      $pendientes += $hay.Count
      Haria "$($m.Name)"
      foreach ($l in $hay) { Dato ($l -replace '^\s*HAR\S*\s*', '') }
    }
  }
} finally {
  Pop-Location
}

if ($pendientes) { Ok "$pendientes cambio(s) pendiente(s) en la base" }
else { Ok 'la base ya está al día; igual se actualiza el código' }

# ---------------------------------------------------------------- 5. el plan

Titulo 'el plan'

$sello = Get-Date -Format 'yyyy-MM-dd-HHmm'
$copiaCodigo = Join-Path $Destino "data\backups\codigo-antes-de-$sello"

Haria 'un backup de la base (lo primero de todo)'
Haria "una copia del código actual en data\backups\codigo-antes-de-$sello"
Haria "parar el servidor (tarea '$TAREA')"
Haria 'reemplazar los archivos, conservando .env.local, data\ e instalar\entorno.ps1'
Haria 'aplicar las migraciones contra la base de arriba'
Haria 'arrancar el servidor y esperar a que conteste'

if ($script:Problemas.Count) {
  Write-Host ''
  Write-Host "  Hay $($script:Problemas.Count) problema(s). No sigo." -ForegroundColor Red
  exit 1
}

if (-not $Confirmar) {
  Write-Host ''
  Write-Host '  Esto fue sólo la revisión: NO SE TOCÓ NADA.' -ForegroundColor White
  Write-Host '  Para aplicarlo de verdad, volvé a correrlo con -Confirmar.' -ForegroundColor DarkGray
  Write-Host ''
  exit 0
}

# De acá para abajo se escribe. Administrador hace falta para parar y arrancar la tarea.
$soyAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()
  ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $soyAdmin) {
  Morir 'esto necesita Administrador para parar y arrancar el servidor. Usá 3-ACTUALIZAR.cmd, que lo pide solo.'
}

if (-not $SinPreguntar) {
  Write-Host ''
  Write-Host '  El servidor se va a cortar un momento. Las tablets que ya estén abiertas' -ForegroundColor Yellow
  Write-Host '  no pierden nada: lo que carguen mientras tanto queda en cola y se sincroniza' -ForegroundColor Yellow
  Write-Host '  solo cuando vuelve.' -ForegroundColor Yellow
  Write-Host ''
  $r = Read-Host '  Escribí SI para actualizar (cualquier otra cosa cancela)'
  if ($r.Trim().ToUpper() -ne 'SI') { Morir 'cancelado por el usuario - no se tocó nada' }
}

# ---------------------------------------------------------------- 6. backup de la base

Titulo 'backup de la base'

# Se usa el backup.ps1 DE LA INSTALACIÓN, no el del paquete: lee el .env.local de esa
# máquina y por lo tanto copia exactamente la base que estamos por migrar.
$backupPs1 = Join-Path $Destino 'instalar\backup.ps1'
if ($esPostgres -and (Test-Path $backupPs1)) {
  & powershell.exe -ExecutionPolicy Bypass -NoProfile -File $backupPs1
  if ($LASTEXITCODE -ne 0) {
    Morir 'el backup falló. No sigo: actualizar sin backup es lo único que no tiene vuelta atrás.'
  }
  Ok 'base respaldada'
} elseif ($esPostgres) {
  Morir "no encontré $backupPs1 y la base es PostgreSQL. No actualizo sin backup."
} else {
  # SQLite: la base es un archivo, y la copia del código no lo incluye (vive en data\).
  $sqlite = Join-Path $Destino 'data\fabrica.db'
  if (Test-Path $sqlite) {
    $copiaDb = Join-Path $Destino "data\backups\fabrica-antes-de-$sello.db"
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $copiaDb) | Out-Null
    Copy-Item $sqlite $copiaDb -Force
    Ok "base SQLite copiada a $copiaDb"
  } else {
    Ojo 'no hay base SQLite todavía; no hay nada que respaldar'
  }
}

# ---------------------------------------------------------------- 7. copia del código

Titulo 'copia del código actual'

# Sin node_modules ni data: lo primero pesa y se vuelve a copiar del paquete, y lo
# segundo es justamente lo que NO hay que duplicar (ahí adentro vive esta copia).
New-Item -ItemType Directory -Force -Path $copiaCodigo | Out-Null
$null = & robocopy.exe $Destino $copiaCodigo /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 `
  /XD 'node_modules' 'data' '.git' /XF '*.log'
if ($LASTEXITCODE -ge 8) { Morir "no pude copiar el código actual (robocopy $LASTEXITCODE)" }
Ok "código guardado en $copiaCodigo"

# ---------------------------------------------------------------- 8. parar el servidor

Titulo 'parando el servidor'

Stop-ScheduledTask -TaskName $TAREA -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2

# Stop-ScheduledTask termina la tarea, pero el node que ella lanzó es un proceso HIJO y
# puede sobrevivir. Si sigue vivo tiene archivos abiertos y encima el puerto tomado, así
# que la copia fallaría a medias y el servidor nuevo no podría arrancar.
$quedo = $null
try {
  $quedo = @(Get-NetTCPConnection -LocalPort $Puerto -State Listen -ErrorAction SilentlyContinue)
} catch { }
foreach ($conexion in $quedo) {
  try {
    Stop-Process -Id $conexion.OwningProcess -Force -ErrorAction Stop
    Ojo "hubo que cerrar a la fuerza el proceso $($conexion.OwningProcess), que seguía con el puerto $Puerto"
  } catch { }
}
Start-Sleep -Seconds 1
Ok 'servidor parado'

# ---------------------------------------------------------------- 9. reemplazar

Titulo 'reemplazando los archivos'

# Sin /PURGE a propósito: /PURGE borraría del destino todo lo que no esté en el paquete,
# y ahí adentro viven data\, .env.local y lo que la fábrica haya dejado. Un archivo viejo
# que sobra no rompe nada; borrar la base sí.
$excluirArchivos = @()
foreach ($a in $CONSERVAR_ARCHIVOS) { $excluirArchivos += $a }
$excluirCarpetas = @()
foreach ($d in $CONSERVAR_CARPETAS) { $excluirCarpetas += (Join-Path $Destino $d) }

$null = & robocopy.exe $PAQUETE $Destino /E /NFL /NDL /NJH /NJS /NP /R:2 /W:2 `
  /XD $excluirCarpetas /XF $excluirArchivos
$codigoCopia = $LASTEXITCODE

if ($codigoCopia -ge 8) {
  Ojo "la copia falló (robocopy $codigoCopia). Vuelvo al código anterior."
  $null = & robocopy.exe $copiaCodigo $Destino /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 `
    /XF $excluirArchivos
  Start-ScheduledTask -TaskName $TAREA -ErrorAction SilentlyContinue
  Morir 'no se pudo reemplazar el código. Quedó como estaba y el servidor volvió a arrancar.'
}
Ok 'archivos reemplazados (.env.local, data\ y entorno.ps1 intactos)'

# ---------------------------------------------------------------- 10. migrar

Titulo 'migrando la base'

$fallo = $null
Push-Location $Destino
try {
  foreach ($m in $migraciones) {
    $salida = & $nodeExe '--env-file-if-exists=.env.local' (Join-Path $Destino "migraciones\$($m.Name)") '--confirmar'
    if ($LASTEXITCODE -ne 0) {
      $fallo = "$($m.Name): $($salida -join ' ')"
      break
    }
    $hechos = @($salida | Where-Object { $_ -match '^\s*hecho' })
    if ($hechos.Count) {
      Ok "$($m.Name)"
      foreach ($l in $hechos) { Dato ($l.Trim()) }
    }
  }
} finally {
  Pop-Location
}

if ($fallo) {
  Ojo "falló una migración: $fallo"
  Ojo 'vuelvo al código anterior para que la planta siga funcionando como antes'
  $null = & robocopy.exe $copiaCodigo $Destino /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 `
    /XF $excluirArchivos
  Start-ScheduledTask -TaskName $TAREA -ErrorAction SilentlyContinue
  Morir @"
la base NO quedó migrada y el código volvió a la versión anterior.

  El backup de la base de hoy está en:
      $Destino\data\backups

  Mandale a Leandro el error de arriba y el archivo:
      $Destino\data\logs\servidor.log
"@
}
Ok 'base al día'

# ---------------------------------------------------------------- 11. arrancar

Titulo 'arrancando'

try {
  Start-ScheduledTask -TaskName $TAREA -ErrorAction Stop
} catch {
  # El código y la base YA se actualizaron: que falle el arranque no puede tirar una
  # excepción cruda y dejar a quien lo corre sin saber en qué estado quedó todo.
  Mal "no pude arrancar la tarea '$TAREA': $($_.Exception.Message)"
}
Write-Host '  esperando a que levante...' -ForegroundColor DarkGray

$arranco = $false
foreach ($i in 1..25) {
  Start-Sleep -Seconds 1
  try {
    $r = Invoke-WebRequest -Uri "http://localhost:$Puerto/api/catalogo?sector=lecheria" `
      -UseBasicParsing -TimeoutSec 3
    if ($r.StatusCode -eq 200) { $arranco = $true; break }
  } catch { }
}

if ($arranco) {
  Ok 'el servidor contesta'
} else {
  Mal 'el servidor no contestó en 25 s'
  Dato "mirá el log: $Destino\data\logs\servidor.log"
  Dato "para volver atrás, el código anterior está en: $copiaCodigo"
}

# ---------------------------------------------------------------- listo

Titulo 'listo'

if ($arranco) {
  Write-Host '  El sistema quedó actualizado y andando.' -ForegroundColor White
} else {
  Write-Host '  El código y la base se actualizaron, pero el servidor no levantó.' -ForegroundColor Red
}

Write-Host ''
Write-Host '  FALTA UN PASO QUE NO ES DE ESTA COMPUTADORA:' -ForegroundColor Yellow
Write-Host ''
Write-Host '  La tablet compartida de la sala del yogur tiene que abrir en esta dirección,' -ForegroundColor White
Write-Host '  con el &sala=yogures del final:' -ForegroundColor White
Write-Host ''
# La dirección que se le dicta a la tablet tiene que ser la de la red de la fábrica, no
# la de un adaptador virtual de Docker o WSL, que son los que suelen salir primero.
# Mismo filtro que usa planta.ps1: sólo placas físicas levantadas, y el cable antes
# que el WiFi.
$ip = $null
try {
  $fisicas = @{}
  foreach ($placa in (Get-NetAdapter -ErrorAction Stop |
      Where-Object { -not $_.Virtual -and $_.Status -eq 'Up' })) {
    $fisicas[[int]$placa.InterfaceIndex] = ($placa.PhysicalMediaType -notmatch '802\.11|Wireless')
  }
  $ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
    Where-Object {
      $fisicas.ContainsKey([int]$_.InterfaceIndex) -and
      $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*'
    } |
    Sort-Object -Property @{ Expression = { $fisicas[[int]$_.InterfaceIndex] }; Descending = $true } |
    Select-Object -First 1).IPAddress
} catch { }
if (-not $ip) { $ip = '<la IP de este servidor>' }
Write-Host "      http://${ip}:$Puerto/planta.html?sectores=yogures,lecheria&sala=yogures" -ForegroundColor Cyan
Write-Host ''
Write-Host '  Es lo que hace que esa tablet cuente sólo los pallets armados en la sala del' -ForegroundColor DarkGray
Write-Host '  yogur. Sin eso vuelve a mostrar también los de la sala de leche.' -ForegroundColor DarkGray
Write-Host ''
Write-Host '  Si esa tablet estaba INSTALADA como aplicación, hay que desinstalarla y' -ForegroundColor DarkGray
Write-Host '  volver a instalarla: la dirección de arranque se congela al instalar.' -ForegroundColor DarkGray
Write-Host ''
Write-Host "  Si algo salió mal, el código anterior quedó en:" -ForegroundColor DarkGray
Write-Host "      $copiaCodigo" -ForegroundColor DarkGray
Write-Host ''

if ($script:Avisos.Count) {
  Write-Host "  $($script:Avisos.Count) aviso(s) para mirar:" -ForegroundColor Yellow
  foreach ($a in $script:Avisos) { Write-Host "    - $a" -ForegroundColor DarkGray }
  Write-Host ''
}

if (-not $arranco) { exit 1 }
exit 0
