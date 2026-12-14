// Cargar algo de un día anterior, en los seis sectores.
//
//   "A los chicos les pasó que se olvidaron de anotar la última tina y me la anotaron
//    hoy. La de ayer, y me la anotaron hoy. (...) Tendrían que poder volver a marcar,
//    por ejemplo, el día anterior y cargar una tina nueva o algo que se hayan olvidado
//    cargar. Obviamente que se guarda la fecha de modificación, pero tendrían que poder
//    hacerlo."   — Alexis, audio del 2026-12-08
//
// QUÉ HACE ESTA MIGRACIÓN
//
// Una sola cosa: agregar `registrado_en` a las seis tablas de los sectores. El resto del
// cambio —el día elegido en la tablet, la validación— es código y no necesita migración.
//
// POR QUÉ HACE FALTA LA COLUMNA
//
// Porque desde ahora `fecha_hora` puede ser de ayer, y sin una segunda fecha el sistema
// pierde la capacidad de distinguir "se registró cuando pasó" de "se registró tres días
// después". Esa distinción es justamente la que vuelve confiable la carga atrasada: con
// ella, una tina de ayer cargada hoy es un dato trazable; sin ella, es un dato que
// alguien movió y nadie puede auditar.
//
// Alexis lo da por sentado ("obviamente que se guarda la fecha de modificación"), y
// tiene razón en darlo por sentado: `recepciones` ya la tenía desde el primer día, por
// la leche del fin de semana. Esto le da lo mismo al resto.
//
// POR QUÉ QUEDA EN NULL LO VIEJO Y NO SE RELLENA CON `fecha_hora`
//
// Hasta esta semana las dos fechas coincidían siempre, porque no había forma de cargar
// nada con otra fecha. Sería cierto, entonces, copiar `fecha_hora` en `registrado_en`
// para todo lo anterior. Pero no se hace: un valor copiado se lee después como un hecho
// registrado, y no lo es. NULL dice lo que realmente sabemos —"de esta fila no se anotó
// cuándo se tecleó"— y se interpreta sin ambigüedad: todo lo anterior al 13/12/2026 se
// cargó en el momento, porque no existía la alternativa.
//
// Es el mismo criterio con el que la 011 dejó la acidez vacía en las recepciones viejas:
// no medir y medir cero son cosas distintas.
//
// NO SE AGREGA NOT NULL
//
// Ni siquiera con un DEFAULT. Un NOT NULL DEFAULT now() en una tabla con historia le
// pondría a cada fila vieja la fecha en que se corrió la migración, que es el dato más
// falso de todos: diría que la producción de septiembre se cargó en diciembre.

import { db, motor } from './../server/db.js'

const confirmar = process.argv.includes('--confirmar')

// Las seis tablas de los sectores. `recepciones` no está: ya la tiene.
const TABLAS = [
  ['registros_pallet', 'lechería'],
  ['registros_yogur', 'yogures'],
  ['tinas', 'quesería'],
  ['movimientos_saladero', 'saladero'],
  ['movimientos_maduracion', 'maduración'],
  ['movimientos_envasado', 'envasado'],
]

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

const pasos = TABLAS.map(([tabla, sector]) => ({
  titulo: `Columna ${tabla}.registrado_en`,
  async hace_falta() {
    return !(await tieneColumna(tabla, 'registrado_en'))
  },
  detalle() {
    return `${sector}; queda vacía en lo ya registrado`
  },
  async aplica() {
    // El tipo es lo único que cambia entre motores. Nullable en los dos, a propósito.
    const tipo = motor === 'postgres' ? 'TIMESTAMPTZ' : 'TEXT'
    await db.exec(`ALTER TABLE ${tabla} ADD COLUMN registrado_en ${tipo}`)
    return tipo
  },
}))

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
Nada de lo ya cargado cambia de fecha. \`registrado_en\` queda en NULL para todo lo
anterior, que se lee como "se cargó el mismo día": hasta ahora no había otra forma.

El límite para elegir un día anterior es de 30 días, y lo aplica el servidor en los
seis sectores. Lo más viejo que eso se corrige desde el escritorio.
`)

process.exit(0)
