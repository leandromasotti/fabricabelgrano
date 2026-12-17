// Lo que comparten las dos herramientas que hablan de PostgreSQL a PostgreSQL:
// `mudar-base.mjs` (una mudanza, una sola vez) y `espejo.mjs` (una copia, cada hora).
//
// Nada de esto sabe de la fábrica. Son cinco preguntas que uno le hace a cualquier base:
// quién sos, qué tablas tenés, qué columnas, cuántas filas, y en qué orden se pueden
// cargar sin romper una clave foránea.
//
// POR QUÉ UN MÓDULO Y NO COPIAR Y PEGAR
//
// Por `enOrden`. El orden topológico sobre las FK reales es la única parte de esto que
// tiene una idea adentro, y es exactamente la parte que no se puede tener duplicada: el
// día que alguien agregue una tabla, una de las dos copias se entera y la otra no, y la
// que no se entera falla a mitad de una carga con un error de FK que no explica nada.

import pg from 'pg'

/** Host y base de una URL de conexión, SIN la contraseña: esto se imprime en pantalla. */
export const donde = (url) => {
  const u = new URL(url)
  return `${u.hostname}${u.port ? ':' + u.port : ''}${u.pathname}`
}

/**
 * Conecta y cuenta a quién. Si no puede, explica por qué en castellano y corta el
 * proceso: los dos errores que de verdad pasan —el certificado autofirmado de un hosting
 * compartido y el puerto que no llega— se leen igual de crípticos y se arreglan distinto.
 */
export async function abrir(url, rol) {
  const c = new pg.Client({ connectionString: url, connectionTimeoutMillis: 15_000 })
  try {
    await c.connect()
  } catch (e) {
    console.error(`\nNo pude conectar al ${rol} (${donde(url)}):\n  ${e.message}\n`)
    if (/self.signed|certificate/i.test(e.message)) {
      console.error(
        'Eso es el certificado. Un hosting compartido suele traer uno autofirmado:\n' +
          '  probá terminando la URL en ?sslmode=no-verify  (cifra, no valida el certificado)\n' +
          '  o en ?sslmode=disable si el servidor no habla TLS.\n',
      )
    }
    if (/ETIMEDOUT|ECONNREFUSED|ENOTFOUND/i.test(e.message)) {
      console.error(
        'Eso no es la contraseña: es que no llegás al servidor. En un hosting compartido\n' +
          'casi siempre hay que habilitar el acceso remoto y declarar tu IP.\n',
      )
    }
    process.exit(1)
  }
  const i = (
    await c.query(
      `SELECT current_database() AS base, current_user AS usuario,
              current_setting('server_version') AS version`,
    )
  ).rows[0]
  console.log(`${rol.padEnd(7)} ${donde(url)}  ·  PostgreSQL ${i.version}  ·  usuario ${i.usuario}`)
  return c
}

export const tablasDe = async (c) =>
  (
    await c.query(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        ORDER BY table_name`,
    )
  ).rows.map((r) => r.table_name)

export const columnasDe = async (c, tabla) =>
  (
    await c.query(
      `SELECT column_name, is_generated, is_identity FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1
        ORDER BY ordinal_position`,
      [tabla],
    )
  ).rows

export const contar = async (c, tabla, donde = '', valores = []) =>
  Number(
    (await c.query(`SELECT count(*) AS n FROM "${tabla}"${donde ? ` WHERE ${donde}` : ''}`, valores))
      .rows[0].n,
  )

/**
 * Las columnas de la clave primaria, en orden. Es la clave del `ON CONFLICT` del espejo.
 * Sale del catálogo y no de una lista escrita a mano porque hay una compuesta
 * (`marcas_familias`) y dos tablas sin `client_id` (`pedido_lineas`, `mediciones_tanque`):
 * cualquier lista a mano se equivoca justo en esas tres.
 */
export const pkDe = async (c, tabla) =>
  (
    await c.query(
      `SELECT k.column_name
         FROM information_schema.table_constraints t
         JOIN information_schema.key_column_usage k
           ON k.constraint_name = t.constraint_name AND k.table_schema = t.table_schema
        WHERE t.table_schema = 'public' AND t.table_name = $1
          AND t.constraint_type = 'PRIMARY KEY'
        ORDER BY k.ordinal_position`,
      [tabla],
    )
  ).rows.map((r) => r.column_name)

/**
 * Orden topológico sobre las FK REALES de la base: los padres antes que los hijos.
 *
 * No sobre una lista escrita a mano, que se desactualiza con la próxima tabla y falla a
 * mitad de una carga. Un ciclo de FK no se puede ordenar: se avisa y se sigue, que es
 * mejor que entrar en un bucle infinito sin decir por qué.
 */
export async function enOrden(c, tablas) {
  const fks = (
    await c.query(
      `SELECT con.conrelid::regclass::text AS hijo, con.confrelid::regclass::text AS padre
         FROM pg_constraint con
         JOIN pg_class t ON t.oid = con.conrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE con.contype = 'f' AND n.nspname = 'public'`,
    )
  ).rows

  const limpio = (s) => s.replace(/^public\./, '').replace(/"/g, '')
  const padres = new Map(tablas.map((t) => [t, new Set()]))
  for (const { hijo, padre } of fks) {
    const h = limpio(hijo)
    const p = limpio(padre)
    if (h !== p && padres.has(h) && padres.has(p)) padres.get(h).add(p)
  }

  const orden = []
  const puestas = new Set()
  while (orden.length < tablas.length) {
    const listas = tablas.filter(
      (t) => !puestas.has(t) && [...padres.get(t)].every((p) => puestas.has(p)),
    )
    if (!listas.length) {
      const sueltas = tablas.filter((t) => !puestas.has(t))
      console.log(`Aviso: FK circulares entre ${sueltas.join(', ')}; van al final sin orden.`)
      orden.push(...sueltas)
      break
    }
    for (const t of listas) {
      orden.push(t)
      puestas.add(t)
    }
  }
  return orden
}
