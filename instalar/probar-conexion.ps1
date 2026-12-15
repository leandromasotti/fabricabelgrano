#Requires -Version 5.1
<#
  ¿Puede esta computadora mandar los datos afuera de la fábrica?

  NO INSTALA NADA Y NO CAMBIA NADA. Abre unas conexiones de prueba, mira si llegan y
  escribe el resultado. Nada más. Se puede correr en el medio de la producción.

      powershell -ExecutionPolicy Bypass -File instalar\probar-conexion.ps1

  PARA QUÉ

  La base de verdad vive en el servidor de la planta, en una red sin ningún puerto
  abierto al mundo. Eso es lo correcto —la fábrica no puede depender de internet para
  registrar— pero deja afuera a todo el que no esté adentro.

  La idea es que la planta EMPUJE una copia de lectura al PostgreSQL del hosting una
  vez por hora. Se empuja y no se tira justamente para no abrir la red de la fábrica:
  alcanza con que la planta pueda SALIR.

  Y ahí está la única pregunta que puede tirar abajo todo el diseño: ese PostgreSQL
  escucha en el puerto 6432, que no es el 5432 de siempre, y muchas redes dejan salir
  nada más que el 80 y el 443. Si está bloqueado hay un plan B —empujar por HTTPS, que
  pasa siempre— pero es bastante más código y conviene saberlo ANTES de escribirlo, no
  después.

  POR QUÉ PRUEBA EL 443 TAMBIÉN, SI NO ES EL QUE IMPORTA

  Porque "no anduvo" no alcanza para decidir nada. Las dos juntas separan los casos:

    6432 anda          ->  listo, el plan va como está
    6432 no, 443 sí    ->  el puerto está bloqueado: plan B por HTTPS
    no anda ninguno    ->  no es el puerto, es que esta máquina no sale a internet

  Sin la prueba del 443, una caída de red se lee como "el firewall bloquea el 6432" y
  se termina escribiendo el plan B para un problema que no existía.

  El 443 se prueba contra un servidor cualquiera de internet y NO contra el hosting,
  porque el hosting de la base no sirve páginas web: no escucha en el 443 y nunca va a
  contestar ahí. Probarlo contra él daba un "no anda" en rojo que no significaba nada
  y que asustaba al que lo corre.

  NO manda ni un dato de la fábrica. Abre la conexión, ve que del otro lado contestan
  y la cierra. No hay usuario, ni contraseña, ni base de datos en esta prueba.
#>

param(
  # El PostgreSQL del hosting (smarterasp). Ver docs/13-base-en-el-hosting.md.
  [string]$Hosting = 'pg8001.site4now.net',
  [int]$PuertoBase = 6432,

  # Cuánto se espera cada conexión. Seis segundos alcanzan de sobra para un servidor
  # que contesta y no dejan la prueba colgada cuando un firewall descarta el paquete
  # en silencio, que es lo que suelen hacer: no rechazan, callan.
  [int]$Espera = 6000
)

$ErrorActionPreference = 'Stop'

function Titulo($t) {
  Write-Host ''
  Write-Host "=== $t" -ForegroundColor Cyan
}
function Bien($t) { Write-Host '  ANDA     ' -ForegroundColor Green -NoNewline; Write-Host $t }
function Mal($t)  { Write-Host '  NO ANDA  ' -ForegroundColor Red   -NoNewline; Write-Host $t }
function Dato($t) { Write-Host '           ' -NoNewline; Write-Host $t -ForegroundColor DarkGray }

<#
  Una conexión TCP con límite de tiempo.

  No usa Test-NetConnection a propósito. Esa espera su propio tiempo, que no se puede
  cambiar, y cuando el destino no contesta se queda hasta veinte segundos por prueba.
  Acá son tres pruebas y alguien mirando la pantalla.

  También devuelve cuánto tardó, que no es decoración: el envío va en lotes de 500
  filas, así que la ida y vuelta se multiplica por unos 125 viajes. Saber si son 30 ms
  o 300 cambia de cuánto va a ser la copia de cada hora.
#>
function Probar-Puerto {
  param([string]$Servidor, [int]$Puerto, [int]$MsEspera = 6000)

  $r = [pscustomobject]@{ Anduvo = $false; Ms = 0; Motivo = '' }
  $cli = New-Object System.Net.Sockets.TcpClient
  $reloj = [System.Diagnostics.Stopwatch]::StartNew()
  try {
    $pedido = $cli.BeginConnect($Servidor, $Puerto, $null, $null)
    if ($pedido.AsyncWaitHandle.WaitOne($MsEspera, $false)) {
      # EndConnect es el que tira la excepción si del otro lado rechazaron.
      $cli.EndConnect($pedido)
      $r.Anduvo = $true
    } else {
      $r.Motivo = "nadie contesto en $([int]($MsEspera / 1000)) segundos (el firewall lo descarta sin avisar)"
    }
  } catch {
    $m = $_.Exception.Message
    if ($_.Exception.InnerException) { $m = $_.Exception.InnerException.Message }
    $r.Motivo = $m
  } finally {
    $reloj.Stop()
    $cli.Close()
  }
  $r.Ms = [int]$reloj.ElapsedMilliseconds
  return $r
}

Write-Host ''
Write-Host '==============================================================================' -ForegroundColor White
Write-Host '  PRUEBA DE SALIDA A INTERNET - Fabrica Belgrano' -ForegroundColor White
Write-Host '  No instala nada. No cambia nada. Solo mira si se puede salir.' -ForegroundColor DarkGray
Write-Host '==============================================================================' -ForegroundColor White

# ---------------------------------------------------------------- la máquina
Titulo 'esta computadora'
Dato "nombre : $env:COMPUTERNAME"
Dato "fecha  : $(Get-Date -Format 'yyyy-MM-dd HH:mm')"

# Se sacan las 169.254.x.x: son las que Windows se inventa cuando una placa no
# consiguió dirección, y en una máquina con varias placas o con Docker son diez o
# doce que no llevan a ningún lado. Lo que importa acá es la IP real de la red.
try {
  $ips = @(Get-NetIPAddress -AddressFamily IPv4 -EA SilentlyContinue |
    Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.254.*' } |
    Select-Object -ExpandProperty IPAddress)
  if ($ips) { Dato "ip     : $($ips -join ', ')" }
} catch { }

# Un proxy configurado explica un bloqueo que si no parece del firewall. Si hay proxy,
# la conexión directa de PostgreSQL no pasa por el, asi que el 6432 va a fallar aunque
# el navegador abra cualquier pagina sin problemas.
try {
  $proxy = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -EA SilentlyContinue
  if ($proxy -and $proxy.ProxyEnable -eq 1) {
    Dato "proxy  : SI, configurado -> $($proxy.ProxyServer)   (importa, avisale a Leandro)"
  } else {
    Dato 'proxy  : no hay (es lo normal y lo que conviene)'
  }
} catch { }

# ---------------------------------------------------------------- el nombre
Titulo "1. encontrar el servidor del hosting ($Hosting)"

$resuelve = $false
try {
  $dir = @([System.Net.Dns]::GetHostAddresses($Hosting) |
    Where-Object { $_.AddressFamily -eq 'InterNetwork' } | Select-Object -ExpandProperty IPAddressToString)
  if ($dir) {
    $resuelve = $true
    Bien "el nombre resuelve a $($dir -join ', ')"
  } else {
    Mal 'el nombre no resuelve a ninguna direccion IPv4'
  }
} catch {
  Mal "no se pudo resolver el nombre: $($_.Exception.Message)"
  Dato 'si esto falla, lo de abajo va a fallar tambien y no es culpa del puerto'
}

# ---------------------------------------------------------------- la que decide
Titulo "2. la base del hosting, puerto $PuertoBase  <= ESTA ES LA QUE IMPORTA"

$base = Probar-Puerto -Servidor $Hosting -Puerto $PuertoBase -MsEspera $Espera
if ($base.Anduvo) {
  Bien "se puede salir al puerto $PuertoBase ($($base.Ms) ms)"
} else {
  Mal "no se puede salir al puerto $PuertoBase"
  Dato $base.Motivo
}

# ---------------------------------------------------------------- la de control
Titulo '3. internet en general, puerto 443  (para saber si el problema es el puerto o la red)'

$afuera = Probar-Puerto -Servidor 'www.google.com' -Puerto 443 -MsEspera $Espera
if ($afuera.Anduvo) {
  Bien "esta computadora sale a internet ($($afuera.Ms) ms)"
} else {
  Mal 'esta computadora NO sale a internet'
  Dato $afuera.Motivo
}

# ---------------------------------------------------------------- el veredicto
Write-Host ''
Write-Host '==============================================================================' -ForegroundColor White
Write-Host '  RESULTADO' -ForegroundColor White
Write-Host '==============================================================================' -ForegroundColor White
Write-Host ''

if ($base.Anduvo) {
  Write-Host '  TODO BIEN.' -ForegroundColor Green
  Write-Host ''
  Write-Host "  Esta computadora puede mandarle los datos al hosting por el puerto $PuertoBase."
  Write-Host '  Es lo que hacia falta saber. No hay nada mas que hacer de este lado.'
} elseif (-not $afuera.Anduvo) {
  Write-Host '  NO SE PUDO PROBAR: esta computadora no sale a internet.' -ForegroundColor Yellow
  Write-Host ''
  Write-Host '  No quiere decir que el plan no sirva: quiere decir que en este momento la'
  Write-Host '  maquina no tiene salida, o que se cayo la conexion de la fabrica.'
  Write-Host '  Fijate que el navegador abra cualquier pagina y volve a correr esto.'
} else {
  Write-Host "  EL PUERTO $PuertoBase ESTA BLOQUEADO, pero hay salida a internet." -ForegroundColor Yellow
  Write-Host ''
  Write-Host '  Esto NO frena el proyecto: hay un plan B que manda los datos por el 443,'
  Write-Host '  que es el mismo que usa cualquier pagina web. Da mas trabajo, nada mas.'
  Write-Host ''
  Write-Host '  Si alguien maneja el firewall de la fabrica, vale preguntarle si puede'
  Write-Host "  dejar salir el puerto $PuertoBase hacia $Hosting."
  Write-Host '  Con eso alcanza: no hay que abrir nada hacia adentro.'
}

Write-Host ''
Write-Host '------------------------------------------------------------------------------'
Write-Host '  Sea cual sea el resultado, mandale este archivo a Leandro.' -ForegroundColor White
Write-Host '  El resultado de arriba le dice exactamente que hacer.' -ForegroundColor DarkGray
Write-Host '------------------------------------------------------------------------------'
Write-Host ''
