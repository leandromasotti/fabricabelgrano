// La tabla que dice de cuándo son los datos del espejo.
//
//   "Tengo un hosting donde podríamos subir esos datos para poder tener acceso con una
//    app simple desde fuera de la fábrica."                    — Leandro, 15/12/2026
//
// El diseño entero está en docs/15-informes-en-la-web.md. Esta migración agrega la
// única pieza del espejo que vive en la base.
//
// QUÉ HACE
//
// Una sola cosa: crea `espejo_estado`, una tabla de UNA SOLA FILA. No toca ningún dato.
//
// POR QUÉ VA EN EL ESQUEMA COMPARTIDO Y NO SÓLO EN EL ESPEJO
//
// Porque `herramientas/espejo.mjs` arranca comparando los esquemas de las dos puntas y
// se planta si no coinciden. Si esta tabla existiera sólo del lado del hosting, esa
// comparación marcaría una diferencia en cada corrida y el espejo no saldría nunca.
//
// Del lado de la planta la tabla queda vacía para siempre, y está bien que quede: ocupa
// nada y es el precio de que las dos bases sean la misma base.
//
// POR QUÉ UNA SOLA FILA Y NO UN HISTORIAL
//
// Porque lo que se pregunta es "¿hasta cuándo está completo esto?", y eso tiene una sola
// respuesta: la de ahora. Un historial de copias es un registro de operación, y para eso
// está el log de la tarea programada, que además sobrevive a que el espejo se vacíe.
//
// El CHECK (id = 1) es lo que hace que sea de una fila de verdad y no por costumbre: un
// INSERT de más falla en la base en vez de dejar dos sellos y que el informe elija mal.
//
// LAS DOS FECHAS SON DISTINTAS Y LAS DOS HACEN FALTA
//
//   datos_hasta  el now() DEL ORIGEN, leído adentro del snapshot. Es lo que el informe
//                tiene que mostrar: hasta qué momento el dato está completo.
//   copiado_en   cuándo terminó de escribirse la copia. Sirve para ver cuánto tardó.
//
// Al que lee un informe le importa la primera. Mostrar la segunda sería decirle "esto se
// escribió hace 3 minutos" cuando los datos pueden ser de hace una hora.
//
// `completo_en` ES LA QUE DELATA LA FALLA SILENCIOSA
//
// El espejo manda una ventana de 90 días cada hora y una copia completa de madrugada. Si
// la copia completa lleva una semana rota, las corridas horarias siguen andando y todo
// se ve bien: lo único que deja de llegar son las anulaciones de algo más viejo que la
// ventana. Nadie lo nota, porque el número que queda mal se ve perfectamente razonable.
//
// `completo_en` es el único lugar donde eso se ve. Un informe que la muestre —o una
// alarma que mire si pasó más de un día— convierte una falla invisible en una visible.

import { db, motor } from './../server/db.js'

const confirmar = process.argv.includes('--confirmar')

function destino() {
  if (motor !== 'postgres') return `SQLite (${process.env.DB_PATH ?? 'data/fabrica.db'})`
  const u = new URL(process.env.DATABASE_URL)
  const local = ['localhost', '127.0.0.1', '::1', 'host.docker.internal'].includes(u.hostname)
  return `PostgreSQL en ${u.host}${u.pathname}${local ? '' : '  ← REMOTA'}`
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
    .prepare(`SELECT 1 AS hay FROM sqlite_master WHERE type='table' AND name=?`)
    .get(tabla)
  return Boolean(r)
}

const pasos = [
  {
    titulo: 'Tabla espejo_estado',
    async hace_falta() {
      return !(await tieneTabla('espejo_estado'))
    },
    detalle() {
      return 'una sola fila con el sello de la última copia; queda vacía hasta que el espejo corra'
    },
    async aplica() {
      // TIMESTAMPTZ en PostgreSQL y TEXT en SQLite, que es la misma convención que usa
      // todo el resto del esquema para las fechas.
      const fecha = motor === 'postgres' ? 'TIMESTAMPTZ' : 'TEXT'
      await db.exec(`
        CREATE TABLE espejo_estado (
          id          INTEGER     PRIMARY KEY CHECK (id = 1),
          datos_hasta ${fecha}    NOT NULL,
          copiado_en  ${fecha}    NOT NULL,
          filas       INTEGER     NOT NULL,
          modo        TEXT        NOT NULL CHECK (modo IN ('ventana', 'completo')),
          completo_en ${fecha},
          origen      TEXT        NOT NULL
        )
      `)
      return 'una fila como máximo, con CHECK (id = 1)'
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
No cambia ningún registro ya cargado, y en la base de la planta esta tabla queda vacía
para siempre: la llena el espejo, del lado del hosting.

LO QUE FALTA PARA QUE EL ESPEJO ANDE, en orden:

  1. Probar que la planta puede salir al puerto del hosting. Eso es lo que hace
     4-PROBAR-CONEXION.cmd, y es lo único que puede tirar abajo todo el diseño.

  2. Armar el esquema del espejo, una sola vez:
       DESTINO=<url del hosting> node herramientas/mudar-base.mjs --solo-esquema --confirmar

  3. El primer envío, completo, a mano y mirándolo:
       ESPEJO_URL=<url> node herramientas/espejo.mjs --completo --confirmar

  4. Recién ahí las tareas programadas. Sin el paso 3 la primera corrida horaria se
     encuentra con una base vacía, y una ventana de 90 días sobre una base vacía deja
     afuera todo lo anterior.

EL ROL DE SÓLO LECTURA NO ES OPCIONAL. Si el sitio web se conecta con el dueño de la
base y alguien carga un pedido desde afuera, a la hora siguiente el espejo lo borra sin
avisar. El SQL está en docs/15-informes-en-la-web.md.
`)

process.exit(0)
