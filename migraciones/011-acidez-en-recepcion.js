// La acidez de la leche cruda, en grados Dornic.
//
//   "En la parte del laboratorio donde se carga la leche, deberíamos agregar el nivel de
//    ácido como un parámetro adicional."  — Alexis, por Leandro, 2026-12-11
//
// POR QUÉ VA EN `recepciones` Y NO EN UNA TABLA DE LABORATORIO
//
// Porque se mide en el mismo momento y sobre la misma cosa que los litros y la
// temperatura: la entrega de un tambo. Una tabla aparte obligaría a aparear dos
// registros por fecha y tambo para contestar "¿cómo vino la leche del tambo 14?", que es
// la única pregunta que este dato existe para contestar. Cuando el laboratorio sume los
// controles que NO son de recepción —el pH de bajada de una tina, el ensayo de vida útil
// de una muestra— eso sí va a ser otra entidad, porque cuelga de otra cosa.
//
// GRADOS DORNIC, NO pH NI PORCENTAJE
//
// Confirmado con Leandro el 2026-12-12. Leche fresca da 14-18 °D; por encima de 18 se
// observa o se rechaza. Es la misma medición que el "% de acidez láctica" multiplicada
// por 100, así que si algún día el equipo informa en porcentaje se convierte sin perder
// nada.
//
// EL RANGO ES ANCHO A PROPÓSITO
//
// 5 a 50 no es "acidez normal": es el rango en que el número puede ser cierto. Leche
// cortada da 30 y pico y tiene que poder registrarse —es justamente el caso que importa.
// Lo que el CHECK atrapa es el error de tipeo: un 160 por un 16,0, o un cero. Misma
// lógica que `litros_razonables`, que acepta de 50 a 60000 y no "lo que suele venir".
//
// El aviso de "acidez alta" vive en la pantalla y no en la base, por la misma razón: un
// dato fuera de lo común se registra y se marca, no se rechaza.

import { db, motor } from './../server/db.js'

const confirmar = process.argv.includes('--confirmar')

// Arriba de esto la tablet lo muestra en rojo. No bloquea nada.
export const ACIDEZ_ALTA = 18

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
    titulo: 'Columna recepciones.acidez',
    async hace_falta() {
      return !(await tieneColumna('recepciones', 'acidez'))
    },
    detalle() {
      return 'grados Dornic, un decimal, opcional'
    },
    async aplica() {
      if (motor === 'postgres') {
        // El CHECK va junto con la columna: una restricción que se agrega "después"
        // suele no agregarse nunca.
        await db.exec(`
          ALTER TABLE recepciones ADD COLUMN acidez NUMERIC(4,1);
          ALTER TABLE recepciones ADD CONSTRAINT acidez_razonable
            CHECK (acidez IS NULL OR acidez BETWEEN 5 AND 50);
        `)
        return 'NUMERIC(4,1) + CHECK 5-50'
      }
      // SQLite no deja agregar un CHECK con ALTER TABLE, y rehacer la tabla entera para
      // esto sería cambiar una validación por un riesgo. El servidor valida el rango
      // igual en los dos motores, así que acá la columna va sola.
      await db.exec(`ALTER TABLE recepciones ADD COLUMN acidez REAL`)
      return 'REAL (el CHECK lo hace el servidor)'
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
La acidez queda OPCIONAL y vacía en todo lo ya registrado. No se inventa un valor
para las entregas viejas: no medirla y medir 0 son cosas distintas, y una recepción
sin acidez tiene que poder distinguirse de una con acidez cero.
`)

process.exit(0)
