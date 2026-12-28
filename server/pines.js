// El PIN que desbloquea la tablet de cada sector.
//
//   "cada sector va a conocer su pin y en base a eso va a poder acceder a desbloquear la
//    tablet para evitar cargas que no son correctas. Entonces cada usuario o cada sector
//    va a ser responsable de su tablet."            — Leandro, 28/12/2026
//
// El porqué de cada decisión está en migraciones/018-pines-de-sector.js y en
// docs/22-pines-de-sector.md. Lo corto, porque conviene tenerlo a mano al leer este
// archivo:
//
//   - El PIN se guarda EN CLARO, porque Alexis tiene que poder volver a mirarlo.
//   - Se verifica EN LA TABLET, porque las tablets funcionan sin red.
//   - Por lo tanto NO ES UNA CONTRASEÑA: es un badén, no una reja. Las contraseñas de
//     verdad son las de usuarios.js, que sí se hashean y sí las verifica el servidor.
//
// ESTE MÓDULO NO BLOQUEA NINGUNA API Y ESO ES A PROPÓSITO.
//
// Es tentador pedir el PIN también en POST /api/registros, y está mal: la cola offline
// reenvía lo cargado HORAS después, desde una tablet que para entonces volvió a trabarse.
// Exigir PIN en la API trabaría la cola y se perdería el trabajo del día. El candado
// tapa la PANTALLA, no el dato.

import { db, ahora } from './db.js'

// Los sectores que pueden tener candado. Es la misma lista que ofrece el lanzador de
// kiosco en public/planta.js, y el orden es el del recorrido de la leche por la planta:
// así el panel de administración se lee como se camina la fábrica.
//
// `recepcion` es la que la planta llama "laboratorio": es el puesto donde se recibe la
// leche cruda y se le mide acidez y temperatura. No hay un sector `laboratorio` aparte.
export const SECTORES_CON_PIN = [
  'recepcion',
  'lecheria',
  'yogures',
  'queseria',
  'saladero',
  'envasado',
  'maduracion',
  'pedidos',
]

export const NOMBRE_DE_SECTOR = {
  recepcion: 'Recepción (laboratorio)',
  lecheria: 'Lechería',
  yogures: 'Yogures',
  queseria: 'Quesería',
  saladero: 'Saladero',
  envasado: 'Envasado',
  maduracion: 'Maduración',
  pedidos: 'Armado de pedidos',
}

// Cuatro dígitos es lo que la gente retiene sin anotarlo, que es justo el punto: un PIN
// anotado en un papel pegado a la tablet no cierra nada. Ocho es el techo porque el
// teclado de la tablet es numérico y con guantes cada toque cuesta.
const FORMA = /^\d{4,8}$/

const SQL = {
  todos: 'SELECT sector, pin, desde, cambiado_en FROM pines_sector ORDER BY sector',
  deSector: 'SELECT sector, pin, desde FROM pines_sector WHERE sector = ?',
  guardar: `INSERT INTO pines_sector (sector, pin, desde, cambiado_en)
            VALUES (@sector, @pin, @desde, @cambiado_en)`,
  cambiar: `UPDATE pines_sector SET pin = @pin, desde = @desde, cambiado_en = @cambiado_en
             WHERE sector = @sector`,
  trabar: 'UPDATE pines_sector SET desde = @desde WHERE sector = @sector',
  trabarTodos: 'UPDATE pines_sector SET desde = @desde',
  borrar: 'DELETE FROM pines_sector WHERE sector = ?',
}

// Mismo motivo que en usuarios.js: `db.prepare` de SQLite compila en el acto y tira de
// forma SINCRÓNICA si la tabla no existe. Sin esto, "falta correr la migración 018" se
// convierte en "el servidor no levanta", y con él se van las nueve tablets.
function preparar(nombre) {
  try {
    return db.prepare(SQL[nombre])
  } catch (e) {
    const romper = () => Promise.reject(e)
    return { get: romper, all: romper, run: romper }
  }
}

const preparadas = new Map()
const q = new Proxy(
  {},
  {
    get(_, nombre) {
      if (!preparadas.has(nombre)) preparadas.set(nombre, preparar(nombre))
      return preparadas.get(nombre)
    },
  },
)

// SI FALTA LA MIGRACIÓN, DECIRLO CON TODAS LAS LETRAS.
//
// El catálogo sigue saliendo igual (candadoDe devuelve null y las tablets entran), así
// que lo único que no anda es ESTA pantalla. Un 500 pelado manda a Alexis a buscar el log
// del servidor; el mensaje lo manda a correr una línea.
const FALTA_MIGRACION =
  'Falta crear la tabla de los PIN. En el servidor de la planta, corré: ' +
  'node migraciones/018-pines-de-sector.js --confirmar'

const sinTabla = (e) => /pines_sector/i.test(String(e?.message ?? ''))

/** Envuelve un handler para que "falta la migración" salga como un mensaje y no como un 500. */
const conAviso =
  (handler) =>
  async (req, res) => {
    try {
      await handler(req, res)
    } catch (e) {
      if (sinTabla(e)) return res.status(503).json({ error: FALTA_MIGRACION })
      throw e
    }
  }

/** Se dice una sola vez al arrancar, como el de usuarios. */
export function avisarPines() {
  q.todos
    .all()
    .then((filas) => {
      const n = filas.length
      if (n) console.log(`PIN de tablets: ${n} sector(es) con candado.`)
    })
    .catch(avisarQueFaltaPines)
}

const avisarQueFaltaPines = () => {
  console.log('PIN de tablets: falta la migración 018. Las tablets entran sin PIN.')
  console.log('                Corré:  node migraciones/018-pines-de-sector.js --confirmar')
}

/**
 * El candado de un sector, tal como viaja en /api/catalogo.
 *
 * Devuelve null si ese sector no tiene PIN cargado, que es el estado inicial de toda la
 * planta: sin fila no hay candado y la tablet entra como entró siempre.
 *
 * NUNCA TIRA. Si falta la migración, si la base está caída, si el sector no existe: el
 * catálogo tiene que seguir saliendo. Una tablet sin catálogo no puede cargar nada, y
 * eso es mucho peor que una tablet sin candado.
 */
export async function candadoDe(sector) {
  try {
    const fila = await q.deSector.get(sector)
    if (!fila) return null
    // El nombre viaja con el candado para que la pantalla trabada diga de qué sector es.
    // En una tablet compartida eso no es decoración: confirma que el operario eligió el
    // sector que quería antes de teclear el PIN del otro.
    return { pin: String(fila.pin), desde: fila.desde, nombre: NOMBRE_DE_SECTOR[sector] ?? sector }
  } catch {
    return null
  }
}

export function montarPines(app) {
  // Toda esta sección está detrás del permiso `usuarios` (ver server/permisos.js). Es
  // control de acceso y la maneja el administrador, así que vive al lado de las
  // contraseñas y no en "Pantallas de planta", que es sobre qué muestran las tablets.

  app.get('/api/pines', conAviso(async (_req, res) => {
    const filas = await q.todos.all()
    const porSector = new Map(filas.map((f) => [f.sector, f]))
    // Se devuelven SIEMPRE los ocho sectores, tengan PIN o no. El panel necesita mostrar
    // los que están sin candado para poder encendérselo; si sólo viniera lo cargado,
    // encender un sector nuevo no tendría desde dónde hacerse.
    res.json(
      SECTORES_CON_PIN.map((sector) => {
        const f = porSector.get(sector)
        return {
          sector,
          nombre: NOMBRE_DE_SECTOR[sector],
          pin: f ? String(f.pin) : null,
          desde: f?.desde ?? null,
          cambiado_en: f?.cambiado_en ?? null,
        }
      }),
    )
  }))

  app.put('/api/pines/:sector', conAviso(async (req, res) => {
    const { sector } = req.params
    if (!SECTORES_CON_PIN.includes(sector)) {
      return res.status(404).json({ error: 'sector inexistente' })
    }

    const pin = String(req.body?.pin ?? '').trim()

    // Sin PIN se apaga el candado de ese sector. Es la salida de emergencia: si algo sale
    // mal un lunes a las 6 de la mañana, Alexis apaga el candado y la planta carga.
    if (!pin) {
      await q.borrar.run(sector)
      return res.json({ ok: true, sector, pin: null })
    }

    if (!FORMA.test(pin)) {
      return res.status(400).json({ error: 'El PIN tiene que ser de 4 a 8 dígitos.' })
    }

    const momento = ahora()
    // Cambiar el PIN traba la tablet en el acto: el PIN viejo deja de servir y el nuevo
    // hay que ir a decírselo al sector. Es lo que uno espera de cambiar una llave.
    const r = await q.cambiar.run({ sector, pin, desde: momento, cambiado_en: momento })
    if (!r.changes) {
      await q.guardar.run({ sector, pin, desde: momento, cambiado_en: momento })
    }
    res.json({ ok: true, sector, pin })
  }))

  // Trabar sin cambiar el PIN: "o cuando Alexis lo quiera".
  //
  // Mueve `desde` a ahora mismo, así que toda tablet de ese sector que haya desbloqueado
  // ANTES vuelve a pedir el PIN. El mismo PIN: esto no lo cambia.
  app.post('/api/pines/:sector/trabar', conAviso(async (req, res) => {
    const { sector } = req.params
    if (!SECTORES_CON_PIN.includes(sector)) {
      return res.status(404).json({ error: 'sector inexistente' })
    }
    const r = await q.trabar.run({ sector, desde: ahora() })
    if (!r.changes) {
      return res.status(400).json({ error: 'Ese sector todavía no tiene PIN.' })
    }
    res.json({ ok: true })
  }))

  app.post('/api/pines/trabar', conAviso(async (_req, res) => {
    await q.trabarTodos.run({ desde: ahora() })
    res.json({ ok: true })
  }))
}
