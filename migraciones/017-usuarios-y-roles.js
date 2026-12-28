// Usuarios con contraseña y roles para el escritorio.
//
//   "vamos a implementar un mecanismo de usuario y contraseña para lo que es la parte
//    del backend, la parte de reportes, la parte de control de parámetros de
//    configuración y demás (...) le vamos a generar a Alexis un usuario administrador
//    y vamos a empezar de a poco a generar diferentes tipos de roles."
//                                                        — Leandro, 28/12/2026
//
// El diseño entero está en docs/21-usuarios-y-roles.md. Esta migración agrega las dos
// tablas que eso necesita y NO toca ningún dato cargado.
//
// POR QUÉ DOS TABLAS Y NO UNA
//
// `usuarios` es quién puede entrar. `sesiones` es quién está adentro ahora mismo. Son
// cosas distintas y se borran en momentos distintos: las sesiones vencen solas todo el
// tiempo, los usuarios no se borran nunca —se dan de baja, como los operarios, porque
// su nombre tiene que seguir apareciendo donde ya figura—.
//
// Tenerlas separadas es además lo que permite que dar de baja a alguien lo eche en el
// acto: se borran sus sesiones y la próxima pantalla que pida ya no abre. Con la
// contraseña metida en una cookie firmada eso no se puede hacer sin esperar a que venza.
//
// POR QUÉ LA SESIÓN VA EN LA BASE Y NO EN UN TOKEN FIRMADO
//
// Un token firmado no necesita base y es más rápido. Pero es válido hasta que vence,
// pase lo que pase: no hay forma de revocarlo. Esto es un mecanismo de CONTROL —el
// punto entero es poder sacarle el acceso a alguien— así que la revocación no es un
// extra, es el requisito. La base de la planta tiene cientos de filas y una consulta
// por pedido no se nota.
//
// POR QUÉ SE GUARDA EL HASH DEL TOKEN Y NO EL TOKEN
//
// Por la misma razón que no se guarda la contraseña: el que lee la tabla no debería
// poder hacerse pasar por nadie. Un backup de la base, el espejo del hosting, o una
// consulta de diagnóstico mirando por encima del hombro no alcanzan para entrar.
//
// LA TABLA `sesiones` NO SE ESPEJA
//
// `herramientas/espejo.mjs` la excluye a mano, igual que a `espejo_estado`. Una sesión
// abierta en la planta no tiene por qué valer en el sitio de afuera —es otro sitio— y
// copiar tokens vivos a un servidor de hosting cada hora es exactamente lo que no hay
// que hacer. `usuarios` SÍ se espeja, a propósito: así el sitio de informes de afuera
// usa la misma lista de gente y los mismos roles, sin una segunda lista que mantener.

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
    titulo: 'Tabla usuarios',
    async hace_falta() {
      return !(await tieneTabla('usuarios'))
    },
    detalle() {
      return 'arranca VACÍA: mientras no haya ningún usuario el escritorio sigue abierto'
    },
    async aplica() {
      if (motor === 'postgres') {
        await db.exec(`
          CREATE TABLE usuarios (
            id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            usuario       TEXT        NOT NULL UNIQUE,
            nombre        TEXT        NOT NULL,
            rol           TEXT        NOT NULL,
            hash          TEXT        NOT NULL,
            activo        BOOLEAN     NOT NULL DEFAULT true,
            debe_cambiar  BOOLEAN     NOT NULL DEFAULT false,
            creado_en     TIMESTAMPTZ NOT NULL,
            ultimo_acceso TIMESTAMPTZ
          )
        `)
        // Como todas las demás: activada y sin políticas, que es el default seguro.
        await db.exec('ALTER TABLE usuarios ENABLE ROW LEVEL SECURITY')
      } else {
        await db.exec(`
          CREATE TABLE usuarios (
            id            INTEGER PRIMARY KEY,
            usuario       TEXT    NOT NULL UNIQUE,
            nombre        TEXT    NOT NULL,
            rol           TEXT    NOT NULL,
            hash          TEXT    NOT NULL,
            activo        INTEGER NOT NULL DEFAULT 1,
            debe_cambiar  INTEGER NOT NULL DEFAULT 0,
            creado_en     TEXT    NOT NULL,
            ultimo_acceso TEXT
          )
        `)
      }
      return 'usuario único, y nadie se borra: se da de baja con activo = 0'
    },
  },
  {
    titulo: 'Tabla sesiones',
    async hace_falta() {
      return !(await tieneTabla('sesiones'))
    },
    detalle() {
      return 'se llena sola al entrar y se vacía sola al vencer; no es un historial'
    },
    async aplica() {
      // ON DELETE CASCADE aunque los usuarios no se borren: si algún día un DELETE se
      // cuela —un script de limpieza, una mano en la consola—, lo que no puede quedar
      // es una sesión viva apuntando a un usuario que ya no está. Eso sería una sesión
      // sin dueño y sin rol, y el middleware tendría que adivinar qué hacer con ella.
      if (motor === 'postgres') {
        await db.exec(`
          CREATE TABLE sesiones (
            token      TEXT        PRIMARY KEY,
            usuario_id INTEGER     NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
            creada_en  TIMESTAMPTZ NOT NULL,
            vence_en   TIMESTAMPTZ NOT NULL,
            desde      TEXT
          )
        `)
        await db.exec('CREATE INDEX ON sesiones (usuario_id)')
        await db.exec('ALTER TABLE sesiones ENABLE ROW LEVEL SECURITY')
      } else {
        await db.exec(`
          CREATE TABLE sesiones (
            token      TEXT    PRIMARY KEY,
            usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
            creada_en  TEXT    NOT NULL,
            vence_en   TEXT    NOT NULL,
            desde      TEXT
          )
        `)
        await db.exec('CREATE INDEX IF NOT EXISTS idx_sesiones_usuario ON sesiones(usuario_id)')
      }
      return 'la clave es el hash del token, nunca el token'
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
No cambia ningún registro ya cargado y las dos tablas quedan vacías.

MIENTRAS NO HAYA USUARIOS NO CAMBIA NADA. El escritorio sigue entrando sin contraseña,
igual que hoy, y sólo avisa que no hay ninguno. Eso es a propósito: una instalación
nueva no puede dejar a la planta afuera de su propio sistema.

EL PRIMER USUARIO SE CREA A MANO, en el servidor de la planta:

  npm run usuarios -- crear alexis "Alexis" admin

Pide la contraseña por teclado (no se escribe en la línea de comandos, para que no quede
en el historial) y en cuanto ese usuario existe el escritorio EMPIEZA a pedir login.

LAS TABLETS NO SE TOCAN. Las pantallas de sector siguen entrando sin nada, que es lo que
tiene que pasar: el operario con guantes no tipea contraseñas. Los PIN por sector son la
etapa siguiente y no dependen de esta migración.

SI SE PIERDE LA CONTRASEÑA DE ALEXIS, desde el servidor:

  npm run usuarios -- clave alexis
`)

process.exit(0)
