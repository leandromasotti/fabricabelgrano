// El remanente de leche: la receta de cada producto y la medición del tanque.
//
//   "Cuando se está registrando un queso, agregar la posibilidad de descontar los
//    litros de leche que se usaron. Sería como la receta, y cada producto va a tener
//    sus litros de leche. Con eso, lo que nos está pidiendo Alexis es que en el tablero
//    de control vayamos teniendo el remanente de leche que hay en la fábrica. El lunes
//    cuando arranca la semana ellos quieren conocer cuál es el remanente que tienen
//    para tomar medidas."                                   — Leandro, 14/12/2026
//
// QUÉ HACE ESTA MIGRACIÓN
//
// Tres cosas, todas aditivas y ninguna destructiva:
//
//   1. `tipos_queso.litros_leche_por_tina`    — la receta del queso
//   2. `productos.litros_leche_por_unidad`    — la receta del yogur
//   3. la tabla `mediciones_tanque`           — el punto de apoyo del saldo
//
// Y renumera las secciones del tablero para hacerle lugar a "Leche en el tanque", que
// el seed inserta sola. Eso no toca ningún dato de producción: `orden` sólo decide en
// qué fila aparece cada sección en la pantalla de configuración.
//
// POR QUÉ LA RECETA ES POR TINA Y NO POR PIEZA
//
// La tina es un volumen fijo de leche; lo que varía es cuántas piezas salen de ella.
// Lo dice el esquema desde el primer día: "Variable por tina: 117 / 120 / 124 según la
// altura de la masa. El sistema no puede asumir un rendimiento fijo." Si la receta
// fuera por pieza, la tina que rindió MEJOR descontaría más leche, que es al revés de
// lo que pasó en la quesería.
//
// POR QUÉ LAS DOS COLUMNAS QUEDAN EN NULL Y NO EN CERO
//
// NULL es "todavía no se sabe" y cero sería "este queso no lleva leche". La diferencia
// no es filosófica: un queso con la receta en cero descuenta cero y el remanente queda
// alto sin que nadie se entere, mientras que uno en NULL aparece en la lista de
// faltantes del tablero y de la pantalla de leche cruda. El servidor rechaza el cero
// justamente para que nadie lo use como "no sé".
//
// Después de aplicar esto, el remanente NO SIRVE TODAVÍA: los 19 quesos y los yogures
// quedan sin receta, así que la producción no descuenta nada. Hay que cargarlas en
// /app/maestros. El tablero lo dice con todas las letras hasta que estén.
//
// POR QUÉ HACE FALTA MEDIR EL TANQUE
//
// El saldo arrastra de un día al otro —si no, el lunes a las siete de la mañana diría
// cero, que es justo cuando lo quieren mirar— y un saldo que arrastra acumula todo lo
// que no pasa por ninguna pantalla: la crema que se separa, las mermas, la leche que se
// vende cruda, lo que no se cargó. En unas semanas el número se despega y nadie lo mira
// más. La medición es cómo se lo vuelve a sincronizar con la realidad.
//
// La tabla arranca VACÍA a propósito. Sin ninguna medición el saldo se calcula desde el
// primer registro cargado, que es una cuenta honesta aunque no sea útil: lo primero que
// hay que hacer en planta es medir el tanque una vez.

import { db, motor } from './../server/db.js'

const confirmar = process.argv.includes('--confirmar')

function destino() {
  if (motor !== 'postgres') return `SQLite (${process.env.DB_PATH ?? 'data/fabrica.db'})`
  const u = new URL(process.env.DATABASE_URL)
  const local = ['localhost', '127.0.0.1', '::1', 'host.docker.internal'].includes(u.hostname)
  return `PostgreSQL en ${u.host}${u.pathname}${local ? '' : '  ← REMOTA'}`
}

async function tieneColumna(tabla, columna) {
  if (motor === 'postgres') {
    const r = await db
      .prepare(
        `SELECT 1 AS hay FROM information_schema.columns
          WHERE table_schema='public' AND table_name=? AND column_name=?`,
      )
      .get(tabla, columna)
    return Boolean(r)
  }
  const cols = await db.prepare(`PRAGMA table_info(${tabla})`).all()
  return cols.some((c) => c.name === columna)
}

async function tieneTabla(tabla) {
  if (motor === 'postgres') {
    const r = await db
      .prepare(
        `SELECT 1 AS hay FROM information_schema.tables
          WHERE table_schema='public' AND table_name=?`,
      )
      .get(tabla)
    return Boolean(r)
  }
  const r = await db
    .prepare("SELECT 1 AS hay FROM sqlite_master WHERE type='table' AND name=?")
    .get(tabla)
  return Boolean(r)
}

/**
 * Si una columna ya tiene puesto su CHECK de "mayor que cero". Sólo PostgreSQL: en
 * SQLite no se puede agregar un CHECK a una tabla que ya existe sin recrearla entera,
 * y la base de la planta es PostgreSQL.
 */
async function tieneCheck(tabla, columna) {
  if (motor !== 'postgres') return true
  const r = await db
    .prepare(
      `SELECT 1 AS hay
         FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid
        WHERE t.relname = ? AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) LIKE ?`,
    )
    .get(tabla, `%${columna}%> (0)%`)
  return Boolean(r)
}

// El orden que tienen que quedar las secciones del tablero, con la nueva en el medio.
// Se escribe entero y no como un "+1 a los de abajo": corrido dos veces, un incremento
// deja la lista desordenada y este archivo tiene que poder correrse las veces que haga
// falta sin cambiar nada la segunda.
const ORDEN_SECCIONES = [
  ['recepcion', 1],
  ['tanque', 2],
  ['lecheria', 3],
  ['yogur', 4],
  ['queso', 5],
  ['pedidos', 6],
  ['alertas', 7],
]

const pasos = [
  {
    titulo: 'Columna tipos_queso.litros_leche_por_tina',
    async hace_falta() {
      return !(await tieneColumna('tipos_queso', 'litros_leche_por_tina'))
    },
    detalle() {
      return 'la receta del queso; queda vacía en los 19 quesos y hay que cargarla a mano'
    },
    async aplica() {
      const tipo = motor === 'postgres' ? 'NUMERIC(10,2)' : 'REAL'
      await db.exec(`ALTER TABLE tipos_queso ADD COLUMN litros_leche_por_tina ${tipo}`)
      return tipo
    },
  },
  {
    titulo: 'Columna productos.litros_leche_por_unidad',
    async hace_falta() {
      return !(await tieneColumna('productos', 'litros_leche_por_unidad'))
    },
    detalle() {
      return 'la receta del yogur, por unidad; queda vacía'
    },
    async aplica() {
      const tipo = motor === 'postgres' ? 'NUMERIC(10,3)' : 'REAL'
      await db.exec(`ALTER TABLE productos ADD COLUMN litros_leche_por_unidad ${tipo}`)
      return tipo
    },
  },
  {
    // ESTE PASO NACIO DE PROBAR VALORES RAROS A PROPOSITO.
    //
    // El esquema 001 declara las dos columnas con CHECK (> 0). Esta migración, que es
    // por donde pasó la planta, las agregaba SIN el check: una instalación nueva y una
    // migrada terminaban con reglas distintas, y la migrada aceptaba en silencio una
    // receta de cero.
    //
    // Una receta en cero es peor que no tenerla: la columna no es NULL, así que el
    // queso no figura entre los que faltan, y cada tina descuenta cero. El remanente
    // queda alto sin que nadie avise.
    //
    // Por eso el paso hace las dos cosas: primero devuelve a NULL los ceros que ya
    // hubiera —vuelven a aparecer como "falta cargar", que es la verdad— y después pone
    // el CHECK. En ese orden, porque el CHECK no entra si quedan filas que lo violan.
    titulo: 'Las recetas en cero vuelven a "falta cargarla"',
    // ESTE hace_falta() CORRE ANTES DE QUE LOS DOS PASOS DE ARRIBA SE HAYAN APLICADO.
    //
    // En simulacion -que es como lo corre instalar\actualizar.ps1 antes de tocar nada-
    // los pasos anteriores dicen "HARIA" y no crean la columna. Preguntar aca por
    // `litros_leche_por_tina <= 0` reventaba con 42703, "no existe la columna", contra
    // una base que todavia no habia pasado por esta migracion: es decir, contra
    // EXACTAMENTE la base que la necesita. La planta no se podia actualizar, y el
    // actualizador lo reportaba como "no pudo leer la base, revisa que PostgreSQL este
    // andando" -que mandaba a mirar al lugar equivocado-.
    //
    // No se vio antes porque en SQLite no pasa: db-sqlite.js auto-sana el esquema al
    // importarse, asi que la columna ya esta. Y las pruebas contra PostgreSQL se
    // hicieron con mudar-base.mjs --solo-esquema --confirmar, que aplica todo junto y
    // nunca simula un paso contra una base a medias.
    //
    // Si la columna todavia no existe, este paso HACE FALTA igual: los pasos de arriba
    // la van a crear SIN el CHECK -un ALTER TABLE ADD COLUMN pelado- y este es el que
    // lo agrega. Asi que la respuesta correcta es true, sin preguntar por los ceros:
    // en una columna que no existe todavia no hay ninguno.
    async hace_falta() {
      const hayColumnas =
        (await tieneColumna('tipos_queso', 'litros_leche_por_tina')) &&
        (await tieneColumna('productos', 'litros_leche_por_unidad'))
      if (!hayColumnas) return true

      const q = await db
        .prepare('SELECT COUNT(*) AS n FROM tipos_queso WHERE litros_leche_por_tina <= 0')
        .get()
      const y = await db
        .prepare('SELECT COUNT(*) AS n FROM productos WHERE litros_leche_por_unidad <= 0')
        .get()
      const ceros = Number(q.n) + Number(y.n)
      return (
        ceros > 0 ||
        !(await tieneCheck('tipos_queso', 'litros_leche_por_tina')) ||
        !(await tieneCheck('productos', 'litros_leche_por_unidad'))
      )
    },
    detalle() {
      return 'un cero no es una receta: vuelve a NULL y la base deja de aceptarlo'
    },
    async aplica() {
      const q = await db
        .prepare('UPDATE tipos_queso SET litros_leche_por_tina = NULL WHERE litros_leche_por_tina <= 0')
        .run()
      const y = await db
        .prepare('UPDATE productos SET litros_leche_por_unidad = NULL WHERE litros_leche_por_unidad <= 0')
        .run()
      const limpiadas = (q.changes ?? 0) + (y.changes ?? 0)

      const partes = []
      if (limpiadas) partes.push(`${limpiadas} receta(s) en cero vueltas a vacío`)
      if (motor === 'postgres') {
        if (!(await tieneCheck('tipos_queso', 'litros_leche_por_tina'))) {
          await db.exec(
            'ALTER TABLE tipos_queso ADD CONSTRAINT tipos_queso_litros_leche_por_tina_check CHECK (litros_leche_por_tina > 0)',
          )
          partes.push('CHECK en tipos_queso')
        }
        if (!(await tieneCheck('productos', 'litros_leche_por_unidad'))) {
          await db.exec(
            'ALTER TABLE productos ADD CONSTRAINT productos_litros_leche_por_unidad_check CHECK (litros_leche_por_unidad > 0)',
          )
          partes.push('CHECK en productos')
        }
      }
      return partes.length ? partes.join(' + ') : 'no había ceros ni faltaba el CHECK'
    },
  },
  {
    titulo: 'Tabla mediciones_tanque',
    async hace_falta() {
      return !(await tieneTabla('mediciones_tanque'))
    },
    detalle() {
      return 'arranca vacía: hasta la primera medición el saldo cuenta desde el principio'
    },
    async aplica() {
      if (motor === 'postgres') {
        await db.exec(`
          CREATE TABLE mediciones_tanque (
            id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            fecha_hora  TIMESTAMPTZ   NOT NULL,
            litros      NUMERIC(10,2) NOT NULL CHECK (litros >= 0),
            observacion TEXT,
            anulado     BOOLEAN       NOT NULL DEFAULT false,
            anulado_en  TIMESTAMPTZ
          )
        `)
        await db.exec('CREATE INDEX ON mediciones_tanque (fecha_hora)')
        // Como todas las demás: activada y sin políticas, que es el default seguro.
        await db.exec('ALTER TABLE mediciones_tanque ENABLE ROW LEVEL SECURITY')
      } else {
        await db.exec(`
          CREATE TABLE mediciones_tanque (
            id          INTEGER PRIMARY KEY,
            fecha_hora  TEXT NOT NULL,
            litros      REAL NOT NULL,
            observacion TEXT,
            anulado     INTEGER NOT NULL DEFAULT 0,
            anulado_en  TEXT
          )
        `)
        await db.exec(
          'CREATE INDEX IF NOT EXISTS idx_mediciones_tanque ON mediciones_tanque(fecha_hora)',
        )
      }
      return 'creada, vacía'
    },
  },
  {
    // LA INSERTA LA MIGRACIÓN Y NO EL SEED, aunque el seed también sepa hacerlo.
    //
    // La tarea programada de la planta corre `node server\\index.js` directo: el seed
    // sólo pasa por `npm start`, que ahí no se usa. Dejarlo en manos del seed
    // significaba que la sección no existiera nunca en la base de la fábrica y que no
    // se pudiera apagar desde la pantalla de configuración. En el tablero se ve igual
    // —una sección que el servidor no nombra se muestra— así que el síntoma habría
    // sido "está en la pared y no hay forma de sacarla".
    titulo: 'Sección "Leche en el tanque" del tablero',
    async hace_falta() {
      const r = await db
        .prepare('SELECT 1 AS hay FROM tablero_secciones WHERE clave = ?')
        .get('tanque')
      return !r
    },
    detalle() {
      return 'visible; se apaga desde /app/pantallas como cualquier otra'
    },
    async aplica() {
      await db
        .prepare(
          `INSERT INTO tablero_secciones (clave, nombre, descripcion, visible, orden)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          'tanque',
          'Leche en el tanque',
          'Remanente de leche cruda y lo que se consumió hoy',
          true,
          2,
        )
      return 'insertada, visible'
    },
  },
  {
    titulo: 'Orden de las secciones del tablero',
    async hace_falta() {
      // Sólo si alguna está fuera de lugar. Las secciones que todavía no existen —la
      // nueva, en una base que no corrió el seed— no cuentan: las inserta el seed al
      // arrancar el servidor, ya con su orden.
      for (const [clave, orden] of ORDEN_SECCIONES) {
        const r = await db
          .prepare('SELECT orden FROM tablero_secciones WHERE clave = ?')
          .get(clave)
        if (r && Number(r.orden) !== orden) return true
      }
      return false
    },
    detalle() {
      return 'para hacerle lugar a "Leche en el tanque"; no toca ningún dato de producción'
    },
    async aplica() {
      let n = 0
      for (const [clave, orden] of ORDEN_SECCIONES) {
        const r = await db
          .prepare('UPDATE tablero_secciones SET orden = ? WHERE clave = ?')
          .run(orden, clave)
        n += r.changes ?? 0
      }
      return `${n} sección(es) renumerada(s)`
    },
  },
]

console.log(`\nBase: ${destino()}`)
console.log(confirmar ? 'Modo: APLICANDO\n' : 'Modo: simulación (agregá --confirmar para aplicar)\n')

let pendientes = 0
for (const paso of pasos) {
  if (!(await paso.hace_falta())) {
    console.log(`  ya estaba   ${paso.titulo}`)
    continue
  }
  pendientes++
  if (!confirmar) {
    console.log(`  HARÍA       ${paso.titulo}  (${paso.detalle()})`)
    continue
  }
  console.log(`  hecho       ${paso.titulo}  (${await paso.aplica()})`)
}

console.log(
  !pendientes
    ? '\nNo había nada que hacer: la base ya estaba al día.'
    : confirmar
      ? `\n${pendientes} paso(s) aplicado(s).`
      : `\n${pendientes} paso(s) pendiente(s). Volvé a correrlo con --confirmar.`,
)

console.log(`
No cambia ningún registro ya cargado. Las dos columnas quedan vacías y la tabla de
mediciones arranca sin filas.

FALTAN DOS PASOS QUE NO SON DE LA BASE, y hasta que estén el remanente NO SIRVE:

  1. CARGAR LAS RECETAS en /app/maestros
       Quesos    -> litros de leche por TINA de cada queso
       Productos -> litros de leche por UNIDAD de cada yogur
     Un queso sin receta no descuenta nada. El tablero y la pantalla de leche cruda
     listan cuáles faltan hasta que estén todas.

  2. MEDIR EL TANQUE una vez, en /app/leche-cruda -> "Medir el tanque"
     Hasta que eso pase NO HAY REMANENTE: el saldo necesita un punto de apoyo y el
     sistema no inventa uno, así que las dos pantallas dicen "falta medir el tanque"
     en lugar de un número. Conviene hacerlo un lunes temprano, antes del primer
     camión.

Después alcanza con volver a medir cada tanto —una vez por semana es razonable— para
que la cuenta no se despegue. La diferencia contra lo que decía el sistema queda en el
historial de mediciones, y es la única forma de ver si hay una pérdida de verdad.
`)

process.exit(0)
