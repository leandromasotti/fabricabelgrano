// Altas, bajas y contraseñas desde la consola del servidor.
//
//   npm run usuarios                                  -> muestra los que hay
//   npm run usuarios -- crear alexis "Alexis" admin   -> alta (pide la clave por teclado)
//   npm run usuarios -- clave alexis                  -> le pone una clave nueva
//   npm run usuarios -- rol juana reportes            -> le cambia el rol
//   npm run usuarios -- baja juana                    -> la deja afuera
//   npm run usuarios -- alta juana                    -> la vuelve a dejar entrar
//
// POR QUÉ EXISTE ESTO SI HAY UNA PANTALLA
//
// Por dos momentos en los que la pantalla no sirve:
//
//   1. El primer usuario. Antes de que exista no hay con quién entrar a crearlo.
//   2. El día que Alexis se olvide la contraseña. Es el único administrador, así que
//      no hay nadie adentro que se la pueda cambiar. Sin esto, la única salida sería
//      editar la base a mano.
//
// El segundo no es hipotético: va a pasar. Esto corre en el servidor de la planta, al
// que hay que llegar físicamente o por escritorio remoto, y eso ya es la autorización.
//
// LA CONTRASEÑA NO SE PASA COMO ARGUMENTO, se pide por teclado y no se ve mientras se
// tipea. Un argumento queda en el historial de la consola, en el título de la ventana y
// en la lista de procesos de cualquiera que esté mirando la máquina.

import { createInterface } from 'node:readline'
import { db, ahora, avisarMotor } from './db.js'
import { hashear } from './usuarios.js'
import { ROLES } from './permisos.js'

const [, , comando = 'listar', ...resto] = process.argv

const salir = (mensaje, codigo = 1) => {
  console.error(`\n  ${mensaje}\n`)
  process.exit(codigo)
}

// ---------------------------------------------------------------- teclado

// LEER DEL TECLADO, SIN QUE LA CONTRASEÑA SE VEA.
//
// Dos cosas que parecen detalles y no lo son, porque esta es la herramienta con la que
// se recupera el acceso el día que nadie puede entrar:
//
//   1. UN SOLO LECTOR para toda la corrida. Abrir uno por pregunta cierra la entrada
//      estándar al cerrar el primero, y la segunda pregunta se queda esperando algo que
//      ya no va a llegar. El proceso termina solo, en silencio, con la contraseña a
//      medio cambiar: se ve como "no hizo nada".
//
//   2. SE TIRA DE LAS LÍNEAS, no se espera a que lleguen. Con `rl.question` encadenado,
//      si las dos líneas entran juntas —una tubería, un pegado desde el portapapeles—
//      readline anuncia las dos de una, la segunda cae cuando todavía no hay pregunta
//      esperándola, y se pierde. El iterador asíncrono pausa la entrada entre pregunta
//      y pregunta, así que no se pierde ninguna.
let lector = null
let ocultando = false

function teclado() {
  if (lector) return lector
  lector = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
  // readline no tiene modo "contraseña": se intercepta lo que escribiría en pantalla y
  // mientras se tipea una clave no se escribe nada.
  const normal = lector._writeToOutput.bind(lector)
  lector._writeToOutput = (s) => {
    if (!ocultando) normal(s)
  }
  return lector
}

let lineas = null

async function preguntar(texto, oculto = false) {
  lineas ??= teclado()[Symbol.asyncIterator]()
  process.stdout.write(texto)
  ocultando = oculto
  const { value, done } = await lineas.next()
  ocultando = false
  if (oculto) process.stdout.write('\n')
  // Ctrl+C, o una entrada que se terminó. Callado parecería que el comando anduvo.
  if (done) salir('Se cortó la entrada: no se cambió nada.')
  return String(value).trim()
}

async function pedirClaveNueva() {
  const a = await preguntar('  Contraseña (no se ve mientras la escribís): ', true)
  if (a.length < 8) salir('La contraseña tiene que tener al menos 8 caracteres.')
  const b = await preguntar('  Repetila: ', true)
  if (a !== b) salir('Las dos no coinciden. No se cambió nada.')
  return a
}

// ---------------------------------------------------------------- consultas

const buscar = (usuario) =>
  db.prepare('SELECT * FROM usuarios WHERE usuario = ?').get(String(usuario).toLowerCase())

const exigeUsuario = async (nombre) => {
  if (!nombre) salir('Falta el usuario. Ejemplo:  npm run usuarios -- clave alexis')
  const u = await buscar(nombre)
  if (!u) salir(`No hay ningún usuario que se llame "${nombre}".`)
  return u
}

const admins = async () =>
  (await db.prepare(`SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1`).get()).n

const listaDeRoles = () => Object.keys(ROLES).join(', ')

// ---------------------------------------------------------------- comandos

async function listar() {
  const filas = await db
    .prepare('SELECT * FROM usuarios ORDER BY activo DESC, usuario')
    .all()

  if (!filas.length) {
    console.log('\n  No hay ningún usuario cargado.')
    console.log('  Mientras no haya ninguno, el escritorio entra SIN contraseña.\n')
    console.log('  Creá el administrador:')
    console.log('    npm run usuarios -- crear alexis "Alexis" admin\n')
    return
  }

  console.log('')
  for (const u of filas) {
    const rol = ROLES[u.rol]?.nombre ?? `${u.rol} (rol desconocido)`
    const marcas = [
      u.activo ? null : 'DADO DE BAJA',
      u.debe_cambiar ? 'tiene que cambiar la clave' : null,
    ].filter(Boolean)
    console.log(`  ${u.usuario.padEnd(16)} ${u.nombre.padEnd(24)} ${rol}`)
    if (marcas.length) console.log(`  ${''.padEnd(16)} ${marcas.join(' · ')}`)
    console.log(
      `  ${''.padEnd(16)} ${u.ultimo_acceso ? `último acceso: ${u.ultimo_acceso}` : 'nunca entró'}`,
    )
  }
  console.log('')
}

async function crear([usuario, nombre, rol]) {
  if (!usuario || !nombre || !rol) {
    salir('Uso:  npm run usuarios -- crear <usuario> "<nombre y apellido>" <rol>\n' +
          `  Roles: ${listaDeRoles()}`)
  }
  const u = String(usuario).toLowerCase()
  if (!/^[a-z0-9._-]{3,30}$/.test(u)) {
    salir('El usuario va en minúsculas, sin espacios ni acentos, de 3 a 30 caracteres.')
  }
  if (!ROLES[rol]) salir(`El rol "${rol}" no existe. Hay: ${listaDeRoles()}`)
  if (await buscar(u)) salir(`Ya hay un usuario que se llama "${u}".`)

  const clave = await pedirClaveNueva()
  await db
    .prepare(
      `INSERT INTO usuarios (usuario, nombre, rol, hash, debe_cambiar, creado_en)
       VALUES (@usuario, @nombre, @rol, @hash, @debe_cambiar, @creado_en)`,
    )
    .run({
      usuario: u,
      nombre,
      rol,
      hash: await hashear(clave),
      // Se la pusiste vos, así que la saben dos. La primera vez que entre tiene que
      // poner la suya, o lo que quede registrado a su nombre no dice quién fue.
      debe_cambiar: true,
      creado_en: ahora(),
    })

  console.log(`\n  Listo: ${u} (${ROLES[rol].nombre}).`)
  console.log('  La primera vez que entre le va a pedir que ponga una contraseña propia.')
  console.log('\n  DESDE AHORA EL ESCRITORIO PIDE USUARIO Y CONTRASEÑA.')
  console.log('  Las tablets de planta NO piden contraseña: siguen entrando como siempre.')
  console.log('  (Si querés que pidan un PIN por sector, se carga desde la pantalla')
  console.log('   Usuarios del escritorio. Ver docs/22-pines-de-sector.md)\n')
}

async function clave([usuario]) {
  const u = await exigeUsuario(usuario)
  const nueva = await pedirClaveNueva()
  await db
    .prepare('UPDATE usuarios SET hash = @hash, debe_cambiar = @debe_cambiar WHERE id = @id')
    .run({ id: u.id, hash: await hashear(nueva), debe_cambiar: true })
  // Lo que estuviera abierto a su nombre con la clave vieja deja de valer.
  await db.prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(u.id)
  console.log(`\n  Listo. ${u.usuario} tiene que entrar con esta y ponerse una propia.\n`)
}

async function rol([usuario, nuevo]) {
  const u = await exigeUsuario(usuario)
  if (!ROLES[nuevo]) salir(`El rol "${nuevo}" no existe. Hay: ${listaDeRoles()}`)
  if (u.rol === 'admin' && nuevo !== 'admin' && u.activo && (await admins()) <= 1) {
    salir('Es el único administrador activo. Nombrá otro antes de sacarle el rol.')
  }
  await db.prepare('UPDATE usuarios SET rol = ? WHERE id = ?').run(nuevo, u.id)
  await db.prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(u.id)
  console.log(`\n  ${u.usuario} ahora es ${ROLES[nuevo].nombre}. Tiene que volver a entrar.\n`)
}

async function cambiarActivo([usuario], activo) {
  const u = await exigeUsuario(usuario)
  if (!activo && u.rol === 'admin' && u.activo && (await admins()) <= 1) {
    salir('Es el único administrador activo. Nombrá otro antes de darlo de baja.')
  }
  await db.prepare('UPDATE usuarios SET activo = ? WHERE id = ?').run(activo, u.id)
  if (!activo) await db.prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(u.id)
  console.log(`\n  ${u.usuario} ${activo ? 'puede volver a entrar' : 'quedó afuera, ya mismo'}.\n`)
}

// ---------------------------------------------------------------- despacho

const comandos = {
  listar,
  crear,
  clave,
  rol,
  baja: (args) => cambiarActivo(args, false),
  alta: (args) => cambiarActivo(args, true),
}

if (!comandos[comando]) {
  salir(
    `No conozco el comando "${comando}". Los que hay:\n` +
      '    npm run usuarios\n' +
      '    npm run usuarios -- crear <usuario> "<nombre>" <rol>\n' +
      '    npm run usuarios -- clave <usuario>\n' +
      '    npm run usuarios -- rol <usuario> <rol>\n' +
      '    npm run usuarios -- baja <usuario>\n' +
      '    npm run usuarios -- alta <usuario>',
  )
}

avisarMotor()
await comandos[comando](resto)
lector?.close()
process.exit(0)
