// Los litros del total del dia dejan de verse en la tablet de lecheria.
//
//   "en la tablet de lecheria se muestran la cantidad de pallet y de litros, quiero que
//    se oculte la parte de Litros por default. Que exista una settings para prenderla si
//    en algun momento lo necesitan."
//                                                        — Leandro, 29/12/2026
//
// Esta migracion NO toca ningun dato cargado ni ninguna columna. Agrega UNA fila a
// `opciones_tablet`, apagada, y con eso la cifra de litros desaparece del carton de
// abajo de lecheria. Los litros SE SIGUEN GUARDANDO en cada registro igual que siempre:
// esto es lo que se muestra, no lo que se calcula. El escritorio, los reportes y el
// tablero de pared los siguen viendo enteros.
//
// POR QUE APAGADA Y NO PRENDIDA
//
// Porque es lo que se pidio, y ademas es lo defendible: lo que el operario de lecheria
// arma y cuenta son PALLETS. Los litros son una cuenta derivada del formato —bultos por
// unidades por litros_por_unidad— y no algo que el mida. Al lado de los pallets quedan
// al mismo nivel, y una cifra grande que nadie en el sector puede verificar invita a
// discutirla en vez de a cargar.
//
// SE PRENDE DE VUELTA SIN TOCAR CODIGO, desde /app/pantallas, igual que el historial.
//
// POR QUE HACE FALTA UNA MIGRACION Y NO ALCANZA EL SEED
//
// Porque el seed corre con `npm start` y la planta NO arranca por ahi: la tarea
// programada corre `server\index.js` pelado (ver instalar/servidor.ps1). Una opcion que
// solo siembra el seed no existiria nunca en la base de la fabrica, y entonces no se
// podria ni apagar ni prender desde la pantalla de configuracion. Mismo razonamiento que
// la seccion "Leche en el tanque" en la migracion 014.
//
// La fila tambien esta en server/seed.js, para las instalaciones nuevas y para el
// desarrollo. Las dos son idempotentes: insertan solo si la clave no esta.
//
// EN RECEPCION NO SE TOCA NADA. Ahi los litros son lo que entra y se mide con el caudal
// del tambo, no una cuenta derivada: son EL dato de la pantalla.

import { db, motor } from './../server/db.js'

const confirmar = process.argv.includes('--confirmar')

const CLAVE = 'litros_lecheria'
const NOMBRE = 'Litros en el total de lechería'
const DESCRIPCION = 'La cifra de litros al lado de los pallets, abajo de la pantalla de lechería'
const ORDEN = 2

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
    titulo: `Opción "${NOMBRE}"`,
    async hace_falta() {
      // Sobre una base tan vieja que ni tiene la tabla no hay nada que hacer: la crea el
      // esquema al arrancar y el seed la llena. Mejor saltearlo que reventar.
      if (!(await tieneTabla('opciones_tablet'))) return false
      const r = await db.prepare('SELECT 1 AS hay FROM opciones_tablet WHERE clave = ?').get(CLAVE)
      return !r
    },
    detalle() {
      return 'APAGADA: los litros dejan de verse en lechería; se prenden desde /app/pantallas'
    },
    async aplica() {
      await db
        .prepare(
          `INSERT INTO opciones_tablet (clave, nombre, descripcion, activo, orden)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(CLAVE, NOMBRE, DESCRIPCION, false, ORDEN)
      return 'insertada, apagada'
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
No cambia ningún registro ya cargado: los litros se siguen guardando en cada pallet.
Esto es lo que la TABLET MUESTRA, y nada más.

QUÉ SE VE DISTINTO: abajo de la pantalla de lechería, donde decía "12 pallets · 8.640
litros", ahora dice "12 pallets" solo. La tablet lo toma al recargar la pantalla.

PARA VOLVER A PRENDERLOS: entrar al escritorio, ir a Pantallas de planta y encender
"${NOMBRE}".

NO TOCA RECEPCIÓN. Ahí los litros son lo que se recibe y se mide, no una cuenta derivada
del formato, y se siguen viendo igual.
`)

process.exit(0)
