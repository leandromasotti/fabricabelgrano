// Lecheria: registrar cada pallet armado, por marca y tipo de leche.
// Es el sector mas simple del circuito y por eso es el piloto: el proceso ya esta
// estandarizado en papel ("precario pero bastante aceitado" [A2 00:21]).

import {
  $, hhmm, cola, red, pintarEstado, postear, sincronizar,
  cargarCatalogo, configurarTablet, botones, hacerPasos, pintarMigas, cuentaRegresiva, registrarSW,
  configurarVuelta,
  pintarDesglose, sumarDesglose,
  nuevoId,
  salaDeLaTablet,
} from '/comun.js'
import { exigirPin } from '/candado.js'
import { montarDia } from '/dia.js'

const VENTANA_DESHACER = 60

// La sala de esta tablet. Decide DOS cosas: con que sala se guarda cada pallet que se
// arma aca, y que pallets cuenta el carton de abajo. Las dos tienen que usar la misma o
// el operario registraria en un lado y veria el total de otro.
const SALA = salaDeLaTablet()

const est = { operario: null, marca: null, producto: null, envase: null, ultimo: null, timer: null }
// El paso de envase tiene 3 opciones: entra sin ocultar el historial.
// 'ajustar' va a pantalla completa: el teclado numerico no entra junto con el
// historial, y ademas es un momento de foco — se esta corrigiendo un numero.
const mostrar = hacerPasos(
  ['operario', 'marca', 'producto', 'envase', 'listo', 'ajustar', 'fecha'],
  ['listo', 'ajustar', 'fecha']
)

// El dia que se esta cargando. Casi siempre hoy; a veces el pallet que se olvidaron de
// anotar ayer. Ver /dia.js.
const dia = montarDia({ irA, alCambiar: refrescarHoy })

// El único paso al que se llega DESDE la confirmación, con un pallet ya cargado
// esperando una decisión. Ver por qué importa en el comentario de abajo.
const PASOS_DE_CORRECCION = ['ajustar']

function irA(paso) {
  mostrar(paso)
  // "Cambiar" no aparece mientras se corrige: acá el pallet YA ESTÁ CARGADO y "Cambiar"
  // no lo anula, así que el que lo toca buscando salir se queda con el pallet registrado
  // como completo y sin el cartón de DESHACER. Esta pantalla tiene "Volver sin cambiar"
  // desde siempre, pero está abajo del teclado y "Cambiar" está arriba de todo: alcanza
  // para que alguien apurado salga por el lado que no es. Mismo criterio en yogures.
  $('btn-reiniciar').hidden = paso === 'operario' || PASOS_DE_CORRECCION.includes(paso)
  dia.pintar(paso)
  pintarMigas([
    dia.etiqueta(),
    est.operario?.nombre, est.marca?.nombre, est.producto?.nombre, est.envase?.nombre,
  ])
}

// Vuelve a pedir el operario POR DEFECTO.
//
// Las tablets son puestos compartidos colgados de la pared: si el nombre queda elegido
// despues de registrar, el siguiente que pasa carga a nombre del anterior sin enterarse.
// Reportado desde la planta el 2026-09-24.
//
// El default es el comportamiento seguro a proposito: un llamador nuevo que se olvide de
// pasar el parametro vuelve a preguntar el nombre, que es el error barato. La unica
// excepcion es el DESHACER, que pasa `true` porque ahi es la misma persona corrigiendo
// lo que acaba de cargar.
function reiniciar(conservarOperario = false) {
  clearInterval(est.timer)
  est.marca = null
  est.producto = null
  est.envase = null
  // El dia vuelve a hoy junto con el nombre, y por la misma razon.
  if (!conservarOperario) {
    est.operario = null
    dia.volverAHoy()
  }
  irA(est.operario ? 'marca' : 'operario')
}

// ---------------------------------------------------------------- registrar

async function registrar() {
  const fecha = dia.momento()
  const cuerpo = {
    client_id: nuevoId(),
    operario_id: est.operario.id,
    marca_id: est.marca.id,
    producto_id: est.producto.id,
    envase_id: est.envase.id,
    // En que sala se armo. Va en el CUERPO y no en la URL del POST porque tiene que
    // viajar tambien cuando el pallet sale de la cola offline.
    sala: SALA,
    ...dia.campos(),
  }
  const local = {
    ...cuerpo,
    fecha_hora: fecha.toISOString(),
    operario: est.operario.nombre,
    marca: est.marca.nombre,
    producto: est.producto.nombre,
    envase: est.envase.nombre,
    // Lo que el formato dice que entra. Si el pallet no fue completo se corrige desde
    // la misma pantalla de confirmacion, sin volver a empezar.
    bultos: est.envase.bultos_por_pallet ?? null,
    unidades_por_bulto: est.envase.unidades_por_bulto ?? null,
    litros: est.envase.litros_por_pallet,
  }

  // Optimista: el operario ve la confirmacion ya. Que el POST llegue o se encole es
  // problema nuestro, no suyo - el ya solto el pallet y agarro el siguiente.
  est.ultimo = local
  $('listo-hora').textContent = dia.sello(fecha)
  // Los litros se muestran si el formato los tiene cargados. Si es uno todavía sin
  // números, el pallet se registra igual y no se inventa nada.
  pintarConfirmacion()
  irA('listo')
  clearInterval(est.timer)
  est.timer = cuentaRegresiva(VENTANA_DESHACER, $('deshacer-seg'), reiniciar)
  agregarFila(local, true)

  try {
    if (!red.hay) throw new Error('sin red')
    const guardado = await postear('/api/registros', cuerpo)
    est.ultimo.id = guardado.id
    refrescarHoy()
  } catch {
    cola.agregar({
      ruta: '/api/registros',
      cuerpo: { ...cuerpo, fecha_hora_cliente: fecha.toISOString() },
    })
    red.hay = false
  }
  pintarEstado()
}

// ---------------------------------------------------------------- pallet incompleto

// "A lo ultimo de la produccion puede suceder que pidan un pallet con 20 cajones
// solamente, o 15 cajones por 18 unidades. Pasa pocas veces al dia." [Alexis, 16/9]
//
// Por eso NO es un paso del flujo: el 99% de los pallets son completos y pagarian un
// toque de mas por el 1% que no lo es. Se registra el pallet completo y, si no lo fue,
// se corrige desde la misma confirmacion, dentro de la ventana que ya existe.

// Lo que se esta corrigiendo. `bultos` y `unidades` son las dos cantidades EN EDICION,
// que no son todavia las guardadas: el operario puede tocar las dos antes de confirmar.
// Sin eso, pasar de una pregunta a la otra perdia lo recien tecleado, y cargar el
// sobrante del final -un solo cajon con 20 adentro- habia que hacerlo en dos vueltas.
const ajuste = { campo: 'bultos', valor: '', bultos: null, unidades: null }

function pintarConfirmacion() {
  const u = est.ultimo
  if (!u) return
  const partes = [u.marca, u.producto, u.envase]
  // "40 × 18" solo aparece cuando se sabe; si el formato esta a confirmar no se
  // inventa nada, igual que con los litros.
  if (u.bultos && u.unidades_por_bulto) partes.push(`${u.bultos} × ${u.unidades_por_bulto}`)
  if (u.litros) partes.push(`${u.litros.toLocaleString('es-AR')} L`)
  $('listo-detalle').textContent = partes.join(' · ')
  // Sin formato cargado no hay nada que ajustar: no se sabe cuanto es "completo".
  const boton = $('btn-ajustar')
  boton.hidden = !u.bultos
  // Ya corregido, el boton deja de ofrecer lo que ya se hizo. Con el texto fijo, el que
  // volvia a entrar para retocar el numero leia "No fue un pallet completo" sobre un
  // pallet que ya figuraba incompleto. Mismo criterio que yogures.
  const comoElFormato =
    u.bultos === est.envase?.bultos_por_pallet &&
    u.unidades_por_bulto === est.envase?.unidades_por_bulto
  boton.textContent = comoElFormato ? 'No fue un pallet completo' : 'Corregir el pallet'
}

function litrosDe(bultos, unidades) {
  const l = est.envase?.litros_por_unidad
  if (!bultos || !unidades || !l) return null
  return Math.round(bultos * unidades * l)
}

function pintarAjuste() {
  const esBultos = ajuste.campo === 'bultos'
  const u = est.ultimo
  $('ajustar-pregunta').textContent = esBultos
    ? '¿Cuántos bultos entraron?'
    : '¿Cuántas unidades por bulto?'
  const v = $('ajustar-valor')
  v.textContent = ajuste.valor || '0'
  v.classList.toggle('vacio', !ajuste.valor)
  $('ajustar-unidad').textContent = esBultos ? 'bultos' : 'unidades c/u'
  // Entre parentesis, lo que va a quedar en el OTRO numero si se confirma asi: puede ser
  // lo que ya estaba o lo que se acaba de teclear antes de cambiar de pregunta.
  $('btn-cambiar-campo').textContent = esBultos
    ? `Cambiar unidades por bulto (${ajuste.unidades ?? '?'})`
    : `Cambiar cantidad de bultos (${ajuste.bultos ?? '?'})`

  const n = Number(ajuste.valor)
  const bultos = esBultos ? n : ajuste.bultos
  const unidades = esBultos ? ajuste.unidades : n
  const litros = litrosDe(bultos, unidades)
  $('ajustar-equivale').textContent =
    n >= 1 && litros ? `${bultos} × ${unidades} = ${litros.toLocaleString('es-AR')} L` : ''
  $('ajustar-ok').disabled = !(n >= 1)
}

function teclaAjuste(valor) {
  if (valor === 'borrar') ajuste.valor = ajuste.valor.slice(0, -1)
  else if (ajuste.valor.length < 3) ajuste.valor = (ajuste.valor + valor).replace(/^0+/, '')
  pintarAjuste()
}

function armarTecladoAjuste() {
  const t = $('ajustar-teclado')
  t.replaceChildren()
  for (const n of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) {
    const b = document.createElement('button')
    b.className = 'tecla'
    b.textContent = n
    b.onclick = () => teclaAjuste(n)
    t.append(b)
  }
  const borrar = document.createElement('button')
  borrar.className = 'tecla borrar'
  borrar.textContent = '⌫'
  borrar.onclick = () => teclaAjuste('borrar')

  const cero = document.createElement('button')
  cero.className = 'tecla'
  cero.textContent = '0'
  cero.onclick = () => teclaAjuste('0')

  const ok = document.createElement('button')
  ok.className = 'tecla ok'
  ok.id = 'ajustar-ok'
  ok.textContent = 'LISTO'
  ok.disabled = true
  ok.onclick = confirmarAjuste

  t.append(borrar, cero, ok)
}

function abrirAjuste(campo) {
  // Se congela la cuenta regresiva: con el teclado abierto, que el DESHACER venza
  // debajo dejaria la correccion a medias y sin manera de completarla.
  clearInterval(est.timer)
  ajuste.campo = campo
  ajuste.valor = ''
  // Se arranca de lo que el pallet tiene AHORA, no del formato: entrar por segunda vez a
  // retocar un pallet ya corregido no tiene que devolverlo a los numeros de fabrica.
  ajuste.bultos = est.ultimo?.bultos ?? null
  ajuste.unidades = est.ultimo?.unidades_por_bulto ?? null
  pintarAjuste()
  irA('ajustar')
}

// Pasar de una pregunta a la otra SIN perder lo tecleado.
function cambiarCampo() {
  const n = Number(ajuste.valor)
  if (n >= 1) {
    if (ajuste.campo === 'bultos') ajuste.bultos = n
    else ajuste.unidades = n
  }
  ajuste.campo = ajuste.campo === 'bultos' ? 'unidades' : 'bultos'
  // El teclado arranca vacio: son dos preguntas distintas y arrastrar el numero de una a
  // la otra es empezar a escribir la segunda con el final de la primera.
  ajuste.valor = ''
  pintarAjuste()
}

async function confirmarAjuste() {
  const n = Number(ajuste.valor)
  if (!(n >= 1)) return
  const u = est.ultimo
  // Van SIEMPRE las dos cantidades: la tecleada y la que quedo de la otra pregunta, que
  // puede haberse tocado en esta misma pasada.
  const cambios = {
    bultos: ajuste.campo === 'bultos' ? n : ajuste.bultos,
    unidades_por_bulto: ajuste.campo === 'bultos' ? ajuste.unidades : n,
  }

  Object.assign(u, cambios)
  u.litros = litrosDe(u.bultos, u.unidades_por_bulto)
  pintarConfirmacion()
  actualizarFila(u)
  irA('listo')
  est.timer = cuentaRegresiva(VENTANA_DESHACER, $('deshacer-seg'), reiniciar)

  // Si el alta todavia esta en la cola, se corrige ahi y viaja una sola vez ya
  // correcta. Si ya viajo, se manda la correccion por client_id.
  if (cola.actualizar(u.client_id, cambios)) return
  try {
    await fetch('/api/registros/cantidades', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_id: u.client_id, ...cambios }),
    })
    refrescarHoy()
  } catch {
    red.hay = false
    pintarEstado()
  }
}

// El deshacer cubre el error real: "toque el boton de al lado". Lo que cae fuera de la
// ventana se corrige desde la pantalla del encargado.
async function deshacer() {
  clearInterval(est.timer)
  const u = est.ultimo
  if (!u) return reiniciar(true)
  if (u.id) {
    await fetch(`/api/registros/${u.id}/anular`, { method: 'POST' }).catch(() => {})
  } else {
    cola.quitar(u.client_id)
  }
  est.ultimo = null
  pintarEstado()
  refrescarHoy()
  reiniciar(true)
}

// ---------------------------------------------------------------- historial

function fila(r, pendiente = false) {
  const el = document.createElement('div')
  el.className = `fila${pendiente ? ' pendiente' : ''}${r.anulado ? ' anulada' : ''}`
  el.dataset.clientId = r.client_id ?? ''
  el.innerHTML = '<span class="h"></span><span class="q"></span><span class="op"></span>'
  el.querySelector('.h').textContent = hhmm(r.fecha_hora)
  // Lo excepcional se escribe y lo normal no: ponerlo en todas las filas convierte en
  // ruido lo que justamente hay que poder distinguir. Mismo criterio que yogures.
  //
  // Y SE DICE RESPECTO DE QUE. Antes esto decía "12 × 12" y había que acordarse de que el
  // formato eran 40 bultos para entender que faltó casi todo el pallet; la fila de al
  // lado, con un pallet completo, no mostraba ningún número con el que comparar. Yogures
  // ya decía "12 de 70 cajas" y es lo que se lee sin saber nada de antes.
  const partes = [r.marca, r.producto]
  if (r.envase) partes.push(r.envase)
  if (r.bultos && r.bultos_formato && r.bultos !== r.bultos_formato) {
    partes.push(`${r.bultos} de ${r.bultos_formato} bultos`)
  }
  // Las unidades por bulto son la otra cosa que se puede corregir, y van aparte: un
  // pallet puede tener los 40 bultos completos y traer 18 unidades en vez de 12.
  if (r.unidades_por_bulto && r.unidades_formato && r.unidades_por_bulto !== r.unidades_formato) {
    partes.push(`${r.unidades_por_bulto} por bulto`)
  }
  el.querySelector('.q').textContent = partes.join(' · ')
  el.querySelector('.op').textContent = r.operario
  return el
}

function agregarFila(r, pendiente) {
  $('lista-hoy').prepend(fila(r, pendiente))
  $('total-hoy').textContent = Number($('total-hoy').textContent) + 1
  const l = Number($('litros-hoy').textContent.replace(/[^0-9]/g, '')) + Number(r.litros ?? 0)
  $('litros-hoy').textContent = l.toLocaleString('es-AR')
  sumarAlDesglose(r.marca, r.producto)
}

// Repinta la fila del pallet que se acaba de corregir, sin esperar al refresco: el
// operario tiene que ver en la lista lo mismo que acaba de confirmar en pantalla.
function actualizarFila(r) {
  const vieja = $('lista-hoy').querySelector(`[data-client-id="${r.client_id}"]`)
  if (!vieja) return
  // PENDIENTE ES NO TENER `id`, no "se acaba de tocar". Esto pasaba `true` siempre, asi
  // que un pallet ya guardado quedaba pintado como si estuviera esperando sincronizar.
  // Con red no se notaba -el refresco lo repintaba enseguida-, pero sin red, que es
  // cuando ese estilo es la unica informacion que hay, quedaba mintiendo hasta que
  // volviera la conexion. Yogures ya usaba `!r.id`.
  vieja.replaceWith(
    fila(
      {
        ...r,
        bultos_formato: est.envase?.bultos_por_pallet,
        unidades_formato: est.envase?.unidades_por_bulto,
      },
      !r.id,
    ),
  )
}

// Se guarda aparte del DOM para poder sumarle de a uno sin red: cuando la tablet esta
// offline refrescarHoy() no corre, y es justo cuando el operario mas necesita ver como va.
let desgloseHoy = []

function sumarAlDesglose(marca, producto) {
  desgloseHoy = sumarDesglose(desgloseHoy, marca, producto)
  pintarDesglose($('desglose-hoy'), desgloseHoy)
}

// El dia elegido y la sala, en una sola cadena. `dia.consulta()` devuelve '' o
// '?fecha=...', asi que armarla a mano con un `&` se rompia justo en el caso de hoy.
function consultaDelDia() {
  const p = new URLSearchParams(dia.consulta())
  p.set('sala', SALA)
  return `?${p}`
}

async function refrescarHoy() {
  if (!red.hay) return
  try {
    const { registros, total, litros, por_marca_producto } =
      await (await fetch(`/api/registros${consultaDelDia()}`)).json()
    $('total-hoy').textContent = total
    $('litros-hoy').textContent = (litros ?? 0).toLocaleString('es-AR')
    desgloseHoy = por_marca_producto ?? []
    pintarDesglose($('desglose-hoy'), desgloseHoy)
    $('lista-hoy').replaceChildren(...registros.slice(0, 20).map((r) => fila(r)))
  } catch {
    red.hay = false
    pintarEstado()
  }
}

// ---------------------------------------------------------------- arranque

const catalogo = await cargarCatalogo('lecheria')

// EL CANDADO VA ACA: DESPUES DEL CATALOGO Y ANTES DE DIBUJAR NADA.
//
// Despues del catalogo porque el PIN viaja en el catalogo. Antes de dibujar porque la
// pantalla trabada no tiene que ser un adelanto de lo que se va a poder tocar.
//
// Si este sector no tiene PIN cargado vuelve en el acto y no se ve nada, que es como
// arranca toda la planta. Ver public/candado.js.
await exigirPin(catalogo, 'lecheria')

configurarTablet(catalogo)
configurarVuelta()

// LOS LITROS DEL TOTAL DEL DIA: ocultos salvo que la configuracion los pida.
//
// Arrancan apagados. Lo que el operario de lecheria arma y cuenta son PALLETS; los
// litros son una cuenta derivada del formato (bultos x unidades x litros_por_unidad) y
// no algo que el mida. Ponerlos al lado de los pallets los pone al mismo nivel, y una
// cifra grande que nadie puede verificar invita a discutirla.
//
// Se prende desde /app/pantallas si alguna vez la planta la necesita de vuelta.
//
// En recepcion NO se toca: ahi los litros son lo que se recibe y se mide, no una cuenta.
if (catalogo?.opciones?.litros_lecheria === true) $('litros-hoy-caja').hidden = false

botones($('op-operarios'), catalogo.operarios, (o) => {
  est.operario = o
  irA('marca')
})
botones($('op-marcas'), catalogo.marcas, (m) => {
  est.marca = m
  irA('producto')
})
botones($('op-productos'), catalogo.productos, (p) => {
  est.producto = p
  irA('envase')
})
// El envase define los litros del pallet. Los que todavía no tienen los números
// cargados se marcan, para que el operario sepa que ese formato está a confirmar.
botones($('op-envases'), catalogo.envases, (e) => {
  est.envase = e
  registrar()
}, (e) => {
  const partes = [document.createTextNode(e.nombre)]
  const chico = document.createElement('small')
  chico.style.cssText = 'display:block;font-size:15px;font-weight:600;opacity:.65;margin-top:6px'
  chico.textContent = e.litros_por_pallet
    ? `${e.litros_por_pallet.toLocaleString('es-AR')} litros`
    : 'litros a confirmar'
  partes.push(chico)
  return partes
})

armarTecladoAjuste()
$('btn-ajustar').addEventListener('click', () => abrirAjuste('bultos'))
$('btn-cambiar-campo').addEventListener('click', cambiarCampo)
$('btn-ajustar-cancelar').addEventListener('click', () => {
  // Se descarta lo tecleado: el que se arrepiente espera el pallet como estaba, no un
  // número a medio escribir esperándolo la próxima vez.
  ajuste.valor = ''
  irA('listo')
  clearInterval(est.timer)
  est.timer = cuentaRegresiva(VENTANA_DESHACER, $('deshacer-seg'), reiniciar)
})
$('btn-deshacer').addEventListener('click', deshacer)
$('btn-seguir').addEventListener('click', () => {
  clearInterval(est.timer)
  reiniciar()
})
$('btn-reiniciar').addEventListener('click', () => reiniciar(false))
red.alCambiar = refrescarHoy

irA('operario')
pintarEstado()
await sincronizar()
await refrescarHoy()
registrarSW()
