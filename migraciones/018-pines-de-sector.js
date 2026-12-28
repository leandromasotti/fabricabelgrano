// Un PIN por sector para desbloquear la tablet.
//
//   "cada tablet de cada área tenga un pin diferente (...) al iniciar la mañana se
//    ingrese un pin para desbloquear la tablet de yogures, la tablet de lechería, la
//    tablet de quesería, la tablet de laboratorio. Cada una de esas tablets va a iniciar
//    el día bloqueada. Ese pin va a estar definido desde la parte de administración y
//    Alexis va a poder cambiar el pin periódicamente."
//                                                        — Leandro, 28/12/2026
//
// El diseño entero está en docs/22-pines-de-sector.md. Esta migración agrega UNA tabla,
// que arranca VACÍA, y no toca ningún dato cargado.
//
// MIENTRAS LA TABLA ESTÉ VACÍA NO CAMBIA NADA. Un sector sin fila no tiene PIN y su
// tablet entra como entró siempre. Eso es a propósito: el candado se enciende sector por
// sector desde la administración, no de golpe para toda la planta.
//
// POR QUÉ EL PIN SE GUARDA EN CLARO Y NO HASHEADO
//
// Porque Alexis TIENE que poder volver a mirarlo. El PIN es un dato que se dicta —"el de
// lechería es 4821"— y que se consulta tres semanas después cuando entra alguien nuevo.
// Un hash lo haría irrecuperable y la única salida sería cambiarlo, o sea avisarle a todo
// el sector cada vez que alguien pregunta. Eso no es seguridad, es una molestia que
// termina en un PIN escrito en un papel pegado a la tablet, que es peor.
//
// Y hashearlo tampoco compraría lo que parece. El candado se verifica EN LA TABLET y sin
// red (ver abajo), así que la tablet tiene que tener con qué verificar: cuatro dígitos
// son diez mil combinaciones y se prueban todas en un parpadeo, haya hash o no.
//
// ESTO NO ES UNA CONTRASEÑA Y NO HAY QUE TRATARLO COMO UNA. El PIN evita que el de
// saladero cargue en la tablet de lechería porque pasaba por ahí. No evita nada contra
// alguien que se lo proponga. Para eso están los usuarios de docs/21, que sí tienen
// contraseña hasheada y sí se verifican en el servidor.
//
// POR QUÉ SE VERIFICA EN LA TABLET Y NO EN EL SERVIDOR
//
// Porque las tablets funcionan sin red y todo el sistema está construido sobre eso. Si el
// PIN se validara contra el servidor, la mañana que se caiga el WiFi no se desbloquearía
// ninguna tablet y la planta entera dejaría de registrar. El candado existe para evitar
// cargas en el sector equivocado; dejar a la fábrica sin poder cargar nada sería un
// remedio bastante peor que la enfermedad.
//
// El PIN viaja con /api/catalogo?sector=X, que cada tablet ya pide al arrancar y que ya
// se guarda en localStorage con caída a la copia vieja. Como el catálogo es POR SECTOR,
// cada tablet recibe únicamente el PIN del suyo: la de lechería nunca ve el de saladero.
//
// `pines_sector` NO SE ESPEJA
//
// herramientas/espejo.mjs la excluye a mano, igual que a `sesiones`. El PIN está en claro
// y es un dato de adentro de la planta: no tiene por qué viajar a un servidor de hosting
// cada hora ni figurar en el sitio de informes de afuera, que no tiene tablets.
//
// PARA QUÉ SIRVE LA COLUMNA `desde`
//
// Es el momento a partir del cual hay que volver a desbloquear. La tablet guarda cuándo
// se desbloqueó; si ese momento es anterior a `desde`, se vuelve a trabar.
//
// Eso resuelve las DOS formas de bloquear que pidió la planta con un solo mecanismo:
// la mañana (la tablet se traba sola cuando cambia el día en la zona de la fábrica) y
// "cuando Alexis lo quiera" (el botón de administración pone `desde` en ahora mismo y la
// tablet se traba en cuanto vuelve a pedir el catálogo).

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
    titulo: 'Tabla pines_sector',
    async hace_falta() {
      return !(await tieneTabla('pines_sector'))
    },
    detalle() {
      return 'arranca VACÍA: un sector sin fila no tiene candado y su tablet entra como hoy'
    },
    async aplica() {
      // La clave es el sector y no un id: hay un PIN por sector y no puede haber dos.
      // Cambiar el PIN es un UPDATE sobre la misma fila, no una fila nueva, porque esto
      // no es un historial —el PIN anterior no sirve para nada una vez cambiado—.
      if (motor === 'postgres') {
        await db.exec(`
          CREATE TABLE pines_sector (
            sector      TEXT        PRIMARY KEY,
            pin         TEXT        NOT NULL,
            desde       TIMESTAMPTZ NOT NULL,
            cambiado_en TIMESTAMPTZ NOT NULL
          )
        `)
        // Como todas las demás: activada y sin políticas, que es el default seguro.
        await db.exec('ALTER TABLE pines_sector ENABLE ROW LEVEL SECURITY')
      } else {
        await db.exec(`
          CREATE TABLE pines_sector (
            sector      TEXT PRIMARY KEY,
            pin         TEXT NOT NULL,
            desde       TEXT NOT NULL,
            cambiado_en TEXT NOT NULL
          )
        `)
      }
      return 'una fila por sector con candado; sin fila, sin candado'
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
No cambia ningún registro ya cargado y la tabla queda vacía.

MIENTRAS NO HAYA NINGÚN PIN CARGADO NO CAMBIA NADA. Las nueve pantallas de planta siguen
entrando sin nada, igual que hoy. El candado se enciende sector por sector.

PARA ENCENDERLO: entrar al escritorio como administrador, ir a Usuarios y cargar el PIN
de cada sector en el panel "PIN de las tablets". Cuatro a ocho dígitos.

DESDE QUE UN SECTOR TIENE PIN, su tablet amanece trabada y pide el PIN una vez por día.
Alexis también puede trabarla en el momento, desde ese mismo panel.

UNA TABLET SIN RED SIGUE DESBLOQUEÁNDOSE: el PIN viaja con el catálogo y se verifica en la
tablet. La contra es que un cambio de PIN tarda en llegarle a una tablet sin conexión,
que sigue aceptando el anterior hasta que recupera la red.
`)

process.exit(0)
