// El candado de la tablet: un PIN por sector, una vez por día.
//
//   "al iniciar la mañana se ingrese un pin para desbloquear la tablet de yogures, la
//    tablet de lechería, la tablet de quesería, la tablet de laboratorio. Cada una de
//    esas tablets va a iniciar el día bloqueada."     — Leandro, 28/12/2026
//
// El diseño entero está en docs/22-pines-de-sector.md. Tres cosas que conviene saber
// antes de tocar este archivo:
//
// 1. SE VERIFICA ACÁ, NO EN EL SERVIDOR. Las tablets funcionan sin red y la planta
//    carga igual con el WiFi caído. Si el PIN necesitara al servidor, la mañana que se
//    cae la red no se desbloquea ninguna tablet y la fábrica entera deja de registrar:
//    el remedio sería peor que la enfermedad.
//
// 2. POR LO TANTO NO ES UNA CONTRASEÑA. El PIN viaja en el catálogo en claro y cualquiera
//    con las herramientas del navegador lo lee. Es un badén, no una reja: evita que el de
//    saladero cargue en la tablet de lechería porque pasaba por ahí, y nada más. Para
//    cerrar de verdad están los usuarios del escritorio, que sí tienen contraseña.
//
// 3. NO FRENA LA COLA. Lo que quedó sin enviar se sigue mandando con la pantalla trabada.
//    Los registros de ayer no pueden quedar de rehenes de que alguien escriba el PIN.
//
// POR QUÉ "INICIA EL DÍA BLOQUEADA" NO ES "BLOQUEADA AL PRENDER"
//
// Las tablets están amuradas y siempre enchufadas: no se reinician nunca. No hay un
// arranque donde colgar el bloqueo. Lo que hay es el cambio de FECHA en la zona de la
// fábrica, que es lo que la planta llama "la mañana".

import { horaServidor, sincronizar } from '/comun.js'

const clave = (sector) => `fb.candado.${sector}`

// El día de la fábrica, no el del reloj de la tablet.
//
// `horaServidor()` ya corrige el desfasaje contra el servidor —las tablets amuradas se
// desconfiguran y nadie las mira— y la zona viene en el catálogo. Si el catálogo es
// viejo y no la trae, cae a la del dispositivo, que en esta planta es la misma.
//
// 'sv-SE' da AAAA-MM-DD, que es el único formato que compara bien como texto.
const diaDeHoy = (zona) => {
  try {
    return horaServidor().toLocaleDateString('sv-SE', zona ? { timeZone: zona } : undefined)
  } catch {
    return horaServidor().toLocaleDateString('sv-SE')
  }
}

function leerGuardado(sector) {
  try {
    const crudo = localStorage.getItem(clave(sector))
    return crudo ? JSON.parse(crudo) : null
  } catch {
    // localStorage lleno, JSON roto, modo privado: cualquiera de esas vuelve a pedir el
    // PIN, que es el lado seguro de equivocarse. Teclear cuatro dígitos de más es una
    // molestia; dejar la tablet abierta cuando no corresponde es el bug.
    return null
  }
}

/**
 * ¿Hay que pedir el PIN?
 *
 * Se vuelve a pedir si pasa CUALQUIERA de estas:
 *
 *   - cambió el día          → "la tablet inicia la mañana bloqueada"
 *   - cambió el PIN          → la llave vieja no abre, hay que ir a decirle el nuevo
 *                              al sector
 *   - `desde` se movió       → Alexis la trabó a mano, "cuando él lo quiera"
 *
 * Las tres son la misma pregunta —¿este desbloqueo sigue valiendo?— y por eso se
 * responden en un solo lugar y no en tres.
 */
function hayQuePedir(candado, guardado, hoy) {
  if (!guardado) return true
  if (guardado.dia !== hoy) return true
  if (guardado.pin !== candado.pin) return true
  // Comparación de ISO como texto: ordenan igual que cronológicamente.
  if (candado.desde && (!guardado.cuando || guardado.cuando < candado.desde)) return true
  return false
}

/**
 * Traba la pantalla hasta que alguien escriba el PIN del sector.
 *
 * Devuelve una promesa que se resuelve cuando se desbloqueó. Si el sector no tiene PIN
 * cargado —el estado inicial de toda la planta— vuelve en el acto y no se ve nada.
 *
 * Va DESPUÉS de cargarCatalogo y ANTES de dibujar la pantalla, en las nueve tablets.
 */
export async function exigirPin(catalogo, sector) {
  const candado = catalogo?.candado
  if (!candado?.pin) return

  const hoy = diaDeHoy(catalogo?.zona)
  if (!hayQuePedir(candado, leerGuardado(sector), hoy)) return

  // LA COLA SE SIGUE VACIANDO CON LA PANTALLA TRABADA.
  //
  // Sin await y sin romper nada si falla: esto no es parte de desbloquear, es trabajo
  // de ayer que tiene que llegar igual. Si lo esperáramos, una tablet con red lenta se
  // quedaría mirando el candado sin poder teclear.
  sincronizar().catch(() => {})

  await pedirPin(candado.pin, candado.nombre ?? sector)

  try {
    localStorage.setItem(
      clave(sector),
      JSON.stringify({ pin: candado.pin, dia: hoy, cuando: horaServidor().toISOString() }),
    )
  } catch {
    // Si no se pudo guardar, la tablet va a volver a pedir el PIN en la próxima carga.
    // Molesto, pero no rompe nada y es preferible a no abrir.
  }
}

// ---------------------------------------------------------------- la pantalla

// Se dibuja desde acá y no desde nueve HTML por lo mismo que el día en dia.js: son nueve
// pantallas con exactamente el mismo candado y nada que decidir. Nueve copias serían
// nueve lugares donde se desincronizan.
//
// El teclado usa las clases `.teclado` y `.tecla` que ya existen, y eso no es cosmético:
// el manejador de teclado físico de comun.js busca el `.teclado` visible y traduce
// dígitos, Backspace y Enter a clicks sobre esos botones. Las tablets tienen teclado
// amurado al lado, así que el PIN se puede tipear además de tocar.
function pedirPin(correcto, nombre) {
  return new Promise((resolver) => {
    const fondo = document.createElement('div')
    fondo.className = 'candado'
    fondo.innerHTML = `
      <div class="candado-caja">
        <div class="candado-titulo"></div>
        <div class="candado-bajada">Escribí el PIN del sector para empezar el día</div>
        <div class="candado-puntos">—</div>
        <div class="candado-error">PIN incorrecto</div>
        <div class="teclado"></div>
      </div>`
    const caja = fondo.querySelector('.candado-caja')
    // textContent y no interpolación: el nombre lo pone el servidor, pero la regla de la
    // casa es que nada que venga de afuera se escriba como HTML.
    fondo.querySelector('.candado-titulo').textContent = nombre.toUpperCase()
    document.body.append(fondo)

    const puntos = fondo.querySelector('.candado-puntos')
    const error = fondo.querySelector('.candado-error')
    const teclado = fondo.querySelector('.teclado')
    let valor = ''

    const pintar = () => {
      // Un punto por dígito tecleado. No se muestra el número: no por secreto —el PIN no
      // lo es— sino porque arriba de la tablet hay gente y el PIN es del sector, no de
      // quien está parado adelante.
      puntos.textContent = valor ? '●'.repeat(valor.length) : '—'
      puntos.classList.toggle('vacio', !valor)
      ok.disabled = valor.length < 4
    }

    const probar = () => {
      if (valor !== correcto) {
        error.classList.add('visible')
        caja.classList.add('temblar')
        setTimeout(() => caja.classList.remove('temblar'), 420)
        valor = ''
        pintar()
        return
      }
      fondo.remove()
      resolver()
    }

    const tecla = (n) => {
      error.classList.remove('visible')
      if (n === 'borrar') valor = valor.slice(0, -1)
      else if (valor.length < 8) valor += n
      pintar()
    }

    for (const n of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) {
      const b = document.createElement('button')
      b.className = 'tecla'
      b.textContent = n
      b.onclick = () => tecla(n)
      teclado.append(b)
    }
    const borrar = document.createElement('button')
    borrar.className = 'tecla borrar'
    borrar.textContent = '⌫'
    borrar.onclick = () => tecla('borrar')

    const cero = document.createElement('button')
    cero.className = 'tecla'
    cero.textContent = '0'
    cero.onclick = () => tecla('0')

    const ok = document.createElement('button')
    ok.className = 'tecla ok'
    ok.textContent = 'ENTRAR'
    ok.onclick = probar

    teclado.append(borrar, cero, ok)
    pintar()
  })
}
