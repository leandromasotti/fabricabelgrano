// La tercera receta: cuánta leche cruda hace falta para un litro envasado.
//
//   "Hay que tener en cuenta la fórmula que se usa para la leche. Un litro de leche
//    que entra en leche cruda no es el litro de leche que sale en sachet, hay una
//    diferencia y eso se define por una fórmula, que quizás podría variar entre leche
//    entera, pasteurizada y descremada."              — Leandro, 15/12/2026
//
// QUÉ HACE
//
// Una sola cosa: agrega `productos.litros_crudos_por_litro`, vacía, para los productos
// de la familia `leche`.
//
// QUÉ ESTABA MAL
//
// El remanente descontaba los pallets de lechería por sus litros, y esos litros son de
// producto YA ENVASADO: `envases.litros_por_pallet` es bultos × unidades × litros por
// unidad. O sea que daba por hecho que un litro de leche cruda es un litro de sachet.
//
// No lo es. Entre el tanque y el sachet se pierde en las cañerías, en el arranque y la
// parada de la línea, en el descarte de las primeras unidades. Y en la descremada lo
// que falta ni siquiera se perdió: se fue como crema.
//
// El error iba SIEMPRE para el mismo lado —el remanente quedaba alto, el sistema decía
// que había más leche de la que había— y como es un porcentaje no se nota en un día.
// Se nota a fin de mes, cuando el tanque medido no coincide con el calculado y no hay
// manera de saber cuál de los dos está mal.
//
// POR QUÉ POR LITRO ENVASADO Y NO POR UNIDAD
//
// El sachet de un litro, el de medio y la botella son tres formatos del mismo producto,
// y el operario los elige pallet por pallet. Un factor por litro vale para los tres. Uno
// por unidad habría que cargarlo para cada combinación de producto y envase, y volver a
// cargarlo el día que aparezca un formato nuevo.
//
// EL PISO DE 1, QUE ES LA PARTE QUE MÁS IMPORTA
//
// De un litro de leche cruda no puede salir más de un litro envasado. Por eso el CHECK
// arranca en 1 y no en "mayor que cero": ataja el error más probable de todos, que es
// cargar 0,95 pensando en "95% de rendimiento", que es como se habla en planta. El
// número que va acá es el recíproco: 1,053.
//
// Sin ese piso, un 0,95 entraría sin protestar y el remanente quedaría todavía más alto
// que antes de esta migración. Un error que empeora lo que vino a arreglar es peor que
// no haber hecho nada.
//
// EL CHECK VA EN LOS DOS MOTORES, Y ESO ES NUEVO
//
// La 014 agregó sus columnas sin CHECK y hubo que volver con un paso extra: una
// instalación nueva y una migrada terminaban con reglas distintas. Acá la columna nace
// con su CHECK de entrada, en PostgreSQL y en SQLite —que lo acepta en ADD COLUMN,
// probado— así que las dos puntas quedan iguales desde el primer día.
//
// OJO CON LO QUE VA A PASAR AL APLICARLA
//
// El remanente SUBE de golpe, y es lo correcto. Hasta ahora los pallets descontaban
// 1:1; a partir de acá, los que no tengan factor cargado no descuentan NADA, igual que
// un queso sin receta. El tablero y la pantalla de leche cruda dicen cuáles faltan.
// El número vuelve a su lugar en cuanto se carguen los tres factores.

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
    titulo: 'Columna productos.litros_crudos_por_litro',
    async hace_falta() {
      return !(await tieneColumna('productos', 'litros_crudos_por_litro'))
    },
    detalle() {
      return 'la receta de la leche; queda vacía y hasta que se cargue los pallets no descuentan'
    },
    async aplica() {
      const tipo = motor === 'postgres' ? 'NUMERIC(6,3)' : 'REAL'
      await db.exec(
        `ALTER TABLE productos ADD COLUMN litros_crudos_por_litro ${tipo}` +
          ' CHECK (litros_crudos_por_litro >= 1 AND litros_crudos_por_litro <= 3)',
      )
      return `${tipo} con CHECK entre 1 y 3`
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
No cambia ningún registro ya cargado. La columna queda vacía en los tres productos de
leche.

EL REMANENTE VA A SUBIR APENAS SE APLIQUE ESTO, y está bien que suba.

Hasta ahora cada pallet descontaba del tanque sus litros de producto envasado, como si
un litro de leche cruda diera un litro de sachet. A partir de acá, un producto sin su
factor cargado NO DESCUENTA NADA —la misma regla que un queso sin receta— así que la
lechería deja de restar hasta que alguien complete los números.

LO QUE HAY QUE HACER, en /app/maestros -> Productos:

  Cargar el factor de Entera, Descremada y Largavida: cuántos litros de leche CRUDA
  hacen falta para envasar UN LITRO de producto. Va entre 1 y 3.

  Si en planta lo dicen como rendimiento —"de la entera sacamos el 97%"— el número que
  va acá es el de dar vuelta esa cuenta: 100 / 97 = 1,031.

  La descremada va a dar bastante más alto que la entera, y no porque el proceso sea
  peor: lo que no sale como leche sale como crema.

SI NADIE SABE LOS NÚMEROS, se pueden medir en vez de adivinarlos. Midiendo el tanque un
par de semanas, la diferencia entre lo medido y lo calculado ES la pérdida de proceso.
Conviene arrancar con lo que diga planta y corregirlo con eso.
`)

process.exit(0)
