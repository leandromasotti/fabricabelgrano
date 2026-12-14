// Que cada sala vea sus propios pallets de leche.
//
//   "Y no me gusta que aparezca en la tablet compartida con yogurt los pallets que van
//    haciendo en la otra tablet, que es la exclusiva de lechería."   — Alexis, 14/12/2026
//
//   "En la tablet de yogur deben verse sólo los pallets que se generaron ahí. Por
//    ejemplo, si hay 10 pallets y 9 fueron de la sección de lechería y sólo uno en la
//    sección de yogures, debería mostrar en cada lugar lo correspondiente."
//
// QUÉ HACE ESTA MIGRACIÓN
//
// Una sola cosa: agregar `sala` a `registros_pallet`. El resto del cambio —el parámetro
// en la URL del kiosco, el filtro en las consultas— es código y no necesita migración.
//
// POR QUÉ HACE FALTA LA COLUMNA
//
// Porque hay DOS tablets cargando en la misma tabla. En la sala del yogur también se
// envasa leche ("también ahí se elabora leche en esas máquinas", Alexis 10/11), así que
// un pallet de leche puede haberse armado en cualquiera de las dos salas, y hasta ahora
// el registro no guardaba en cuál. Sin ese dato no hay forma de separarlos después: el
// operario, la marca y el producto pueden ser los mismos en las dos salas, porque la
// gente rota de puesto.
//
// El síntoma en planta era que el cartón dejaba de servir. El panel de totales existe
// para reemplazar al cartón que el operario tenía colgado, y un operario que armó 1
// pallet veía 10.
//
// POR QUÉ QUEDA EN NULL LO VIEJO Y NO SE RELLENA CON 'lecheria'
//
// Sería tentador: la enorme mayoría de los pallets históricos se armaron en la sala de
// leche. Pero no todos —la tablet compartida ya está en uso— y un valor inventado se lee
// después como un hecho. NULL dice lo que realmente sabemos: "de este pallet no se anotó
// la sala". Mismo criterio que la 012 con `registrado_en` y que la 011 con la acidez.
//
// La consecuencia práctica es chica y dura un día. Los paneles de las tablets son POR
// DÍA y filtran por sala, así que los pallets sin sala no aparecen en ninguna de las dos
// tablets; los informes del escritorio, que no filtran, los siguen contando todos. Si
// esto se instala de noche, a la mañana siguiente cada tablet arranca limpia y la
// cuestión desaparece sola.
//
// NO SE AGREGA NOT NULL, NI CHECK, NI ENUM
//
// Un NOT NULL obligaría a rellenar lo viejo, que es justamente lo que no queremos. Y un
// CHECK o un enum con ('lecheria','yogures') adentro de la base significaría que el día
// que la fábrica abra una tercera sala, la tablet nueva FALLA AL REGISTRAR hasta que
// alguien corra una migración. La lista válida la aplica el servidor, donde equivocarse
// cuesta un reinicio y no un pallet perdido.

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

const pasos = [
  {
    titulo: 'Columna registros_pallet.sala',
    async hace_falta() {
      return !(await tieneColumna('registros_pallet', 'sala'))
    },
    detalle() {
      return 'lechería; queda vacía en los pallets ya registrados'
    },
    async aplica() {
      await db.exec('ALTER TABLE registros_pallet ADD COLUMN sala TEXT')
      return 'TEXT'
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
Ningún pallet ya cargado cambia. \`sala\` queda en NULL para todo lo anterior y esos
pallets dejan de aparecer en el panel de las tablets, que filtra por sala. En los
informes del escritorio se siguen viendo todos: ahí no se filtra.

Como el panel es POR DÍA, conviene aplicar esto de noche: a la mañana siguiente cada
tablet arranca contando lo suyo desde cero y no queda ningún hueco a la vista.

FALTA UN PASO QUE NO ES DE LA BASE: la tablet compartida de yogures tiene que abrir en

    /planta.html?sectores=yogures,lecheria&sala=yogures

La exclusiva de lechería no necesita ningún cambio: sin el parámetro se asume lechería.
Si la compartida está INSTALADA como app, hay que desinstalarla y volver a instalarla —
el start_url queda congelado en el momento de instalar.
`)

process.exit(0)
