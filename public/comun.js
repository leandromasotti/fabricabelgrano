// Lo que comparten las tres pantallas de planta: cola offline, estado de red,
// reloj corregido y los helpers de pasos y botones.
// Regla de oro: el operario nunca pierde un registro. Si no hay red se encola,
// si la tablet se apaga la cola sobrevive, si se reenvia no se duplica.

export const $ = (id) => document.getElementById(id)

export const hhmm = (d) =>
  new Date(d).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })

// El tiempo transcurrido escala solo: minutos, horas, días.
//
// Sin esto la pantalla decía cosas como "hace 2232 h" y "655 h 42", que obligan a
// dividir por 24 de cabeza. En el saladero lo que importa son horas (una tina espera
// un rato); en maduración y en la cámara de desnudo lo que importa son días. Una sola
// función que cambia de unidad sirve para los dos casos sin decidirlo en cada pantalla.
//
// A partir de 2 días se dejan de mostrar las horas: si algo lleva 93 días esperando,
// que sean 93 días y 4 horas no cambia ninguna decisión.
export function transcurrido(minutos) {
  if (minutos == null) return '—'
  if (minutos < 60) return `${minutos} min`

  const dias = Math.floor(minutos / 1440)
  if (dias >= 2) return `${dias} días`

  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`
}

// ---------------------------------------------------------------- id de registro
// El `client_id` que viaja con cada registro: es la clave con la que el servidor
// descarta duplicados cuando la cola reenvia algo que ya habia llegado. Sin id no hay
// registro, asi que esta funcion no puede fallar nunca.
//
// POR QUE NO ES `crypto.randomUUID()` A SECAS. Esa funcion existe solo en "contexto
// seguro": https:// o localhost. La fabrica abre las tablets en
// http://192.168.100.254:3000 — una IP sobre http simple NO es contexto seguro, asi que
// ahi `crypto.randomUUID` ni siquiera esta definida y grabar reventaba con
// "crypto.randomUUID is not a function". En la maquina del desarrollador, sobre
// localhost, andaba perfecto: por eso no aparecio hasta estar instalado en planta.
//
// `crypto.getRandomValues` SI esta disponible sobre http, asi que el respaldo arma el
// UUID v4 a mano con la misma entropia. Math.random queda de ultimo recurso para un
// navegador sin Web Crypto; es peor azar, pero un id repetido es un riesgo remoto y no
// grabar es una perdida segura.
export function nuevoId() {
  if (typeof crypto !== 'undefined') {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()

    if (typeof crypto.getRandomValues === 'function') {
      const b = crypto.getRandomValues(new Uint8Array(16))
      b[6] = (b[6] & 0x0f) | 0x40 // version 4
      b[8] = (b[8] & 0x3f) | 0x80 // variante RFC 4122
      const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
    }
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

// ---------------------------------------------------------------- cola offline
// localStorage y no IndexedDB a proposito: son registros de ~100 bytes y el codigo
// entra en 20 lineas. Si algun dia hay que guardar fotos, se cambia solo aca.

const COLA = 'fb.cola.v2'

export const cola = {
  leer: () => JSON.parse(localStorage.getItem(COLA) ?? '[]'),
  guardar: (items) => localStorage.setItem(COLA, JSON.stringify(items)),
  agregar(item) {
    cola.guardar([...cola.leer(), item])
  },
  quitar(clientId) {
    cola.guardar(cola.leer().filter((i) => i.cuerpo.client_id !== clientId))
  },
  // Corregir algo que todavia no se sincronizo. Sin esto, arreglar un pallet cargado
  // sin red significaria anularlo y volver a cargarlo entero.
  actualizar(clientId, cambios) {
    const items = cola.leer()
    const i = items.findIndex((x) => x.cuerpo.client_id === clientId)
    if (i === -1) return false
    items[i] = { ...items[i], cuerpo: { ...items[i].cuerpo, ...cambios } }
    cola.guardar(items)
    return true
  },
}

// ---------------------------------------------------------------- red

export const red = {
  hay: navigator.onLine,
  offsetReloj: 0, // ms de desfasaje entre la tablet y el servidor
  alCambiar: () => {},
}

// La hora de una tablet amurada se desconfigura y nadie la mira, y aca el horario
// es un dato de proceso. Usamos el offset medido contra el servidor.
export const horaServidor = () => new Date(Date.now() + red.offsetReloj)

export function pintarEstado() {
  const pendientes = cola.leer().length
  $('estado').classList.toggle('sin-red', !red.hay)
  $('estado-txt').textContent = !red.hay
    ? pendientes
      ? `Sin conexión · ${pendientes} sin enviar`
      : 'Sin conexión'
    : pendientes
      ? `Enviando ${pendientes}…`
      : 'En línea'
}

export async function postear(ruta, cuerpo) {
  const res = await fetch(ruta, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(cuerpo),
  })
  // 4xx no es un problema de red: reintentarlo no lo va a arreglar nunca.
  if (res.status >= 400 && res.status < 500) {
    const detalle = await res.json().catch(() => ({}))
    const e = new Error(detalle.error ?? 'rechazado')
    e.definitivo = true
    e.detalle = detalle
    throw e
  }
  if (!res.ok) throw new Error(`servidor respondió ${res.status}`)
  return res.json()
}

// Vacia la cola en orden. Un fallo de red corta el intento y deja el resto para la
// proxima: reintentar en desorden mezclaria los horarios del turno.
export async function sincronizar() {
  if (!red.hay) return
  for (const item of cola.leer()) {
    try {
      await postear(item.ruta, item.cuerpo)
      cola.quitar(item.cuerpo.client_id)
    } catch (e) {
      // Si el servidor lo rechaza por invalido, sacarlo: si no, tranca la cola para siempre.
      if (e.definitivo) cola.quitar(item.cuerpo.client_id)
      else {
        red.hay = false
        break
      }
    }
  }
  pintarEstado()
  red.alCambiar()
}

window.addEventListener('online', () => {
  red.hay = true
  pintarEstado()
  sincronizar()
})
window.addEventListener('offline', () => {
  red.hay = false
  pintarEstado()
})

// ---------------------------------------------------------------- catalogo

export async function cargarCatalogo(sector) {
  const clave = `fb.catalogo.${sector}`
  try {
    const res = await fetch(`/api/catalogo?sector=${sector}`)

    // UN 503 NO ES UN CATALOGO, Y ESTO COSTO CARO.
    //
    // Sin red, el service worker contesta `{}` con estado 503 (ver public/sw.js). `fetch`
    // NO tira con un 503 —solo tira si no hay respuesta— asi que ese `{}` entraba como si
    // fuera un catalogo bueno: se guardaba ENCIMA del guardado, y la pantalla se quedaba
    // sin operarios, sin marcas y sin nada. Peor todavia: la copia buena ya estaba pisada,
    // asi que la tablet seguia rota hasta que un pedido saliera bien.
    //
    // Justo la manana sin WiFi, que es la unica para la que existe todo este cache.
    if (!res.ok) throw new Error(`catalogo: ${res.status}`)
    const data = await res.json()

    // Y si alguna vez vuelve un 200 con el cuerpo cambiado —un proxy de por medio, un
    // deploy a medio hacer—, tampoco se pisa lo guardado. Un catalogo sin operarios no
    // sirve para cargar nada, asi que es mejor el de ayer que ninguno.
    if (!Array.isArray(data.operarios)) throw new Error('catalogo incompleto')

    red.offsetReloj = new Date(data.serverTime).getTime() - Date.now()
    localStorage.setItem(clave, JSON.stringify(data))
    red.hay = true
    return data
  } catch {
    red.hay = false
    const guardado = localStorage.getItem(clave)
    if (!guardado) throw new Error('sin catálogo y sin conexión')
    return JSON.parse(guardado)
  }
}

// ---------------------------------------------------------------- UI

export function botones(contenedor, items, alTocar, etiqueta = (i) => i.nombre) {
  contenedor.replaceChildren(
    ...items.map((item) => {
      const b = document.createElement('button')
      b.className = 'opcion'
      const partes = etiqueta(item)
      if (typeof partes === 'string') {
        b.textContent = partes
      } else {
        b.append(...partes)
      }
      b.addEventListener('click', () => alTocar(item))
      return b
    })
  )
}

// EN QUE SALA ESTA ESTA TABLET.
//
// En la sala del yogur tambien se envasa leche, asi que hay DOS tablets cargando pallets
// de leche y cada una tiene que ver SOLO los suyos: si en el dia hay 10 pallets y 9 son
// de la sala de leche, el operario del yogur tiene que ver 1. Ver el comentario largo en
// server/index.js, que es donde se filtra.
//
// Va en la URL del kiosco y no en la configuracion de la fabrica por lo mismo que
// `?sectores=`: es una decision de ESTA tablet, y puede haber varias distintas a la vez.
//
// Por defecto lecheria, asi que la tablet exclusiva no necesita que nadie le toque la
// URL; la compartida se abre con `&sala=yogures`.
export const SALAS = ['lecheria', 'yogures']

export const salaDeLaTablet = () => {
  const pedida = new URLSearchParams(location.search).get('sala')
  return SALAS.includes(pedida) ? pedida : SALAS[0]
}

// El historial del dia: se muestra solo si la configuracion lo pide.
//
// Arranca apagado. En una tablet amurada, la lista de lo que cargaron otros compite con
// el boton que hay que tocar, y la pantalla existe para REGISTRAR, no para consultar.
// Para consultar esta /app/consulta, en una computadora y con filtros de verdad.
//
// Lo decide el catalogo, que ya se pide al arrancar. Si no dice nada —catalogo viejo en
// localStorage de antes de que existiera la opcion— se asume apagado, que es el default.
let mostrarHistorial = false

export function configurarTablet(catalogo) {
  mostrarHistorial = catalogo?.opciones?.historial === true
  const historial = document.querySelector('.historial')
  if (historial && !mostrarHistorial) historial.hidden = true
}

// Algunos pasos necesitan toda la pantalla (la grilla de 17 quesos, el teclado
// numerico, el carton de confirmacion). En esos, el historial se oculta: en una tablet
// amurada y con guantes nadie descubre que hay que scrollear adentro de un panel, asi
// que lo que no entra directamente no existe.
//
// La confirmacion entro a esta lista por un problema real de planta (14/12): el carton
// no entraba en el alto util de la tablet, y los paneles de abajo —que se pintan
// despues en el DOM— quedaban ENCIMA de los botones. Se veian, pero el toque se lo
// comia el panel. Durante ese medio minuto no se pierde nada: el detalle de la ultima
// carga ya esta impreso en el carton verde, y los paneles vuelven con SEGUIR.
export function hacerPasos(nombres, pantallaCompleta = []) {
  return (cual) => {
    for (const n of nombres) $(`paso-${n}`).hidden = n !== cual
    const completa = pantallaCompleta.includes(cual)

    // El boton de volver al inicio aparece SOLO en el primer paso.
    //
    // Irse a mitad de una carga perderia lo tecleado, y en una pantalla que se opera con
    // guantes el toque equivocado pasa. En el primer paso no hay nada que perder, y para
    // salir desde mas adentro ya esta "Cambiar", que vuelve justamente ahi.
    const inicio = document.getElementById('btn-inicio')
    if (inicio) inicio.hidden = cual !== nombres[0]

    const historial = document.querySelector('.historial')
    // Las dos condiciones se combinan: la opcion decide si existe, el paso decide si
    // estorba. Con la opcion apagada no hay paso que lo vuelva a mostrar.
    if (historial) historial.hidden = !mostrarHistorial || completa

    // Los totales NO dependen de la opcion, solo del paso.
    //
    // La opcion se llama "mostrar el detalle de cargas anteriores" y eso es lo que
    // apaga: la lista. Los totales son otra cosa — son el carton que el operario tenia
    // colgado para saber como venia, y apagarlos junto con la lista fue justamente lo
    // que dejo a la gente sin referencia. En los pasos a pantalla completa se ocultan
    // igual, porque ahi cada pixel se lo sacan a los botones.
    const totales = document.querySelector('.totales')
    if (totales) totales.hidden = completa
  }
}

export function pintarMigas(partes) {
  $('migas').replaceChildren(
    ...partes.filter(Boolean).flatMap((texto, i) => {
      const span = document.createElement('span')
      span.className = 'miga'
      span.textContent = texto
      if (i === 0) return [span]
      const sep = document.createElement('span')
      sep.className = 'miga-sep'
      sep.textContent = '·'
      return [sep, span]
    })
  )
}

// Cuenta regresiva del DESHACER. Cubre el error real ("toque el boton de al lado")
// sin obligarnos a definir todavia un modelo de permisos.
export function cuentaRegresiva(segundos, elSpan, alTerminar) {
  let quedan = segundos
  elSpan.textContent = quedan
  const t = setInterval(() => {
    quedan -= 1
    elSpan.textContent = quedan
    if (quedan <= 0) {
      clearInterval(t)
      alTerminar()
    }
  }, 1000)
  return t
}

export function registrarSW() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
}

// ---------------------------------------------------------------- teclado fisico
//
// Las tablets van a tener teclado, y en algunos puestos un pad numerico. Hasta acá todo
// era solo tactil: tipear los litros con el pad no hacia nada.
//
// NO se duplica la logica de carga. Se busca el teclado QUE ESTA EN PANTALLA y se le
// hace .click() al boton que corresponde, asi que teclear y tocar ejecutan exactamente
// el mismo codigo. Es lo que hace imposible que una via acepte algo que la otra no, que
// es como se arruinan estas cosas.
//
// Vive en comun.js y se engancha al cargar el modulo, no con una llamada por tablet: ya
// pasó con el boton de volver al inicio que se agregue a seis pantallas y se olvide en
// dos. Todas las tablets importan comun.js, asi que todas lo tienen.

const esDigito = (k) => k.length === 1 && k >= '0' && k <= '9'

// El que se ve. `offsetParent` es null para lo que esta oculto, que es como los pasos se
// esconden. Nunca hay dos teclados visibles a la vez.
const tecladoVisible = (selector) =>
  [...document.querySelectorAll(selector)].find((n) => n.offsetParent !== null) ?? null

document.addEventListener('keydown', (e) => {
  // Ctrl+R, Alt+Tab y companía siguen siendo del navegador.
  if (e.ctrlKey || e.altKey || e.metaKey) return
  // Hoy las tablets no tienen ningun campo de texto, pero si alguna vez tienen uno,
  // escribir ahi no tiene que terminar tocando botones.
  if (e.target?.closest?.('input, textarea, select')) return

  const numerico = tecladoVisible('.teclado')
  const letras = tecladoVisible('.teclado-letras')
  const activo = numerico ?? letras
  if (!activo) return

  const botones = [...activo.querySelectorAll('button')]
  const tocar = (b) => {
    if (!b || b.disabled) return
    // preventDefault importa: sin el, Backspace puede navegar hacia atras y Enter
    // disparar dos veces. En una tablet amurada, salir de la pagina es un problema.
    e.preventDefault()
    b.click()
  }

  if (e.key === 'Backspace') {
    return tocar(botones.find((b) => b.classList.contains('borrar')))
  }

  if (e.key === 'Enter') {
    // En el numerico el OK esta adentro del teclado; en el de letras, GUARDAR esta
    // afuera, al lado del texto que se va escribiendo.
    // En el numerico el OK esta adentro del teclado. En el de letras esta AFUERA, en el
    // paso, asi que se lo busca ahi y no por un id fijo: hay mas de un paso con teclado
    // de letras y un id fijo aprieta siempre el mismo, este o no en pantalla.
    return tocar(
      numerico
        ? activo.querySelector('.ok, .agregar')
        : activo.closest('.paso')?.querySelector('.btn-obs.principal'),
    )
  }

  if (numerico && esDigito(e.key)) {
    return tocar(botones.find((b) => b.textContent === e.key))
  }

  if (letras) {
    if (e.key === ' ') return tocar(botones.find((b) => b.classList.contains('ancha')))
    // La ñ incluida: el teclado en pantalla la tiene y el fisico tambien.
    if (/^[a-zñáéíóúü]$/i.test(e.key)) {
      const L = e.key.toUpperCase()
      return tocar(botones.find((b) => b.textContent === L))
    }
  }
})

// ---------------------------------------------------------------- volver al inicio
//
// Una tablet puede atender MAS DE UN SECTOR: queseria y saladero estan uno al lado del
// otro y no siempre justifican dos tablets. En ese caso se abre /planta.html, que
// pregunta a cual se va, y cada sector recibe en la URL a donde volver.
//
// Va por query y no por configuracion a proposito: asi la MISMA pagina sirve para una
// tablet dedicada (se abre /queseria.html y no hay boton de volver, porque no hay a
// donde) y para una compartida (se abre /queseria.html?volver=/planta.html y aparece).
// Lo decide la URL del kiosco, que es justo donde se decide que hace cada tablet.

export function configurarVuelta() {
  const btn = document.getElementById('btn-inicio')
  if (!btn) return
  const destino = new URLSearchParams(location.search).get('volver')
  // Solo rutas de este mismo sitio. `//otro.com` es una URL absoluta disfrazada de
  // ruta, asi que se descarta explicitamente.
  const seguro = destino?.startsWith('/') && !destino.startsWith('//') ? destino : null
  if (!seguro) {
    btn.remove()
    return
  }
  btn.onclick = () => {
    location.href = seguro
  }
}

// ---------------------------------------------------------------- teclado de letras
//
// El unico teclado alfabetico del sistema. Todo lo demas se toca, y esta bien que asi
// sea: con guantes y las manos mojadas, escribir es lento y se equivoca.
//
// Por eso NO esta en el camino de nadie. Se llega solo si el operario decide que la
// observacion no entra en ninguno de los motivos, que es el caso raro. El camino normal
// —"cortada"— es un toque.
//
// Distribucion QWERTY porque es la que la gente reconoce, aunque para textos cortos el
// alfabetico seria mas rapido de barrer con la vista: aprender una distribucion nueva
// cuesta mas que lo que ahorra.

const FILAS_TECLADO = ['qwertyuiop', 'asdfghjklñ', 'zxcvbnm']

export function armarTecladoLetras(nodo, alCambiar, opciones = {}) {
  const { maximo = 200 } = opciones
  let texto = ''

  const escribir = (t) => {
    texto = t.slice(0, maximo)
    alCambiar(texto)
  }

  nodo.replaceChildren()
  for (const fila of FILAS_TECLADO) {
    const f = document.createElement('div')
    f.className = 'fila-teclas'
    for (const letra of fila) {
      const b = document.createElement('button')
      b.className = 'tecla-letra'
      b.textContent = letra.toUpperCase()
      b.onclick = () => escribir(texto + letra.toUpperCase())
      f.append(b)
    }
    nodo.append(f)
  }

  const ultima = document.createElement('div')
  ultima.className = 'fila-teclas'

  const espacio = document.createElement('button')
  espacio.className = 'tecla-letra ancha'
  espacio.textContent = 'ESPACIO'
  espacio.onclick = () => escribir(texto + ' ')

  const borrar = document.createElement('button')
  borrar.className = 'tecla-letra borrar'
  borrar.textContent = '⌫'
  borrar.onclick = () => escribir(texto.slice(0, -1))

  ultima.append(espacio, borrar)
  nodo.append(ultima)

  return {
    get texto() {
      return texto
    },
    poner: (t) => escribir(t ?? ''),
    limpiar: () => escribir(''),
  }
}

// ---------------------------------------------------------------- totales del dia
//
// El desglose por marca+producto: lo que el operario leia del carton colgado. Antes de
// esto la tablet le decia cuantos pallets llevaba en total, pero no DE QUE, que es lo que
// necesita para saber si ya termino la descremada de Obenac.
//
// Se pintan SOLO las combinaciones con produccion. Tres marcas por tres leches son nueve
// casillas posibles y en un dia normal se usan tres: llenar la franja de ceros haria
// ilegible justo lo que si paso, y en una pantalla donde cada pixel se lo saca a los
// botones eso no es gratis.

export function pintarDesglose(nodo, filas, unidad = '') {
  if (!filas?.length) {
    const v = document.createElement('span')
    v.className = 'vacio-total'
    v.textContent = 'todavía no se cargó nada hoy'
    nodo.replaceChildren(v)
    return
  }
  nodo.replaceChildren(...filas.map((f) => {
    const c = document.createElement('span')
    c.className = 'chip-total'
    const n = document.createElement('b')
    n.textContent = f.n
    const t = document.createElement('span')
    // La unidad puede venir en la fila: en yogur conviven bins (bebible) y cajas (potes)
    // en el mismo desglose, y decirle "bins" a una caja de potes es decir una falsedad
    // en la pantalla que el operario mira todo el día.
    const u = f.unidad ?? unidad
    // Producto primero: es lo que el operario busca. La marca desambigua.
    t.textContent = `${f.producto} · ${f.marca}${u ? ` ${u}` : ''}`
    c.append(n, t)
    return c
  }))
}

// Suma a la combinacion, creandola si es la primera del dia. Devuelve una lista nueva ya
// ordenada: lo mas cargado primero, que es lo que el operario mira.
//
// `cuanto` y `unidad` son para cuando lo que se suma no es "uno de algo": en yogur, una
// carga de potes son 12 cajas, no un bin. Sin eso el desglose optimista dice otra cosa
// que el del servidor y los numeros bailan al refrescar.
export function sumarDesglose(filas, marca, producto, cuanto = 1, unidad = undefined) {
  const copia = filas.map((f) => ({ ...f }))
  const f = copia.find((x) => x.marca === marca && x.producto === producto)
  if (f) f.n += cuanto
  else copia.push({ marca, producto, n: cuanto, ...(unidad ? { unidad } : {}) })
  return copia.sort((a, b) => b.n - a.n)
}
