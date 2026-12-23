// Tablero para la pantalla LED de planta.
//
// Tres decisiones que definen esta pantalla:
//
// 1. FLUJO y STOCK no se mezclan. "Hoy se hicieron 420 piezas" se reinicia cada dia;
//    "hay 3.248 en sal" es una foto del momento. Sumarlos o ponerlos sin distinguir
//    hace que nadie sepa si un numero que bajó es bueno o malo. Cada tarjeta dice
//    cual es.
// 2. Cada numero lleva su referencia. Un "420" solo en una pared es decoracion; "420,
//    promedio 380" es informacion. Lo mismo con las etapas: al lado del stock va lo
//    que entro y salio hoy.
// 3. Si se cae la red, la pantalla NO se vacia. Se queda con el ultimo dato bueno y
//    el latido se pone rojo. Una pared en blanco no se distingue de "no se produjo
//    nada", y en planta eso genera llamados al pedo.

const $ = (s) => document.querySelector(s)
const REFRESCO = 10000
const fmt = (n) => (n ?? 0).toLocaleString('es-AR')
// Dia y mes, sin anio: en una pared el anio no agrega nada y ocupa lugar.
const diaYMes = (iso) =>
  new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })

const COLORES_LECHE = ['var(--leche-1)', 'var(--leche-2)', 'var(--leche-3)']

// Orden canonico de los tipos de leche. El color sigue al producto, no a su posicion
// en los datos del dia: si un dia no se envasa Descremada, Largavida no puede cambiar
// de color.
let ordenLeche = []

const el = (tag, clase, texto) => {
  const n = document.createElement(tag)
  if (clase) n.className = clase
  if (texto != null) n.textContent = texto
  return n
}

// ---------------------------------------------------------------- reloj

function pintarReloj() {
  const ahora = new Date()
  $('#reloj').textContent = ahora.toLocaleTimeString('es-AR', {
    hour: '2-digit', minute: '2-digit', hour12: false,
  })
  $('#fecha').textContent = ahora.toLocaleDateString('es-AR', {
    weekday: 'long', day: 'numeric', month: 'long',
  })
}

// ---------------------------------------------------------------- lechería

// 1 pallet = 70 cajas x 12 litros = 840 L. La equivalencia la calcula el servidor y
// viene congelada en cada registro, para que un cambio futuro de caja no reescriba la
// historia.
const litros = (n) => `${fmt(n)} L`

// EL COLOR DE CADA LECHE. Sale del orden del catalogo y no de un diccionario escrito
// a mano, asi que una leche nueva entra sola.
const colorDeLeche = (producto) =>
  COLORES_LECHE[ordenLeche.indexOf(producto) % COLORES_LECHE.length]

// UNA COLUMNA DE MARCA: el nombre arriba, la barra apilada por tipo de leche en el
// medio, el total abajo.
function cajaDeMarca(nombre, filas) {
  const total = filas.reduce((n, f) => n + f.pallets, 0)
  const caja = el('div', 'marca-caja')
  caja.append(el('div', 'nombre', nombre))

  const barra = el('div', 'barra-apilada')
  for (const producto of ordenLeche) {
    const n = filas.find((f) => f.producto === producto)?.pallets ?? 0
    if (!n) continue
    const seg = el('div', null, n)
    seg.style.background = colorDeLeche(producto)
    seg.style.flex = String(n)
    // Debajo de cierto ancho el numero no entra: mejor un bloque de color limpio
    // que un numero cortado a la mitad.
    if (n / total < 0.12) seg.textContent = ''
    barra.append(seg)
  }
  caja.append(barra)

  const t = el('div', 'total', fmt(total))
  t.append(el('small', null, 'pallets'))
  const totalLitros = filas.reduce((n, f) => n + (f.litros ?? 0), 0)
  if (totalLitros) t.append(el('span', 'litros-marca', litros(totalLitros)))
  caja.append(t)
  return caja
}

// DE QUE MAQUINA SALIO CADA PALLET.
//
// La holandesa es la de la sala del yogur y las Asepac 6 las de la sala de leche. El dato
// sale de `registros_pallet.sala`, que la tablet viene mandando desde el 13/12, asi que
// esto no necesito nada nuevo del lado de la carga: ya estaba guardado.
//
// VAN COMO NUMERO GRANDE, al lado del total del dia y antes de las marcas: "la idea de
// Alexis es que las maquinas tengan mas relevancia [...] otro cuadradito con ese numero
// grande, que diga arriba el nombre, los pallets, y los litros abajo" [23/12]. Antes eran
// una barra apilada mas, del mismo tamano que una marca, y ahi la maquina pesaba lo
// mismo que cualquier otro corte. Ahora pesa como el total.
//
// NO LLEVAN ROTULO "por maquina". Con el nombre de la maquina arriba de cada cuadro se
// sobreentiende, y un rotulo de mas en una pared es una linea que nadie vuelve a leer
// despues del primer dia.
//
// EL NUMERO ES MAS CHICO QUE EL DEL TOTAL a proposito. Son las PARTES de ese total
// -6 y 4 de 10-, y tres numeros del mismo cuerpo en fila se leen como tres cifras
// independientes; alguien que pasa y suma los tres llega a 20.
//
// LAS MAQUINAS EN CERO SE MUESTRAN IGUAL, apagadas. Si la holandesa dice 0 toda la
// manana, eso es una noticia -no esta produciendo, o la tablet compartida se quedo sin
// el `&sala=yogures` y le esta atribuyendo sus pallets a la otra-. Un cuadro que
// directamente no aparece no se puede leer de ninguna de las dos formas: se lee como
// que la maquina no existe.
function pintarMaquinas(porMaquina) {
  const caja = $('#maquinas')
  // A las siete de la manana no se produjo nada todavia, y el reparto de cero es cero:
  // al lado de un 0 grande, un "ASEPAC 6: 0 - HOLANDESA: 0" no agrega un dato.
  // Apenas una de las dos arranca vuelven las dos, y ahi el cero de la otra SI dice algo.
  caja.hidden = !porMaquina.some((m) => m.pallets)
  caja.replaceChildren(...porMaquina.map((m) => {
    const c = el('div', m.pallets ? 'gran-total maquina' : 'gran-total maquina en-cero')
    c.append(el('div', 'cual', m.maquina))
    c.append(el('div', 'n', fmt(m.pallets)))
    c.append(el('div', 't', 'pallets'))
    // Los litros solo cuando los hay: un "0 L" debajo de un 0 es ruido, y un pallet en
    // formato sin confirmar cuenta como pallet pero no suma litros.
    if (m.litros) c.append(el('div', 'litros', litros(m.litros)))
    return c
  }))
}

function pintarLecheria(lecheria) {
  $('#pallets-total').textContent = fmt(lecheria.total)
  $('#pallets-litros').textContent = litros(lecheria.litros ?? 0)
  // Un pallet armado en un formato sin confirmar no suma litros. Decirlo evita que el
  // total parezca menor de lo que realmente se produjo.
  const sin = lecheria.sin_litros ?? 0
  $('#pallets-sin-litros').hidden = !sin
  $('#pallets-sin-litros').textContent =
    sin === 1 ? '1 pallet sin litros definidos' : `${sin} pallets sin litros definidos`

  pintarMaquinas(lecheria.por_maquina ?? [])

  const marcas = [...new Set(lecheria.detalle.map((d) => d.marca))]
  $('#marcas').replaceChildren(...marcas.map((marca) =>
    cajaDeMarca(marca, lecheria.detalle.filter((d) => d.marca === marca))
  ))

  // Leyenda siempre presente: con tres series la identidad no puede quedar solo en
  // el color, menos a cinco metros de distancia.
  $('#leyenda-leche').replaceChildren(...ordenLeche.map((producto) => {
    const s = el('span')
    const p = el('span', 'punto-col')
    p.style.background = colorDeLeche(producto)
    s.append(p, document.createTextNode(producto))
    return s
  }))
}

// ---------------------------------------------------------------- circuito

function etapa({ tipo, cabeza, n, u, detalle, clase }) {
  const d = el('div', `etapa ${clase ?? ''}`)
  d.append(el('span', tipo === 'stock' ? 'tipo-stock' : 'tipo-flujo', tipo === 'stock' ? 'ahora' : 'hoy'))
  d.append(el('div', 'cabeza', cabeza))
  d.append(el('div', 'n', fmt(n)))
  d.append(el('div', 'u', u))
  const det = el('div', 'detalle')
  for (const linea of detalle.filter(Boolean)) {
    const p = el('div')
    p.innerHTML = linea
    det.append(p)
  }
  d.append(det)
  return d
}

const top = (arr, campo = 'piezas') =>
  arr.slice(0, 3).map((r) => `<b>${fmt(r[campo])}</b> ${r.queso}`).join('<br>')

function pintarRecepcion(r) {
  $('#recibido-litros').textContent = fmt(r.litros)
  const partes = []
  if (r.entregas) partes.push(`${r.entregas} entrega${r.entregas === 1 ? '' : 's'}`)
  if (r.tambos) partes.push(`${r.tambos} tambo${r.tambos === 1 ? '' : 's'}`)
  // La máxima, no el promedio: un promedio tibio esconde un camión que llegó caliente.
  if (r.temp_maxima != null) partes.push(`máx ${r.temp_maxima.toFixed(1).replace('.', ',')} °C`)
  $('#recibido-detalle').textContent = partes.join(' · ')
}

// EL REMANENTE DEL TANQUE.
//
// Tres renglones, y los tres hacen falta:
//   el número  — lo que hay
//   el detalle — desde cuándo se cuenta y qué se consumió hoy, que es lo que explica
//                el número; sin eso, 6.000 L no se puede ni creer ni desconfiar
//   el aviso   — qué recetas faltan. Va en la pared y no escondido en el escritorio:
//                un remanente al que le falta la receta del cremoso es un número que
//                todavía no sirve, y eso tiene que verse donde se lo mira.
function pintarTanque(t) {
  // Sin medición el servidor no manda un número, y acá no se inventa uno. Una raya
  // y qué falta hacer: cualquier cifra en ese lugar se leería como el remanente.
  const sinMedir = t.litros === null || t.litros === undefined
  $('#tanque-litros').textContent = sinMedir ? '—' : fmt(t.litros)
  $('#sec-tanque').classList.toggle('sin-medir', sinMedir)

  const partes = []
  if (sinMedir) partes.push('falta medir el tanque')
  else partes.push(`medido el ${diaYMes(t.medicion.fecha_hora)}`)
  if (t.hoy?.total) partes.push(`hoy se usaron ${fmt(t.hoy.total)} L`)
  $('#tanque-detalle').textContent = partes.join(' · ')

  // Las tres familias van juntas en un solo aviso. Al que mira la pared no le cambia
  // nada si lo que falta es una receta de queso o el factor de la leche: lo que tiene
  // que entender es que a ese número le falta algo para ser cierto.
  const f = t.faltan ?? {}
  const falta = [...(f.quesos ?? []), ...(f.yogures ?? []), ...(f.leches ?? [])]
  const aviso = $('#tanque-faltan')
  aviso.hidden = falta.length === 0
  if (falta.length) {
    // Se nombran hasta tres. La lista entera de 19 quesos en una pared es ruido: lo
    // que hay que entender de un vistazo es que el número está incompleto.
    const muestra = falta.slice(0, 3).join(', ')
    const resto = falta.length > 3 ? ` y ${falta.length - 3} más` : ''
    aviso.textContent = `falta la receta de ${muestra}${resto}: esa producción no descuenta`
  }
}

// Pallets, bins y cajas de potes son TRES FORMAS DE MEDIR LA MISMA PRODUCCION y no se
// suman entre si: un pallet son 70 cajas contadas, un bin es un recipiente de ~500
// sachets que alguien mira, y una caja de potes son 24 potes. Un numero grande que
// dijera "14" sin decir de que no seria de nada.
//
// Asi que el numero grande es el de la forma QUE MAS HUBO HOY y el rotulo dice cual es.
// Lo demas baja a una linea chica, y solo cuando lo hay: mientras el bin se va yendo
// -"por el momento sigue apareciendo pero cada vez menos" [Alexis, 06/11]- la pared
// muestra pallets y nada mas, y el dia que se cargue un bin suelto lo dice.
//
// Un rotulo fijo era la alternativa, y es lo que habia: decia "bins" siempre, de modo
// que la pared conto pallets y potes como bins durante meses.
const FORMAS_YOGUR = [
  { clave: 'pallets', titulo: 'Yogures · pallets', uno: 'pallet', varios: 'pallets' },
  { clave: 'bins', titulo: 'Yogures · bins', uno: 'bin', varios: 'bins' },
  { clave: 'cajas', titulo: 'Yogures · cajas de potes', uno: 'caja de potes', varios: 'cajas de potes' },
]

function pintarYogur(y) {
  const hubo = FORMAS_YOGUR.filter((f) => y[f.clave] > 0)
  // CUAL ES LA PRINCIPAL SE DECIDE POR UNIDADES, NO POR RECIPIENTES. Comparar 4 pallets
  // contra 12 cajas de potes y quedarse con las cajas seria decir que el dia fue de
  // potes, cuando los 4 pallets son 4.200 sachets y las 12 cajas son 288 potes. Es
  // exactamente el error que esta funcion viene a arreglar, un escalon mas arriba.
  const unidadesDe = (clave) =>
    y.detalle.filter((s) => s.forma === clave).reduce((n, s) => n + s.unidades, 0)
  // Sin produccion todavia, la pared muestra el cero de la forma que domina hoy en la
  // fabrica, que es el pallet. Sin este caso el reduce se quedaria sin de que elegir.
  const principal = hubo.length
    ? hubo.reduce((a, b) => (unidadesDe(b.clave) > unidadesDe(a.clave) ? b : a))
    : FORMAS_YOGUR[0]

  $('#yogur-titulo').textContent = principal.titulo
  $('#yogur-n').textContent = fmt(y[principal.clave])

  // El "≈" es SOLO del bin. Las cajas de un pallet se CUENTAN -70 x 15 que alguien
  // armo-, asi que marcar ese numero como aproximado seria mentir para el otro lado.
  // Lo que sigue siendo estimado es cuantos sachets entran en un bin.
  const aprox = y.bins > 0 ? '≈ ' : ''
  $('#yogur-unidades').textContent =
    `${aprox}${fmt(y.unidades)} sachets` + (y.kilos ? ` · ${aprox}${fmt(Math.round(y.kilos))} kg` : '')

  // Los sabores, solo los de la forma que se esta mostrando grande: mezclarlos con los
  // de otra forma haria que las partes no cierren con el total de arriba.
  $('#yogur-sabores').replaceChildren(
    ...y.detalle
      .filter((s) => s.forma === principal.clave)
      .map((s) => el('div', null, `${fmt(s.n)} ${s.sabor}`))
  )

  const otras = hubo.filter((f) => f !== principal)
  const linea = $('#yogur-otras')
  linea.hidden = otras.length === 0
  // UN solo "+", adelante de todo: es "ademas de lo de arriba, esto", no una suma de
  // terminos. Con un "+" por forma la linea decia "+ 1 bin · + 12 cajas de potes".
  linea.textContent =
    '+ ' + otras.map((f) => `${fmt(y[f.clave])} ${y[f.clave] === 1 ? f.uno : f.varios}`).join(' · ')
}

function pintarCircuito(d) {
  const rendimiento = d.hoy.tinas ? Math.round(d.hoy.piezas / d.hoy.tinas) : 0
  const contraPromedio =
    d.hoy.promedio_piezas != null
      ? `promedio 14 días: <b>${fmt(d.hoy.promedio_piezas)}</b>`
      : null

  $('#circuito').replaceChildren(
    etapa({
      tipo: 'flujo', cabeza: 'Producido', n: d.hoy.piezas, u: 'piezas hoy',
      detalle: [
        `<b>${d.hoy.tinas}</b> tinas · <b>${rendimiento}</b> por tina`,
        contraPromedio,
        top(d.hoy.por_queso),
      ],
    }),
    etapa({
      tipo: 'stock', cabeza: 'Esperando sal', n: d.ahora.esperando_sal, u: 'piezas sin salar',
      clase: `stock${d.alertas.esperando_sal.length ? ' hay-alerta' : ''}`,
      detalle: [
        d.alertas.esperando_sal.length
          ? `<b>${d.alertas.esperando_sal.length}</b> ${
              d.alertas.esperando_sal.length === 1 ? 'tina demorada' : 'tinas demoradas'
            }`
          : 'al día',
      ],
    }),
    etapa({
      tipo: 'stock', cabeza: 'En saladero', n: d.ahora.en_sal, u: 'piezas en sal', clase: 'stock',
      detalle: [
        `entraron hoy <b>${fmt(d.hoy.entro_a_sal)}</b>`,
        `salieron hoy <b>${fmt(d.hoy.salio_de_sal)}</b>`,
        top(d.ahora.en_sal_por_queso),
      ],
    }),
    etapa({
      tipo: 'stock', cabeza: 'Para envasar', n: d.ahora.para_envasar, u: 'piezas en cámara de desnudo',
      clase: `stock${d.alertas.desnudo_viejo.length ? ' hay-alerta' : ''}`,
      detalle: [
        `envasados hoy <b>${fmt(d.hoy.envasado)}</b>`,
        d.ahora.a_maduracion ? `<b>${fmt(d.ahora.a_maduracion)}</b> van a maduración` : null,
        top(d.ahora.para_envasar_por_queso),
      ],
    }),
    etapa({
      tipo: 'flujo', cabeza: 'Envasado', n: d.hoy.envasado, u: 'piezas listas para vender hoy',
      detalle: [
        d.pedidos.kilos_listos
          ? `<b>${d.pedidos.kilos_listos.toFixed(1)}</b> kg esperando factura`
          : 'nada esperando factura',
      ],
    })
  )
}

// ---------------------------------------------------------------- pedidos

function pintarPedidos(p) {
  const items = [
    { n: p.pendientes, t: 'Pendientes' },
    { n: p.armando, t: 'En armado' },
    { n: p.listos, t: 'Listos para facturar', clase: 'listo' },
  ]
  $('#pedidos').replaceChildren(...items.map((i) => {
    const d = el('div', `ped ${i.clase ?? ''}`)
    d.append(el('div', 'n', fmt(i.n)), el('div', 't', i.t))
    return d
  }))
}

// ---------------------------------------------------------------- alertas

// Misma escala que comun.js. No se importa de ahí porque ese módulo registra
// listeners de red y toca ids que esta pantalla no tiene.
function transcurrido(minutos) {
  if (minutos == null) return '—'
  if (minutos < 60) return `${minutos} min`

  const dias = Math.floor(minutos / 1440)
  if (dias >= 2) return `${dias} días`

  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`
}

function pintarAlertas(a) {
  const filas = [
    ...a.esperando_sal.map((x) => ({ ...x, que: 'sin entrar a sal' })),
    ...a.desnudo_viejo.map((x) => ({ ...x, que: 'desnudo en cámara' })),
  ].sort((x, y) => y.minutos - x.minutos).slice(0, 5)

  if (!filas.length) {
    $('#alertas').replaceChildren(el('div', 'sin-alertas', 'Nada demorado. Todo al día.'))
    return
  }

  $('#alertas').replaceChildren(...filas.map((f) => {
    const d = el('div', 'alerta-fila')
    d.append(
      el('span', 'q', `${f.queso} · ${fmt(f.piezas)} piezas`),
      el('span', null, f.que),
      el('span', 't', `hace ${transcurrido(f.minutos)}`)
    )
    return d
  }))
}

// ---------------------------------------------------------------- secciones

// Que se muestra en la pared.
//
// El sistema se implementa por sectores y no todos arrancan juntos: mientras lechería
// ya carga y quesería todavía no, una sección en cero no dice "no se produjo hoy", dice
// "esto no anda". Un tablero con tres números reales vale más que uno con seis donde la
// mitad son ceros que nadie sabe interpretar.
//
// La configuración viaja dentro de /api/tablero, que esta pantalla ya pide cada 10
// segundos: apagar una sección desde el escritorio se ve en la pared sola, sin que nadie
// tenga que ir hasta la máquina que la maneja.

const NODOS = {
  recepcion: ['#sec-recepcion'],
  tanque: ['#sec-tanque'],
  // Los pallets son tres piezas del panel: el total grande, las dos maquinas y el
  // desglose por marca. Apagar "lecheria" tiene que apagarlas a las tres.
  lecheria: ['#sec-lecheria-total', '#maquinas', '#sec-lecheria-marcas'],
  yogur: ['#sec-yogur'],
  queso: ['#sec-queso'],
  pedidos: ['#sec-pedidos'],
  alertas: ['#sec-alertas'],
}

function aplicarSecciones(secciones) {
  if (!secciones) return
  for (const [clave, selectores] of Object.entries(NODOS)) {
    // Una sección que el servidor no nombra se muestra. Ante la duda, mostrar: un dato
    // de más se ignora, uno de menos no se nota que falta.
    const visible = secciones[clave] !== false
    for (const s of selectores) {
      const nodo = $(s)
      if (nodo) nodo.hidden = !visible
    }
  }

  // Los contenedores que quedan sin ningún hijo visible se van con su título: si no,
  // queda un encabezado anunciando una sección vacía.
  const vacio = (sel) => [...$(sel).children].every((c) => c.hidden)
  // La leche cruda son dos cifras de la misma familia: la que entró y la que queda.
  // Se pueden apagar por separado, pero para el título del bloque cuentan como una.
  const hayRecepcion = secciones.recepcion !== false || secciones.tanque !== false
  const hayProduccion = secciones.lecheria !== false || secciones.yogur !== false
  $('#bloque-lecheria').hidden = !hayRecepcion && !hayProduccion
  $('#bloque-pie').hidden = vacio('#bloque-pie')

  // El título nombra lo que se está mostrando. Un encabezado que anuncia "leche cruda
  // recibida" arriba de un panel donde no está es peor que no tener título: manda a
  // buscar un número que no existe.
  $('#titulo-lecheria').textContent =
    hayRecepcion && hayProduccion
      ? 'Leche cruda · producción de lechería'
      : hayRecepcion
        ? 'Leche cruda'
        : 'Producción de lechería'

  // Quién llena el alto sobrante. El circuito del queso si está, porque son cinco
  // tarjetas que ganan con el espacio; si no, el último bloque visible. Sin esto, con
  // el queso apagado quedaba una franja de contenido arriba y medio metro de negro
  // abajo, que en una pared se lee como que la pantalla se colgó.
  const bloques = [...document.querySelectorAll('.tablero > .bloque')]
  for (const b of bloques) b.classList.remove('crece-alto')
  const visibles = bloques.filter((b) => !b.hidden)
  const queCrece = visibles.find((b) => b.id === 'sec-queso') ?? visibles.at(-1)
  if (queCrece) queCrece.classList.add('crece-alto')
}

// ---------------------------------------------------------------- ciclo

let ultimoBueno = null

async function refrescar() {
  try {
    const [d, catalogo] = await Promise.all([
      (await fetch('/api/tablero')).json(),
      ordenLeche.length ? null : (await fetch('/api/catalogo')).json(),
    ])
    if (catalogo) ordenLeche = catalogo.productos.map((p) => p.nombre)

    ultimoBueno = d
    $('#latido').className = 'latido vivo'
    aplicarSecciones(d.secciones)
    pintarRecepcion(d.recepcion)
    pintarTanque(d.tanque)
    pintarLecheria(d.lecheria)
    pintarYogur(d.yogur)
    pintarCircuito(d)
    pintarPedidos(d.pedidos)
    pintarAlertas(d.alertas)
  } catch {
    // Sin red se conserva lo ultimo bueno y solo cambia el latido. Vaciar la pantalla
    // haria parecer que la planta se detuvo.
    $('#latido').className = 'latido muerto'
  }
}

pintarReloj()
setInterval(pintarReloj, 1000)
refrescar()
setInterval(refrescar, REFRESCO)
