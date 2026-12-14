// Pantalla de inicio para una tablet que atiende MAS DE UN SECTOR.
//
// Queseria y saladero estan uno al lado del otro y no siempre justifican dos tablets.
// Esta pantalla pregunta a cual se va, y cada sector sigue teniendo exactamente el mismo
// flujo que si tuviera su tablet propia: no se toca nada de como se carga.
//
// La vuelta es el otro lado de lo mismo: cada sector recibe en la URL a donde volver y
// muestra el boton INICIO en su primer paso. Desde mas adentro no, porque irse a mitad
// de una carga perderia lo tecleado.
//
// QUE SECTORES OFRECE se decide en la URL del kiosco:
//
//   /planta.html                               -> queseria y saladero
//   /planta.html?sectores=envasado,maduracion  -> los que diga
//
// Va por URL y no por configuracion en la base porque es una decision de ESTA tablet, no
// de la fabrica: puede haber una compartida y tres dedicadas al mismo tiempo, y una
// opcion global no sabria distinguirlas.

import { $, red, pintarEstado, sincronizar, registrarSW, botones, SALAS } from '/comun.js'

const SECTORES = {
  recepcion: { nombre: 'Recepción', detalle: 'Leche cruda que entra', url: '/recepcion.html' },
  lecheria: { nombre: 'Lechería', detalle: 'Pallets de leche', url: '/lecheria.html' },
  yogures: { nombre: 'Yogures', detalle: 'Pallets y bins de yogur', url: '/yogures.html' },
  queseria: { nombre: 'Quesería', detalle: 'Tinas y piezas producidas', url: '/queseria.html' },
  saladero: { nombre: 'Saladero', detalle: 'Entrada y salida de sal', url: '/saladero.html' },
  envasado: { nombre: 'Envasado', detalle: 'Piezas envasadas', url: '/envasado.html' },
  maduracion: { nombre: 'Maduración', detalle: 'Entrada y salida de cámara', url: '/maduracion.html' },
  pedidos: { nombre: 'Armado de pedidos', detalle: 'Armar, pesar y cerrar', url: '/pedidos.html' },
}

// Lo que pidio el cliente: una tablet para queseria y saladero.
//
// La otra combinacion que la fabrica ya necesita es yogures + lecheria: en la sala del
// yogur tambien se envasa leche ("tambien ahi se elabora leche en esas maquinas. Asi que
// tambien tendriamos que tener para armar pallets de cajones y cajas a veces tambien",
// Alexis 10/11). No hace falta tocar nada: esa tablet se abre en
// /planta.html?sectores=yogures,lecheria y queda con las dos.
const POR_DEFECTO = ['queseria', 'saladero']

const pedidos = new URLSearchParams(location.search).get('sectores')
const sinLimpiar = (pedidos ? pedidos.split(',') : POR_DEFECTO).map((c) => c.trim()).filter(Boolean)
const claves = sinLimpiar.filter((c) => SECTORES[c])

// Si la URL trae puras claves inventadas, mejor volver al default que dejar la pantalla
// vacia: una tablet amurada sin botones no tiene como salir de ahi.
const elegidos = claves.length ? claves : POR_DEFECTO

// EN QUE SALA ESTA ESTA TABLET, que no es lo mismo que que sectores atiende.
//
// En la sala del yogur tambien se envasa leche, asi que esta tablet y la exclusiva de
// lecheria cargan las dos en el mismo lado. Sin esto, el operario del yogur abria su
// panel y veia los pallets de la otra sala mezclados con el suyo ("no me gusta que
// aparezca en la tablet compartida con yogurt los pallets que van haciendo en la otra
// tablet", Alexis 14/12).
//
//   /planta.html?sectores=yogures,lecheria&sala=yogures
//
// Viaja a la pantalla del sector en su URL, igual que `volver`. Si no viene, cada
// pantalla asume lecheria, que es la sala de la tablet que NO pasa por aca.
const salaCruda = new URLSearchParams(location.search).get('sala')
const sala = SALAS.includes(salaCruda) ? salaCruda : null

// UN NOMBRE MAL ESCRITO NO SE PUEDE COMER UN SECTOR EN SILENCIO.
//
// `?sectores=yogur,lecheria` —en singular— dejaba la pantalla con Lecheria sola, sin
// error ni aviso. En una tablet amurada eso es medio sector sin poder cargar y nadie
// sabiendo por que, hasta que alguien se acuerde de mirar la URL del kiosco.
//
// El aviso queda a la vista y no bloquea: los sectores que SI se entendieron siguen
// funcionando, que es lo que la planta necesita mientras tanto.
const avisos = []

const desconocidos = sinLimpiar.filter((c) => !SECTORES[c])
if (desconocidos.length) {
  const cuales = desconocidos.map((c) => `«${c}»`).join(', ')
  avisos.push(
    `No reconocí ${cuales} en la dirección de esta tablet` +
      (claves.length ? '.' : ', así que abrí con los sectores por defecto.') +
      ` Los nombres válidos son: ${Object.keys(SECTORES).join(', ')}.`,
  )
}

// Una sala mal escrita es peor que un sector mal escrito: no se nota. La tablet sigue
// andando, pero guarda y cuenta como si estuviera en la otra sala, que es exactamente el
// problema que esto vino a resolver. Por eso tambien se avisa a la vista.
if (salaCruda && !sala) {
  avisos.push(
    `No reconocí «${salaCruda}» como sala, así que esta tablet va a guardar y contar ` +
      `como ${SALAS[0]}. Las salas válidas son: ${SALAS.join(', ')}.`,
  )
}

if (avisos.length) {
  const aviso = $('aviso-sectores')
  aviso.textContent = avisos.join(' ')
  aviso.hidden = false
}

// A donde vuelve cada sector: a ESTA url, con los mismos sectores. Asi la vuelta
// reconstruye la misma pantalla y no una generica.
const volver = encodeURIComponent(location.pathname + location.search)

// EL ICONO INSTALADO TIENE QUE ABRIR DONDE ABRE ESTA PANTALLA.
//
// Estas tablets se instalan como PWA para ir a pantalla completa, y el `start_url` del
// manifiesto es lo que decide donde abre el icono. El manifiesto estatico pide
// /planta.html pelado, o sea el default (queseria y saladero): la direccion correcta
// funcionaba hasta que alguien instalaba la app, y ahi la tablet del yogur amanecia en
// otro sector. Se reescribe el link ANTES de que Chrome ofrezca instalar.
//
// Si la tablet ya estaba instalada de antes, hay que desinstalar y volver a instalar:
// el start_url queda congelado en el momento de instalar.
const ligaManifiesto = document.querySelector('link[rel="manifest"]')
if (ligaManifiesto) {
  // La sala va en el start_url por lo mismo que los sectores: si el icono instalado
  // abriera sin ella, la tablet compartida amaneceria contando la sala equivocada.
  ligaManifiesto.href =
    `/manifest.json?para=planta&sectores=${elegidos.join(',')}` + (sala ? `&sala=${sala}` : '')
}

// Mismo formato de tarjeta que los envases de lecheria: titulo grande y una linea chica
// abajo. El operario ya vio esa forma en otra pantalla.
botones(
  $('op-sectores'),
  elegidos.map((c) => ({ id: c, ...SECTORES[c] })),
  (s) => {
    location.href = `${s.url}?volver=${volver}${sala ? `&sala=${sala}` : ''}`
  },
  (s) => {
    const chico = document.createElement('small')
    chico.style.cssText = 'display:block;font-size:15px;font-weight:600;opacity:.65;margin-top:6px'
    chico.textContent = s.detalle
    return [document.createTextNode(s.nombre), chico]
  },
)

pintarEstado()
// Sincroniza al pasar por acá: la tablet vuelve al inicio entre carga y carga, así que
// es el momento natural para vaciar la cola si volvió la red.
red.alCambiar = () => {}
await sincronizar()
registrarSW()
