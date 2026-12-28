// Empuja una copia de la base de la fábrica al PostgreSQL del hosting, para que se
// puedan mirar informes desde afuera de la planta.
//
//   ESPEJO_URL=<url del hosting> node --env-file-if-exists=.env.local herramientas/espejo.mjs
//   ESPEJO_URL=<url del hosting> node --env-file-if-exists=.env.local herramientas/espejo.mjs --confirmar
//   ESPEJO_URL=<url del hosting> node --env-file-if-exists=.env.local herramientas/espejo.mjs --completo --confirmar
//
// Origen: el `DATABASE_URL` que ya tiene el servidor. Destino: `ESPEJO_URL`. Sin
// `--confirmar` no escribe NADA: cuenta las dos puntas y dice qué haría, igual que las
// migraciones. El diseño completo, con los números que lo justifican, está en
// docs/15-informes-en-la-web.md.
//
// ============================================================================
// SE EMPUJA, NO SE TIRA
// ============================================================================
// El servidor de planta tiene IP por DHCP y ningún puerto publicado: nada desde internet
// lo alcanza. Un `pull` obligaría a abrir la red de la fábrica, que es exactamente lo que
// no queremos. Un `push` sólo necesita salida.
//
// ============================================================================
// POR QUÉ UNA VENTANA Y NO UN INCREMENTAL
// ============================================================================
// Porque las filas CAMBIAN después de creadas. `anulado` se pisa en el lugar, y un
// pedido va llenando `armado_en`, `armado_por` y `facturado_en` sobre la fila que ya
// existía. Mandar "lo que apareció desde la última vez" no se entera de una anulación, y
// la web muestra como producida una tina que en la fábrica se dio de baja. Es el peor
// error posible en un informe, porque nadie lo nota: el número se ve razonable.
//
// Copiar todo cada hora tampoco va: a los tres años son dos minutos SIN red de por medio.
//
// La salida es que las filas de producción nunca se borran —la anulación es una bandera—
// y que lo que cambia es casi siempre reciente. Entonces la corrida horaria reenvía
// ENTERA una ventana de 90 días, cambiado o no, y una copia completa de madrugada agarra
// lo que la ventana no puede ver. La ventana cuesta lo mismo al año diez que hoy.
//
// ============================================================================
// LA CLAVE DEL UPSERT ES `id`, Y ESO SE APARTA DEL DISEÑO ESCRITO
// ============================================================================
// docs/15 dice "upsert por client_id". No se puede: `pedido_lineas` y `mediciones_tanque`
// NO TIENEN `client_id`. La primera es hija de `pedidos` y la segunda se carga desde una
// sola pantalla, así que nunca necesitaron idempotencia de tablet.
//
// Se usa la clave primaria, que en diez de las doce tablas de producción es `id`. Y es
// una clave legítima acá, no un atajo: los `id` se copian VERBATIM con OVERRIDING SYSTEM
// VALUE, son los mismos de los dos lados, son `GENERATED ALWAYS AS IDENTITY` —así que
// nunca se reusan— y las filas no se borran. Un `id` identifica la misma fila en la
// planta y en el espejo, para siempre.
//
// Además sale del catálogo y no de una lista escrita acá, así que `marcas_familias`, que
// tiene clave compuesta, entra sola sin un caso especial.
//
// ============================================================================
// POR QUÉ LA VENTANA ES POR PEDIDO Y NO POR FECHA EN CADA TABLA
// ============================================================================
// `pedido_lineas` no tiene fecha ninguna, y un peso cargado hoy puede colgar de una línea
// de un pedido de hace cuatro meses. Recortar cada tabla por su propia fecha dejaría
// huérfanas las líneas, o peor: las mandaría sin su pedido y la FK las rebota a mitad de
// la transacción.
//
// Así que el recorte se decide a nivel pedido —creado, armado, facturado o anulado dentro
// de la ventana, O con algún peso o cantidad reciente— y sus líneas, pesos y cantidades
// viajan completos detrás de él. Un pedido entra entero o no entra.
//
// ============================================================================
// POR QUÉ UNA SOLA TRANSACCIÓN
// ============================================================================
// Porque `TRUNCATE` toma un lock exclusivo: quien esté leyendo un informe NO ve la base
// vacía, espera unos segundos y recibe la versión nueva. Sin transacción hay una ventana
// real en la que la web muestra que la fábrica no produjo nada.
//
// Y ante cualquier error, ROLLBACK: el espejo queda con la versión anterior ENTERA. Una
// copia vieja es un problema; una copia a medias es un desastre, porque se ve bien.
//
// ============================================================================
// LO QUE NO HACE
// ============================================================================
// No sincroniza en dos direcciones: nadie carga nada desde afuera, y el rol de sólo
// lectura del hosting es lo que lo hace cierto. No es un backup con historia: tiene el
// estado de ahora, no el de la semana pasada. Y va hasta una hora atrás del tablero de
// planta, por eso el sello de fecha no es decorativo.

import { hostname } from 'node:os'
import { abrir, columnasDe, contar, enOrden, pkDe, tablasDe } from './pg-comun.mjs'

const confirmar = process.argv.includes('--confirmar')
const completo = process.argv.includes('--completo')
const modo = completo ? 'completo' : 'ventana'

// 90 días es generoso a propósito. Si algún día la corrida horaria se pone lenta, esto es
// lo primero que conviene tocar: es un número, no un rediseño.
const argDias = process.argv.find((a) => a.startsWith('--dias='))
const DIAS = argDias ? Number(argDias.slice(7)) : 90

const ORIGEN = process.env.DATABASE_URL
const ESPEJO_URL = process.env.ESPEJO_URL

if (!ESPEJO_URL || !ORIGEN || !Number.isFinite(DIAS) || DIAS < 1) {
  console.error(`
${!Number.isFinite(DIAS) || DIAS < 1 ? '--dias tiene que ser un número de días mayor que cero.' : ''}
${!ORIGEN ? 'Falta DATABASE_URL (la base de la fábrica, el ORIGEN).' : ''}
${!ESPEJO_URL ? 'Falta ESPEJO_URL (la base del hosting, el DESTINO).' : ''}

  ESPEJO_URL=<url del hosting> node --env-file-if-exists=.env.local herramientas/espejo.mjs

Las dos URLs llevan contraseña: van en .env.local, que no entra al repositorio ni al
paquete de la fábrica.
`.replace(/\n\n+/g, '\n\n'))
  process.exit(1)
}

// La escribe este script al final de la transacción; copiarla desde el origen la pisaría
// con la fila vacía de la planta, que es justo el dato que el informe necesita.
const SELLO = 'espejo_estado'

// LAS TABLAS QUE NO SE COPIAN.
//
//   espejo_estado  la escribe este script, ver arriba.
//
//   sesiones       quién está adentro del sistema de la PLANTA en este momento. Una
//                  sesión abierta allá no tiene por qué valer en el sitio de afuera
//                  —es otro sitio— y mandarle tokens vivos a un servidor de hosting cada
//                  hora es exactamente lo que no hay que hacer. Que el que mira informes
//                  desde afuera entre con su usuario, y que esa sesión viva ahí.
//
//   pines_sector   el PIN que desbloquea cada tablet, y está GUARDADO EN CLARO a
//                  propósito (ver migraciones/018). Es un dato de adentro de la planta:
//                  el sitio de afuera no tiene tablets y no tiene nada que hacer con él,
//                  así que no viaja por internet cada hora ni queda en un hosting.
//
// `usuarios` SÍ se copia, a propósito: así el sitio de afuera usa la misma lista de gente
// y los mismos roles, sin una segunda lista que se desincronice sola. Lo que viaja es el
// hash de scrypt, nunca la contraseña.
//
// Las tres tablas tienen que EXISTIR en el espejo igual, porque el paso 1 compara los dos
// esquemas y se planta si no coinciden. Quedan vacías allá, como espejo_estado queda
// vacía en la planta.
const NO_SE_COPIAN = [SELLO, 'sesiones', 'pines_sector']

// ------------------------------------------------------- cómo se recorta cada tabla

// Un pedido entra en la ventana si lo tocaron, o si le cargaron un peso o una cantidad.
// `$1` es el corte. Las columnas nullables no necesitan COALESCE: `NULL > fecha` da NULL,
// que en un OR no aporta, que es exactamente lo que queremos.
const PEDIDOS = `
  SELECT id FROM pedidos
   WHERE creado_en > $1 OR armado_en > $1 OR facturado_en > $1 OR anulado_en > $1
   UNION
  SELECT l.pedido_id FROM pedido_lineas l
   WHERE EXISTS (SELECT 1 FROM pedido_pesos p
                  WHERE p.linea_id = l.id AND (p.fecha_hora > $1 OR p.anulado_en > $1))
      OR EXISTS (SELECT 1 FROM pedido_cantidades c
                  WHERE c.linea_id = l.id AND (c.fecha_hora > $1 OR c.anulado_en > $1))`

const LINEAS = `SELECT id FROM pedido_lineas WHERE pedido_id IN (${PEDIDOS})`

// `registrado_en` está porque desde el 13/12 un sector puede cargar algo de ayer: la
// fila es vieja por `fecha_hora` y nueva de verdad. Sin esa columna, un registro cargado
// hoy con fecha del 1 de enero del año pasado no llegaría nunca al espejo.
const porFecha = 'fecha_hora > $1 OR registrado_en > $1 OR anulado_en > $1'

// Lo que NO esté en esta lista se copia ENTERO: son las maestras, unas 150 filas en
// total. Que el default sea "entera" es a propósito — una tabla nueva que nadie recortó
// se copia de más, que es lento; recortarla por omisión sería copiarla de menos, que es
// un informe equivocado.
const VENTANA = {
  recepciones: porFecha,
  registros_pallet: porFecha,
  registros_yogur: porFecha,
  tinas: porFecha,
  movimientos_saladero: porFecha,
  movimientos_maduracion: porFecha,
  movimientos_envasado: porFecha,
  // No tiene `registrado_en`: se carga siempre en el momento, desde una sola pantalla.
  mediciones_tanque: 'fecha_hora > $1 OR anulado_en > $1',
  pedidos: `id IN (${PEDIDOS})`,
  pedido_lineas: `pedido_id IN (${PEDIDOS})`,
  pedido_pesos: `linea_id IN (${LINEAS})`,
  pedido_cantidades: `linea_id IN (${LINEAS})`,
}

// Una maestra que crezca hasta acá dejó de ser una maestra y hay que darle su ventana.
const MAESTRA_GRANDE = 5000
const LOTE = 500

function morir(texto, detalle) {
  console.error(`\n${texto}\n`)
  if (detalle) console.error(`${detalle}\n`)
  process.exit(1)
}

// ------------------------------------------------------------------- las dos puntas

console.log(`\nESPEJO — modo ${modo}${completo ? '' : ` (ventana de ${DIAS} días)`}`)
console.log(confirmar ? 'Modo: COPIANDO\n' : 'Modo: simulación (agregá --confirmar para copiar)\n')

const origen = await abrir(ORIGEN, 'origen')
const espejo = await abrir(ESPEJO_URL, 'espejo')
console.log()

const mayor = Number((await espejo.query('SHOW server_version_num')).rows[0].server_version_num)
if (mayor < 120000) {
  morir(
    `El espejo corre PostgreSQL ${Math.floor(mayor / 10000)}, y el esquema usa columnas\n` +
      'GENERATED ... STORED, que existen desde la 12.',
  )
}

// ------------------------------------------------------- 1. ¿son el mismo esquema?

// Un espejo que arranca contra un esquema viejo falla a mitad de camino, que es el peor
// momento: la transacción vuelve atrás, sí, pero recién después de haber mandado medio
// día de datos por una conexión que paga por el tráfico.
const tablasOrigen = await tablasDe(origen)
const tablasEspejo = await tablasDe(espejo)

const faltan = tablasOrigen.filter((t) => !tablasEspejo.includes(t))
if (faltan.length) {
  morir(
    `Al espejo le faltan tablas: ${faltan.join(', ')}`,
    'El esquema del espejo se arma con las mismas migraciones que el de la planta:\n' +
      `  DESTINO=<url del espejo> node herramientas/mudar-base.mjs --solo-esquema --confirmar`,
  )
}
const sobran = tablasEspejo.filter((t) => !tablasOrigen.includes(t))
if (sobran.length) console.log(`Aviso: el espejo tiene tablas que el origen no: ${sobran.join(', ')}\n`)

// Una columna de menos en el destino es pérdida de datos silenciosa: el INSERT anda igual
// y el dato se evapora. Es exactamente el caso que hay que frenar.
const huecos = []
for (const t of tablasOrigen) {
  const o = (await columnasDe(origen, t)).map((c) => c.column_name)
  const d = new Set((await columnasDe(espejo, t)).map((c) => c.column_name))
  const sinLugar = o.filter((c) => !d.has(c))
  if (sinLugar.length) huecos.push(`  ${t}: ${sinLugar.join(', ')}`)
}
if (huecos.length) {
  morir(
    'Hay columnas del origen que el espejo no tiene:\n' + huecos.join('\n'),
    'El espejo quedó con un esquema viejo. Corré las migraciones contra él:\n' +
      '  DESTINO=<url del espejo> node herramientas/mudar-base.mjs --solo-esquema --confirmar',
  )
}

// ------------------------------------------------------- 2. el sello de la vez pasada

const antes = (await espejo.query(`SELECT * FROM ${SELLO} WHERE id = 1`)).rows[0] ?? null

if (!antes && !completo) {
  morir(
    'El espejo nunca recibió una copia completa, y una ventana sobre una base vacía deja\n' +
      `afuera todo lo anterior a ${DIAS} días. Eso sería un informe equivocado, no incompleto.`,
    'El primer envío va completo, a mano y mirándolo:\n' +
      '  ESPEJO_URL=<url> node herramientas/espejo.mjs --completo --confirmar',
  )
}

if (antes) {
  const edad = (f) => (f ? (Date.now() - new Date(f).getTime()) / 3_600_000 : null)
  const h = edad(antes.datos_hasta)
  console.log(
    `Última copia: ${antes.modo}, datos hasta ${new Date(antes.datos_hasta).toLocaleString('es-AR')}` +
      ` (hace ${h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(1)} h`})  ·  ${antes.filas} filas`,
  )

  // ESTA ES LA FALLA SILENCIOSA DEL DISEÑO, y este aviso es el único lugar donde se ve.
  // Si la tarea de las 03:00 lleva una semana rota, las corridas horarias siguen andando
  // y todo se ve bien: lo único que deja de llegar son las anulaciones de algo más viejo
  // que la ventana. El número que queda mal se ve perfectamente razonable.
  const hc = edad(antes.completo_en)
  if (hc === null) {
    console.log('Ojo: no hay registro de ninguna copia completa.')
  } else if (hc > 36) {
    console.log(
      `OJO: la última copia COMPLETA fue hace ${(hc / 24).toFixed(1)} días. La tarea de las\n` +
        '     03:00 puede estar rota. Mientras tanto, las anulaciones viejas no llegan.',
    )
  }
  console.log()
}

// ------------------------------------------------------- 3. el snapshot del origen

// Sin esto la copia puede llevarse la cabecera de un pedido y no sus líneas, porque
// alguien lo cerró entre una consulta y la siguiente. Un pedido a medias en el informe es
// indistinguible de un error de datos.
//
// READ ONLY además de REPEATABLE READ: esta herramienta no tiene por qué poder escribir
// en la base de la fábrica, y decirlo acá hace que un error de tipeo falle en vez de
// tocar producción.
await origen.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')

// `now()` es el arranque de ESTA transacción, o sea el instante exacto del snapshot. Es
// lo que el informe tiene que mostrar: hasta qué momento el dato está completo.
const datosHasta = (await origen.query('SELECT now() AS t')).rows[0].t
const corte = new Date(datosHasta.getTime() - DIAS * 86_400_000)

const orden = await enOrden(origen, tablasOrigen.filter((t) => !NO_SE_COPIAN.includes(t)))
const esProduccion = (t) => Object.hasOwn(VENTANA, t)
const recorte = (t) => (completo || !esProduccion(t) ? null : VENTANA[t])

// ------------------------------------------------------------------- 4. el plan

console.log(`Datos hasta ${datosHasta.toLocaleString('es-AR')}`)
if (!completo) console.log(`Ventana desde ${corte.toLocaleString('es-AR')}\n`)
else console.log()

let total = 0
const plan = []
for (const t of orden) {
  const w = recorte(t)
  const n = await contar(origen, t, w, w ? [corte] : [])
  const todas = w ? await contar(origen, t) : n
  const hay = await contar(espejo, t)
  total += n
  plan.push({ t, n, todas, hay, w })

  const que = esProduccion(t) ? (w ? `${n} de ${todas}` : `${n} (entera)`) : `${n}`
  console.log(
    `  ${t.padEnd(24)} ${que.padStart(14)}   el espejo tiene ${hay}` +
      (!esProduccion(t) && todas > MAESTRA_GRANDE ? '   <- esta maestra ya no es chica' : ''),
  )
}
console.log(`  ${'-'.repeat(24)} ${String(total).padStart(14)} filas a mandar\n`)

if (!confirmar) {
  await origen.query('ROLLBACK')
  await origen.end()
  await espejo.end()
  console.log('Nada escrito. Repetí con --confirmar para copiar.\n')
  process.exit(0)
}

// ------------------------------------------------------------------- 5. la copia

const arranque = Date.now()
let copiadas = 0

try {
  await espejo.query('BEGIN')
  // Si alguien está leyendo un informe largo, el TRUNCATE lo espera. Media hora trabado
  // es peor que fallar y reintentar a la hora siguiente, así que se le pone un límite.
  await espejo.query("SET LOCAL lock_timeout = '30s'")

  if (completo) {
    await espejo.query(
      `TRUNCATE ${orden.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`,
    )
    console.log('Espejo vaciado.\n')
  }

  for (const { t, n, w } of plan) {
    const cols = await columnasDe(origen, t)
    // Una columna GENERATED ... STORED la calcula el destino sola, y escribirla es un
    // error. Las IDENTITY sí se escriben, con OVERRIDING SYSTEM VALUE, porque los ids
    // tienen que ser LOS MISMOS: son las FK de todas las demás tablas, y son la clave
    // con la que este script reconoce una fila que ya mandó.
    const nombres = cols.filter((c) => c.is_generated !== 'ALWAYS').map((c) => c.column_name)
    const lista = nombres.map((c) => `"${c}"`).join(', ')
    const hayIdentity = cols.some((c) => c.is_identity === 'YES')
    const pk = await pkDe(origen, t)

    // En modo completo las tablas quedaron vacías: un INSERT pelado alcanza y es más
    // rápido. En ventana hay que pisar lo que ya está, que es TODO el punto de reenviar
    // la ventana entera: así viaja una anulación de hace dos meses.
    const aPisar = nombres.filter((c) => !pk.includes(c))
    // `marcas_familias` es ENTERA su clave primaria: (marca_id, familia) y nada más. No
    // hay ninguna columna que pisar, así que el upsert no es DO UPDATE sino DO NOTHING
    // —la fila que ya está es idéntica a la que llega, por definición—. Sin este caso
    // sale un INSERT pelado y la segunda corrida muere con "duplicate key".
    const conflicto =
      completo || !pk.length
        ? ''
        : ` ON CONFLICT (${pk.map((c) => `"${c}"`).join(', ')}) ` +
          (aPisar.length
            ? `DO UPDATE SET ${aPisar.map((c) => `"${c}" = EXCLUDED."${c}"`).join(', ')}`
            : 'DO NOTHING')

    const mandar = async (filas) => {
      for (let i = 0; i < filas.length; i += LOTE) {
        const lote = filas.slice(i, i + LOTE)
        const valores = []
        const marcas = lote.map(
          (f) =>
            '(' +
            nombres
              .map((c) => {
                valores.push(f[c])
                return '$' + valores.length
              })
              .join(', ') +
            ')',
        )
        await espejo.query(
          `INSERT INTO "${t}" (${lista}) ${hayIdentity ? 'OVERRIDING SYSTEM VALUE ' : ''}` +
            `VALUES ${marcas.join(', ')}${conflicto}`,
          valores,
        )
        copiadas += lote.length
      }
    }

    // Las de producción se leen de a tandas por `id`, así la memoria no depende de
    // cuántos años tenga la fábrica: adentro del snapshot, paginar es consistente.
    // Las maestras son chicas y no todas tienen `id` (`marcas_familias` no), así que van
    // de una.
    if (esProduccion(t)) {
      let ultimo = 0
      for (;;) {
        // LOS PARÉNTESIS ALREDEDOR DEL RECORTE NO SON ESTILO. Casi todos los recortes
        // son un OR de fechas, y `OR` ata más flojo que `AND`: sin paréntesis,
        // `fecha > $1 OR anulado_en > $1 AND id > $2` se lee como
        // `fecha > $1 OR (anulado_en > $1 AND id > $2)` y la paginación deja de
        // avanzar —vuelven las mismas filas para siempre, en un bucle que no termina
        // nunca y que contra una base real no se distingue de "está tardando".
        const cond = [w && `(${w})`, `id > $${w ? 2 : 1}`].filter(Boolean).join(' AND ')
        const args = w ? [corte, ultimo] : [ultimo]
        const filas = (
          await origen.query(
            `SELECT ${lista} FROM "${t}" WHERE ${cond} ORDER BY id LIMIT ${LOTE * 4}`,
            args,
          )
        ).rows
        if (!filas.length) break
        await mandar(filas)
        // Cinturón, por si alguna vez se vuelve a romper el recorte: antes que colgarse
        // callado, que se plante y diga en qué tabla. Un bucle infinito adentro de una
        // tarea programada de las 7 de la mañana no deja ni un error que leer.
        const siguiente = filas[filas.length - 1].id
        if (!(siguiente > ultimo)) {
          throw new Error(`${t}: la paginación no avanza (id ${siguiente} tras ${ultimo}).`)
        }
        ultimo = siguiente
      }
    } else {
      await mandar((await origen.query(`SELECT ${lista} FROM "${t}"`)).rows)
    }

    console.log(`  ${t.padEnd(24)} ${String(n).padStart(8)} filas`)
  }

  // ---- las maestras que se borraron en la planta
  //
  // `marcas_familias` se vacía y se vuelve a llenar cada vez que se edita una marca, y la
  // migración 010 borró operarios. Sin esto, una marca que dejó de hacer yogur lo sigue
  // haciendo en el espejo para siempre.
  //
  // Van DESPUÉS de todos los upserts y en orden inverso —hijos antes que padres— para que
  // ninguna fila se borre mientras algo que acaba de llegar todavía la apunta. Las de
  // producción no se tocan: ahí no se borra nunca, y si alguna vez pasara, lo arregla la
  // copia completa de la noche.
  if (!completo) {
    for (const t of [...orden].reverse().filter((x) => !esProduccion(x))) {
      const pk = await pkDe(origen, t)
      if (!pk.length) continue
      const clave = (f) => pk.map((c) => String(f[c])).join('\u0000')
      const vivas = new Set(
        (await origen.query(`SELECT ${pk.map((c) => `"${c}"`).join(', ')} FROM "${t}"`)).rows.map(clave),
      )
      const muertas = (
        await espejo.query(`SELECT ${pk.map((c) => `"${c}"`).join(', ')} FROM "${t}"`)
      ).rows.filter((f) => !vivas.has(clave(f)))
      for (const f of muertas) {
        await espejo.query(
          `DELETE FROM "${t}" WHERE ${pk.map((c, i) => `"${c}" = $${i + 1}`).join(' AND ')}`,
          pk.map((c) => f[c]),
        )
      }
      if (muertas.length) console.log(`  ${t.padEnd(24)} ${String(muertas.length).padStart(8)} borradas`)
    }
  }

  // ---- las secuencias
  //
  // No es por el espejo, que nunca inserta nada por su cuenta. Es por el día que alguien
  // tenga que levantar el sistema CONTRA esta base: sin esto, la primera carga choca con
  // un id que ya existe, porque los ids entraron a mano y la secuencia quedó en 1.
  for (const { t } of plan) {
    for (const c of (await columnasDe(origen, t)).filter((x) => x.is_identity === 'YES')) {
      await espejo.query(
        `SELECT setval(pg_get_serial_sequence($1, $2),
                       GREATEST((SELECT COALESCE(MAX("${c.column_name}"), 0) FROM "${t}"), 1))`,
        [t, c.column_name],
      )
    }
  }

  // ---- el sello
  await espejo.query(
    `INSERT INTO ${SELLO} (id, datos_hasta, copiado_en, filas, modo, completo_en, origen)
          VALUES (1, $1, now(), $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET datos_hasta = EXCLUDED.datos_hasta,
            copiado_en = EXCLUDED.copiado_en, filas = EXCLUDED.filas, modo = EXCLUDED.modo,
            completo_en = EXCLUDED.completo_en, origen = EXCLUDED.origen`,
    [datosHasta, total, modo, completo ? datosHasta : (antes?.completo_en ?? null), hostname()],
  )

  await espejo.query('COMMIT')
} catch (e) {
  // Que el ROLLBACK no tape el error de verdad: si la conexión se cayó, este también
  // falla, y lo que hay que leer es el primero.
  await espejo.query('ROLLBACK').catch(() => {})
  await origen.query('ROLLBACK').catch(() => {})
  await origen.end().catch(() => {})
  await espejo.end().catch(() => {})
  console.error(`\nNo se copió nada: el espejo quedó como estaba.\n\n  ${e.message}\n`)
  if (/lock_timeout|canceling statement/i.test(e.message)) {
    console.error('Eso fue un informe largo leyendo el espejo. Se reintenta en la próxima corrida.\n')
  }
  process.exit(1)
}

await origen.query('ROLLBACK')

// ------------------------------------------------------------------- 6. verificar

// La cuenta de filas no prueba que los datos estén bien, pero sí atrapa lo único que
// puede salir mal en silencio: que una tabla no haya viajado entera.
console.log('\nVerificando...')
let mal = 0
for (const { t, todas } of plan) {
  const hay = await contar(espejo, t)
  // En modo ventana el espejo tiene que tener TODO lo del origen igual: lo de la ventana
  // recién llegado, y lo viejo que ya estaba de antes.
  if (hay !== todas) {
    console.error(`  ${t}: el origen tiene ${todas}, el espejo ${hay}`)
    mal++
  }
}

const seg = ((Date.now() - arranque) / 1000).toFixed(1)
console.log(
  mal
    ? `\n${mal} tabla(s) no coinciden. La copia se escribió igual —son filas de más en el\n` +
        'espejo, no de menos— pero conviene correr --completo y mirar por qué.\n'
    : `\nEspejo al día: ${copiadas} filas en ${seg} s, datos hasta ` +
        `${datosHasta.toLocaleString('es-AR')}.\n`,
)

await origen.end()
await espejo.end()
process.exit(mal ? 1 : 0)
