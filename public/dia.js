// Cargar algo de un día anterior.
//
//   "A los chicos les pasó que se olvidaron de anotar la última tina y me la anotaron
//    hoy. La de ayer, y me la anotaron hoy. (...) Tendrían que poder volver a marcar,
//    por ejemplo, el día anterior y cargar una tina nueva o algo que se hayan olvidado
//    cargar."   [Alexis, 8/12]
//
// Lo que estaban haciendo mientras tanto era cargar lo de ayer como si fuera de hoy, que
// no pierde el dato: lo MUEVE. Ayer queda corto, hoy queda largo, y los dos días quedan
// mal para siempre sin que nada deje rastro.
//
// POR QUÉ ES UN MÓDULO Y NO ESTÁ EN CADA PANTALLA
//
// Porque son SEIS sectores con exactamente el mismo problema —lechería, yogures,
// quesería, saladero, maduración y envasado— y el día es la clase de cosa que, copiada
// seis veces, termina diciendo "ayer" distinto en cada una. Acá vive una sola vez: el
// límite de 30 días, el formato de la fecha, el botón que grita cuando no es hoy, y la
// regla de volver a hoy sola.
//
// EL MARKUP LO PONE ESTE MÓDULO, NO LOS SEIS HTML
//
// El botón del encabezado y el paso de fecha son idénticos en las seis pantallas y no
// tienen nada que decidir. Seis copias en HTML serían seis lugares donde se desincronizan
// —ya pasó con otras cosas— y ninguna de las seis gana nada por tenerlas a mano. Lo
// único que queda en cada HTML es el título del historial, que sí dice algo distinto en
// cada sector.
//
// RECEPCIÓN NO USA ESTO Y ESTÁ BIEN
//
// /recepcion-planilla.html tenía el día primero —por la leche del fin de semana, 1/10— y
// su pantalla es una planilla, no un asistente paso a paso: el botón vive en otro lado y
// el paso ya está en su HTML. Comparte lo que de verdad es común, que son las tres
// funciones de abajo, y no la forma de la pantalla.

import { $, hhmm, botones, horaServidor } from '/comun.js'

// Más atrás que esto no se carga desde la tablet. No es un límite técnico: esto es para
// el olvido de ayer o del fin de semana. Lo más viejo se corrige desde el escritorio,
// mirando el historial. El servidor valida lo mismo, así que la tablet no es la que
// manda acá.
export const TOPE_DIAS_ATRAS = 30

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

// La fecha del día LOCAL, no `toISOString()`: en Argentina éste da el día siguiente
// desde las 21.
export const isoLocal = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// "viernes 12/12". Con el nombre del día adelante a propósito: el operario piensa en
// "el jueves", no en el 11.
export const diaCorto = (iso) => {
  const d = new Date(`${iso}T12:00:00`)
  return `${DIAS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`
}

// El instante que se guarda cuando el día lo eligieron a mano.
//
// MEDIODÍA, y la hora real se pierde. Es a conciencia: nadie se acuerda a las 10 de la
// mañana del lunes de que la tina del viernes salió 15:40, y pedirle la hora a alguien
// que ya se olvidó de cargarla es pedirle que invente un número que después se lee como
// medido. El día sí se sabe, y el día es lo que mueve los totales y la liquidación.
//
// Las 12 y no las 00 porque una medianoche se corre de día con cualquier diferencia de
// huso o de reloj; desde el mediodía no la corre nada. Mismo criterio que `restarDias`
// en el servidor y que la fecha de entrega en recepción.
const mediodiaDe = (iso) => new Date(`${iso}T12:00:00`)

// ---------------------------------------------------------------- el selector

/**
 * Monta el botón de fecha y el paso para elegirla. Devuelve el objeto con el que la
 * pantalla pregunta "¿de qué día estamos cargando?".
 *
 * La pantalla tiene que:
 *   - incluir 'fecha' en su `hacerPasos([...])`, y también en los de pantalla completa
 *   - llamar a `dia.pintar(paso)` desde su `irA`
 *   - sumar `...dia.campos()` al cuerpo que postea
 *   - usar `dia.consulta()` en el fetch de la lista del día
 *   - llamar a `dia.volverAHoy()` en el reinicio completo
 */
export function montarDia({ irA, alCambiar }) {
  let elegido = null // null = hoy
  let pasoActual = null
  // A dónde volver cuando ya eligió. El día se puede cambiar desde cualquier paso, así
  // que el camino de vuelta no es fijo.
  let volverA = null

  armarBoton()
  armarPaso()
  const titulos = [...document.querySelectorAll('[data-dia-titulo]')]
  // El texto original de cada título es el que corresponde a HOY ("Hoy", "hoy",
  // "Cargas anteriores"): se guarda para poder volver a él, en vez de que el módulo
  // invente una palabra que no es la que eligió esa pantalla.
  for (const t of titulos) t.dataset.hoy = t.textContent

  function armarBoton() {
    const b = document.createElement('button')
    b.className = 'btn-txt btn-dia'
    b.id = 'btn-fecha'
    b.textContent = 'Hoy'
    b.addEventListener('click', abrir)
    // Antes de "Cambiar", que es el último de la izquierda. El estado de red queda al
    // final de todo, como en el resto de las pantallas.
    const cambiar = $('btn-reiniciar')
    cambiar.parentNode.insertBefore(b, cambiar)
  }

  function armarPaso() {
    const paso = document.createElement('section')
    paso.className = 'paso'
    paso.id = 'paso-fecha'
    paso.hidden = true
    paso.innerHTML = `
      <p class="pregunta">¿De qué día es lo que vas a cargar?</p>
      <div class="opciones" id="op-fechas"></div>
      <div class="otra-fecha">
        <label for="fecha-libre">¿Otro día?</label>
        <input type="date" id="fecha-libre">
        <button class="btn-obs principal" id="btn-fecha-libre">Usar esta fecha</button>
        <span class="nota-limite" id="limite-fecha"></span>
      </div>`

    // Detrás del último paso de la pantalla, y por lo tanto antes de los totales y del
    // historial, que no son pasos y van siempre al final.
    const pasos = document.querySelectorAll('.paso')
    const ultimo = pasos[pasos.length - 1]
    ultimo.parentNode.insertBefore(paso, ultimo.nextSibling)

    const hoy = new Date()
    const tope = new Date(hoy)
    tope.setDate(tope.getDate() - TOPE_DIAS_ATRAS)
    const input = paso.querySelector('#fecha-libre')
    input.min = isoLocal(tope)
    input.max = isoLocal(hoy)
    input.value = isoLocal(hoy)

    paso.querySelector('#btn-fecha-libre').addEventListener('click', () => {
      const v = input.value
      if (!v || v < input.min || v > input.max) {
        $('limite-fecha').textContent =
          `Esa fecha no se puede: tiene que estar entre el ${diaCorto(input.min)} y hoy.`
        return
      }
      elegir(v)
    })

    // Hoy y los seis días anteriores. Seis cubre la semana entera sin que haya que abrir
    // el calendario, que es el caso real —el olvido de ayer o del fin de semana—; el
    // calendario queda abajo para lo demás.
    const opciones = [{ iso: null, nombre: 'Hoy' }]
    for (let i = 1; i <= 6; i++) {
      const d = new Date(hoy)
      d.setDate(d.getDate() - i)
      const iso = isoLocal(d)
      opciones.push({ iso, nombre: i === 1 ? `Ayer · ${diaCorto(iso)}` : diaCorto(iso) })
    }
    botones($('op-fechas'), opciones, (o) => elegir(o.iso), (o) => o.nombre)
  }

  function abrir() {
    if (pasoActual !== 'fecha') volverA = pasoActual
    $('fecha-libre').value = elegido ?? isoLocal(new Date())
    const tope = new Date()
    tope.setDate(tope.getDate() - TOPE_DIAS_ATRAS)
    $('limite-fecha').textContent =
      `Desde el ${diaCorto(isoLocal(tope))} en adelante. Para algo más viejo, se corrige desde el escritorio.`
    irA('fecha')
  }

  function elegir(iso) {
    elegido = iso === isoLocal(new Date()) ? null : iso
    irA(volverA ?? 'operario')
    alCambiar?.()
  }

  return {
    get iso() {
      return elegido
    },
    esHoy: () => elegido === null,

    // Para el fetch de la lista: sin esto el operario carga la tina de ayer y no la ve
    // en ningún lado, que es la forma más rápida de que la cargue dos veces.
    consulta: () => (elegido ? `?fecha=${elegido}` : ''),

    // Lo que se suma al cuerpo del POST. Vacío cuando es hoy: así un registro normal
    // viaja exactamente igual que antes de todo esto.
    campos: () => (elegido ? { fecha: mediodiaDe(elegido).toISOString() } : {}),

    // El instante que va a quedar guardado. La pantalla lo usa para la fila optimista,
    // de modo que lo que se ve sea lo que se guardó.
    momento: () => (elegido ? mediodiaDe(elegido) : horaServidor()),

    // Lo que va en grande en el "✓ REGISTRADO": la hora, o el DÍA cuando no es hoy.
    //
    // No las dos cosas. En un registro atrasado las 12:00 son inventadas —ver
    // `mediodiaDe`— y un número grande y preciso en la pantalla de confirmación es
    // exactamente lo que alguien lee como medido. El día sí es un dato, y además es el
    // que el operario necesita confirmar en ese momento: "sí, esto es lo del sábado".
    sello: (fecha) => (elegido ? diaCorto(elegido) : hhmm(fecha)),

    // Para las migas. null cuando es hoy: el día normal no merece una miga.
    etiqueta: () => (elegido ? diaCorto(elegido) : null),

    pintar(paso) {
      pasoActual = paso
      const b = $('btn-fecha')
      b.textContent = elegido ? diaCorto(elegido) : 'Hoy'
      b.classList.toggle('otro-dia', Boolean(elegido))
      // En la confirmación no: ahí el registro ya se guardó y cambiarle el día no haría
      // nada. Y en el propio paso de fecha, obviamente, tampoco.
      b.hidden = paso === 'listo' || paso === 'fecha'

      for (const t of titulos) t.textContent = elegido ? diaCorto(elegido) : t.dataset.hoy
    },

    // VOLVER A HOY SOLO, en cada reinicio completo.
    //
    // Es la misma razón por la que la tablet vuelve a preguntar el nombre: son puestos
    // compartidos colgados de la pared. Una tablet que quedó en "jueves" y nadie lo nota
    // mete el resto del día en el día equivocado, y eso es peor que el olvido que esto
    // vino a arreglar. Cargar dos cosas de ayer cuesta dos toques más; no volver sola
    // cuesta un día entero de producción mal fechada.
    volverAHoy() {
      if (elegido === null) return
      elegido = null
      alCambiar?.()
    },
  }
}
