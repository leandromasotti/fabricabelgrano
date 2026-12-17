<#
  Lo que corren las dos tareas programadas del espejo.

      powershell -ExecutionPolicy Bypass -File instalar\espejo.ps1
      powershell -ExecutionPolicy Bypass -File instalar\espejo.ps1 -Completo

  Manda una copia de la base de la fábrica al PostgreSQL del hosting, para que se puedan
  mirar informes desde afuera de la planta. El diseño está en docs\15-informes-en-la-web.md
  y el trabajo lo hace herramientas\espejo.mjs; esto es el envoltorio que la tarea
  programada necesita.

  POR QUÉ UN .PS1 Y NO LA TAREA LLAMANDO A NODE DIRECTO

  Por tres cosas que la tarea no sabe hacer:

  1. ENCONTRAR NODE. La tarea corre como SYSTEM, que tiene otro PATH. La ruta completa
     está en instalar\entorno.ps1, el mismo archivo que usa el envoltorio del servidor.

  2. DEJAR RASTRO. Sin log, una tarea que falló todas las noches de la semana se ve
     exactamente igual que una que anduvo: no hay dónde mirar. Y la falla de esto es
     silenciosa por naturaleza: los informes siguen abriendo, con datos viejos.

  3. NO PISARSE CON LA OTRA. La copia completa de las 03:00 puede tardar minutos; la
     ventana de las 06:00 no tiene que empezar encima. El candado de abajo es eso.

  LAS DOS TAREAS

      FabricaBelgrano-espejo            cada hora, 06:00 a 22:00   ventana de 90 días
      FabricaBelgrano-espejo-completo   03:00                      copia entera

  De madrugada no hay nada nuevo que copiar, y la completa de las 03:00 deja el espejo al
  día igual.

  EL PRIMER ENVÍO NO LO HACE ESTO. Va a mano y mirándolo, una sola vez:
      ESPEJO_URL=<url> node herramientas\espejo.mjs --completo --confirmar
  Una ventana de 90 días sobre un espejo vacío deja afuera todo lo anterior, y por eso el
  espejo se niega a correr así.
#>

param(
  # La copia entera, que es la de las 03:00. Sin esto va la ventana.
  [switch]$Completo,
  [int]$Dias = 90
)

$ErrorActionPreference = 'Continue'

$entorno = Join-Path $PSScriptRoot 'entorno.ps1'
if (Test-Path $entorno) {
  . $entorno
} else {
  $RAIZ = Split-Path -Parent $PSScriptRoot
  $NODE = 'node'
}

Set-Location $RAIZ

$logs = Join-Path $RAIZ 'data\logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$log = Join-Path $logs 'espejo.log'

# Misma rotación que el log del servidor: una copia anterior y nada más.
if ((Test-Path $log) -and ((Get-Item $log).Length -gt 20MB)) {
  Move-Item $log "$log.1" -Force
}

# El log no puede tumbar la copia. Si falla al escribirlo, la frase igual sale por la
# consola y el espejo sigue: perder un renglon de log es molesto, no copiar es el problema.
function Apuntar($texto) {
  $linea = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  [envoltorio] $texto"
  Write-Host $linea
  foreach ($intento in 1..5) {
    try { Add-Content -Path $log -Value $linea -Encoding UTF8 -EA Stop; return } catch { Start-Sleep -Milliseconds 200 }
  }
}

if ($Completo) { $modo = 'completo' } else { $modo = "ventana de $Dias dias" }

# ---------------------------------------------------------------- la URL del hosting

# No se lee el valor ni se imprime: lo único que hace falta saber acá es si está. La URL
# la lee Node solo, con --env-file-if-exists.
$envLocal = Join-Path $RAIZ '.env.local'
if (-not (Test-Path $envLocal)) {
  Apuntar "ERROR: no encontre $envLocal"
  exit 1
}
$hayEspejo = $false
foreach ($linea in (Get-Content $envLocal)) {
  if ($linea -match '^\s*ESPEJO_URL\s*=\s*\S') { $hayEspejo = $true }
}
if (-not $hayEspejo) {
  Apuntar 'ERROR: no hay ESPEJO_URL en .env.local. El espejo no sabe adonde mandar los datos.'
  exit 1
}

# ---------------------------------------------------------------- el candado

# MultipleInstances IgnoreNew cubre que la MISMA tarea no se solape, pero no que la
# ventana de las 06:00 arranque encima de la completa de las 03:00, que son dos tareas
# distintas. Las dos escriben el mismo espejo adentro de una transaccion: la segunda se
# quedaria esperando el lock sin aportar nada, y para peor dejaria el sello con un
# datos_hasta mas viejo que el que ya estaba.
$candado = Join-Path $logs 'espejo.lock'
$fs = $null
try {
  $fs = [System.IO.File]::Open($candado, 'OpenOrCreate', 'ReadWrite', 'None')
} catch {
  Apuntar "otra copia esta corriendo; $modo no arranca. Se reintenta en la proxima."
  exit 0
}

# ---------------------------------------------------------------- la copia

$codigo = 1
try {
  Apuntar "arrancando - $modo"
  $desde = Get-Date

  $opciones = 'herramientas\espejo.mjs --confirmar'
  if ($Completo) { $opciones += ' --completo' } else { $opciones += " --dias=$Dias" }

  # La salida de node va a un archivo APARTE y recien al final se pega al log.
  #
  # No es un rodeo: `cmd >> log` deja el log tomado en exclusiva durante toda la copia, y
  # entonces la otra tarea -la que se encuentra el candado puesto- no puede escribir que
  # se salteo. Perdiamos justo el renglon que hace falta para entender por que una
  # corrida no esta. Medido: la ventana tiene el log tomado un minuto y medio.
  #
  # Por cmd y no con 2>&1 de PowerShell: en 5.1, redirigir la salida de error de un .exe
  # nativo envuelve cada linea en un ErrorRecord y deja $LASTEXITCODE mintiendo.
  $suyo = Join-Path $logs "espejo-$PID.txt"
  & cmd.exe /c "`"$NODE`" --env-file-if-exists=.env.local $opciones > `"$suyo`" 2>&1"
  $codigo = $LASTEXITCODE
  if (Test-Path $suyo) {
    Get-Content $suyo | Add-Content -Path $log -Encoding UTF8
    Remove-Item $suyo -Force -EA SilentlyContinue
  }

  $seg = [Math]::Round(((Get-Date) - $desde).TotalSeconds)
  if ($codigo -eq 0) {
    Apuntar "ok  $modo en $seg s"
  } else {
    # Que la tarea quede en ROJO: el Programador de tareas mira el codigo de salida, y
    # una tarea que siempre dice "0x0" es una tarea que nadie va a revisar nunca.
    Apuntar "ERROR: el espejo fallo con codigo $codigo a los $seg s. El espejo quedo como estaba."
  }
} finally {
  if ($fs) { $fs.Close(); $fs.Dispose() }
  Remove-Item $candado -Force -EA SilentlyContinue
}

exit $codigo
