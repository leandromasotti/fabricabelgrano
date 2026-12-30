// Entrar, salir, y quién es cada uno.
//
// Acá está el CÓMO: contraseñas, sesiones, cookies, y el portero que mira cada pedido.
// El QUIÉN PUEDE QUÉ está en permisos.js, que no sabe nada de todo esto.
//
//
// LAS CONTRASEÑAS SE GUARDAN CON scrypt, QUE YA VIENE EN NODE
//
// No se agrega bcrypt ni argon2, aunque sean lo primero que uno busca. Las dos son
// dependencias NATIVAS: se compilan para cada versión de Node, y en este proyecto eso ya
// tumbó un despliegue entero —better-sqlite3 contra Node 26, el 10/11, que murió en
// `npm ci` sin llegar al código—. Este sistema se instala con un .cmd en un servidor de
// fábrica al que nadie le va a instalar herramientas de compilación de C++.
//
// scrypt es de la biblioteca estándar, está diseñado exactamente para esto, y su
// parámetro de costo por defecto en Node (N=16384) tarda unos 100 ms. Para un login de
// escritorio que se hace una vez por mañana es gratis, y para quien quiera probar
// contraseñas de a millones es carísimo. Es la elección correcta, no el premio consuelo.
//
//
// POR QUÉ NO SE SIGUE CON HTTP BASIC
//
// acceso.js ya tenía una contraseña, y en la planta está apagada a propósito. Basic no
// sirve para esto por dos razones concretas: no se puede cerrar sesión —el navegador
// reenvía la contraseña para siempre, y "salir" no existe— y no distingue personas, así
// que no hay a quién darle un rol. Era lo correcto para un prototipo detrás de HTTPS y
// deja de serlo cuando el punto es saber quién hizo qué.
//
// acceso.js se queda como está y sigue apagado. Si algún día esto se expone a internet,
// las dos cosas conviven sin molestarse.
//
//
// ESTO VIAJA POR HTTP, Y HAY QUE DECIRLO
//
// La planta entra por http://192.168.100.254:3000. La contraseña viaja en claro por la
// red de la fábrica y la cookie no puede llevar `Secure` —si lo llevara, el navegador no
// la mandaría nunca y nadie podría entrar—.
//
// O sea: esto controla QUIÉN PUEDE TOCAR QUÉ entre la gente que ya está adentro de la
// red. No protege contra alguien que esté escuchando esa red. Es lo que se pidió y para
// eso alcanza, pero no hay que creerle más de lo que es. El día que haya certificado,
// COOKIE_SEGURA=1 agrega el `Secure` y esta nota queda vieja.

import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { db, ahora } from './db.js'
import { escribe, exige, NOMBRE_DE_SECCION, PAGINAS, puede, ROLES } from './permisos.js'

const scrypt = promisify(scryptCb)

// Doce horas: una jornada. Entra a la mañana y no se le cierra en el medio del día.
const HORAS = 12
const DURACION = HORAS * 60 * 60 * 1000

const COOKIE = 'sesion'
const COOKIE_SEGURA = Boolean(process.env.COOKIE_SEGURA)

// ---------------------------------------------------------------- contraseñas

/** Formato: scrypt:<sal en hex>:<derivada en hex>. Lleva el nombre adelante para que el
 *  día que cambie el algoritmo se pueda reconocer lo viejo y migrarlo al entrar. */
export async function hashear(clave) {
  const sal = randomBytes(16)
  const derivada = await scrypt(clave, sal, 64)
  return `scrypt:${sal.toString('hex')}:${derivada.toString('hex')}`
}

export async function verificar(clave, guardado) {
  const [algoritmo, salHex, esperadoHex] = String(guardado ?? '').split(':')
  if (algoritmo !== 'scrypt' || !salHex || !esperadoHex) return false
  const derivada = await scrypt(clave, Buffer.from(salHex, 'hex'), 64)
  const esperado = Buffer.from(esperadoHex, 'hex')
  // Longitudes distintas rompen timingSafeEqual con una excepción, no con `false`.
  if (derivada.length !== esperado.length) return false
  return timingSafeEqual(derivada, esperado)
}

// ---------------------------------------------------------------- consultas

// SE PREPARAN LA PRIMERA VEZ QUE SE USAN, NO AL CARGAR EL MÓDULO.
//
// better-sqlite3 compila la consulta en el acto, así que un `db.prepare` de arranque
// contra una tabla que todavía no existe tira "no such table: usuarios" y el servidor
// NO LEVANTA. Eso pasaría en la ventana entre copiar el código nuevo y correr la
// migración 017 — y el costo no sería "el login no anda": sería la planta entera sin
// poder registrar producción, porque las tablets viven en este mismo servidor.
//
// Preparadas al vuelo, si la migración falta el sistema arranca igual, las tablets
// siguen trabajando y lo único que no funciona es lo que todavía no existe.
const SQL = {
  porNombre: 'SELECT * FROM usuarios WHERE usuario = ?',
  porId: 'SELECT * FROM usuarios WHERE id = ?',
  todos: `SELECT id, usuario, nombre, rol, activo, debe_cambiar, creado_en, ultimo_acceso
            FROM usuarios ORDER BY activo DESC, usuario`,
  cuantos: 'SELECT COUNT(*) AS n FROM usuarios',
  cuantosAdmins: `SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1`,

  // Sin `activo` a propósito: la columna tiene DEFAULT, y un literal `1` acá anda en
  // SQLite y revienta en Postgres, donde la columna es BOOLEAN de verdad. La capa de
  // traducción convierte las COMPARACIONES (`activo = 1`), no los valores de un INSERT.
  crear: `INSERT INTO usuarios (usuario, nombre, rol, hash, debe_cambiar, creado_en)
          VALUES (@usuario, @nombre, @rol, @hash, @debe_cambiar, @creado_en)`,
  editar: 'UPDATE usuarios SET nombre = @nombre, rol = @rol WHERE id = @id',
  cambiarClave: 'UPDATE usuarios SET hash = @hash, debe_cambiar = @debe_cambiar WHERE id = @id',
  cambiarActivo: 'UPDATE usuarios SET activo = @activo WHERE id = @id',
  marcarAcceso: 'UPDATE usuarios SET ultimo_acceso = ? WHERE id = ?',

  abrirSesion: `INSERT INTO sesiones (token, usuario_id, creada_en, vence_en, desde)
                VALUES (@token, @usuario_id, @creada_en, @vence_en, @desde)`,
  leerSesion: `SELECT s.token, s.vence_en, u.id, u.usuario, u.nombre, u.rol, u.activo,
                      u.debe_cambiar
                 FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
                WHERE s.token = ?`,
  estirarSesion: 'UPDATE sesiones SET vence_en = @vence_en WHERE token = @token',
  cerrarSesion: 'DELETE FROM sesiones WHERE token = ?',
  cerrarLasDe: 'DELETE FROM sesiones WHERE usuario_id = ?',
  limpiarVencidas: 'DELETE FROM sesiones WHERE vence_en < ?',
}

const preparadas = new Map()
const q = new Proxy(
  {},
  {
    get(_, nombre) {
      if (!preparadas.has(nombre)) preparadas.set(nombre, preparar(nombre))
      return preparadas.get(nombre)
    },
  },
)

/**
 * `db.prepare` de SQLite tira EN EL ACTO si la tabla no existe, y lo tira de forma
 * SINCRÓNICA: un `.catch()` sobre el resultado no lo agarra nunca, porque el error sale
 * antes de que haya una promesa. Eso convierte "falta la migración 017" en "el servidor
 * no levanta", y con él se van las tablets.
 *
 * Acá el error se guarda y se devuelve como una promesa rechazada, igual que fallaría
 * cualquier consulta. Así quien llama decide: `hayUsuarios` lo trata como "todavía no
 * hay nadie" y sigue de largo; un intento de entrar sí tiene que fallar, porque no se
 * puede hacer.
 */
function preparar(nombre) {
  try {
    return db.prepare(SQL[nombre])
  } catch (e) {
    const romper = () => Promise.reject(e)
    return { get: romper, all: romper, run: romper }
  }
}

// ---------------------------------------------------------------- sesiones

// El token viaja en la cookie; en la base se guarda su hash. Quien lea la tabla —un
// backup, el espejo, una consulta de diagnóstico— no puede hacerse pasar por nadie.
const sellar = (token) => createHash('sha256').update(token).digest('hex')

function leerCookie(req, nombre) {
  const crudo = req.headers.cookie
  if (!crudo) return null
  for (const parte of crudo.split(';')) {
    const i = parte.indexOf('=')
    if (i < 0) continue
    if (parte.slice(0, i).trim() === nombre) return decodeURIComponent(parte.slice(i + 1).trim())
  }
  return null
}

function ponerCookie(res, token, segundos) {
  const trozos = [
    `${COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    // Lax y no Strict: con Strict, llegar desde un enlace externo o desde un favorito en
    // otra pestaña no manda la cookie y la primera pantalla aparece deslogueada.
    'SameSite=Lax',
    `Max-Age=${segundos}`,
  ]
  if (COOKIE_SEGURA) trozos.push('Secure')
  res.append('Set-Cookie', trozos.join('; '))
}

const borrarCookie = (res) => ponerCookie(res, '', 0)

/**
 * ¿Hay alguien cargado?
 *
 * SÓLO SE RECUERDA EL "SÍ", NUNCA EL "NO". Parece una optimización a medias y es lo que
 * hace que esto no se pueda romper solo:
 *
 * El primer usuario se crea con `npm run usuarios` en la consola del servidor, con el
 * servidor ANDANDO —es una tarea programada de Windows, nadie la para para esto—. Si el
 * "todavía no hay nadie" quedara guardado en memoria, el escritorio seguiría entrando
 * sin contraseña hasta el próximo reinicio: el administrador vería su usuario creado,
 * daría por hecho que el sistema quedó cerrado, y estaría abierto. Una falla silenciosa
 * justo en lo que se quería asegurar.
 *
 * Al revés funciona solo. Mientras no hay nadie es una cuenta de filas por pedido sobre
 * una tabla vacía, que no se nota; en cuanto aparece el primero se recuerda para
 * siempre, porque los usuarios no se borran nunca —se dan de baja—.
 */
let hayGente = false
let avisado = false
async function hayUsuarios() {
  if (hayGente) return true
  try {
    hayGente = (await q.cuantos.get()).n > 0
    return hayGente
  } catch (e) {
    // Falta la tabla: la migración 017 no se corrió todavía. Se avisa UNA vez y se
    // sigue como antes —todo abierto— en vez de voltear el sistema. No se cachea el
    // resultado, así que en cuanto la migración corra esto se endereza solo.
    if (!avisado) {
      avisado = true
      console.error(
        '\nFALTA LA MIGRACIÓN DE USUARIOS. El escritorio entra SIN contraseña.\n' +
          `  Corré:  node migraciones/017-usuarios-y-roles.js --confirmar\n` +
          `  (${e.message})\n`,
      )
    }
    return false
  }
}

/** Devuelve quién es, o null. Estira la sesión si ya pasó la mitad. */
async function quienEs(req, res) {
  const token = leerCookie(req, COOKIE)
  if (!token) return null

  // Si la consulta falla —falta la migración, la base no contesta— la respuesta correcta
  // es "no hay nadie adentro", no un 500. Esto corre en TODOS los pedidos, incluidos los
  // de las tablets: un error acá los tumbaría a todos.
  const s = await q.leerSesion.get(sellar(token)).catch(() => null)
  if (!s) return null

  // LAS TRES ESCRITURAS DE ACÁ ABAJO SE TRAGAN SU ERROR, a propósito.
  //
  // Son tareas de mantenimiento —borrar lo vencido, echar al que dieron de baja, correr
  // el vencimiento— y ninguna cambia la respuesta: la sesión ya está vencida, o la
  // persona ya está afuera, o la sesión sigue valiendo un rato más igual. Si fallaran y
  // el error subiera, esto —que corre en TODOS los pedidos, tablets incluidas—
  // convertiría un problema de escritura en un 500 en cada pantalla de la fábrica.

  const vence = new Date(s.vence_en).getTime()
  if (!(vence > Date.now())) {
    await q.cerrarSesion.run(sellar(token)).catch(() => {})
    return null
  }
  // Dado de baja mientras estaba adentro: se lo echa en el acto.
  if (!s.activo) {
    await q.cerrarLasDe.run(s.id).catch(() => {})
    return null
  }

  // Renovación deslizante. Sólo cuando ya pasó la mitad, para no escribir en la base en
  // cada pedido de una pantalla que se refresca cada cinco segundos.
  if (vence - Date.now() < DURACION / 2) {
    const nuevo = new Date(Date.now() + DURACION).toISOString()
    await q.estirarSesion.run({ token: sellar(token), vence_en: nuevo }).catch(() => {})
    ponerCookie(res, token, DURACION / 1000)
  }

  return {
    id: s.id,
    usuario: s.usuario,
    nombre: s.nombre,
    rol: s.rol,
    debe_cambiar: Boolean(s.debe_cambiar),
    permisos: ROLES[s.rol]?.permisos ?? [],
    escribe: escribe(s.rol),
  }
}

// ---------------------------------------------------------------- el portero

const MENSAJE_SIN_SESION = 'Hay que entrar con usuario y contraseña.'
const MENSAJE_SIN_PERMISO = 'Tu usuario no tiene acceso a esta parte del sistema.'
const MENSAJE_SOLO_MIRA = 'Tu usuario puede mirar los informes, pero no cargar ni anular nada.'

/** Página de "no te corresponde", para cuando el que pide es un navegador y no la API. */
const paginaCortada = (res, titulo, texto) =>
  res.status(403).type('html').send(`<!doctype html>
<meta charset="utf-8">
<title>${titulo}</title>
<body style="font:15px/1.6 system-ui;max-width:32rem;margin:15vh auto;padding:0 1.5rem">
<h1 style="font-size:19px">${titulo}</h1>
<p>${texto}</p>
<p><a href="/app/">Volver al escritorio</a> &nbsp;·&nbsp; <a href="/salir">Salir</a></p>
</body>`)

export function montarUsuarios(app) {
  // OJO CON EL `async` ACÁ.
  //
  // index.js envuelve app.get/post/put/delete para atrapar los rechazos de los handlers
  // asíncronos, porque en Express 4 una promesa rechazada que nadie agarra mata el
  // proceso en Node 20+. Ese envoltorio NO cubre `app.use`. Así que estos dos
  // middlewares, que sí son asíncronos, se encadenan a mano con .then/.catch: un error
  // de base acá tumbaría el servidor entero de la fábrica en vez de dar un 500.

  // 1. IDENTIFICAR. Corre siempre y no bloquea nada: deja `req.quien` puesto para que
  //    lo usen el portero, los endpoints y el registro de quién hizo qué.
  app.use((req, res, next) => {
    quienEs(req, res).then((quien) => {
      req.quien = quien
      next()
    }, next)
  })

  // Sin sesión y pidiendo una pantalla: al login, y que vuelva a donde quería ir.
  const aEntrar = (req, res) =>
    res.redirect(`/entrar.html?volver=${encodeURIComponent(req.originalUrl)}`)

  // 2. EL PORTERO.
  app.use((req, res, next) => portero(req, res, next).catch(next))

  async function portero(req, res, next) {
    // MIENTRAS NO HAYA NINGÚN USUARIO, TODO SIGUE COMO ANTES.
    //
    // Una instalación nueva no puede dejar a la planta afuera de su propio sistema. El
    // día que se instala esto, nadie creó todavía al administrador, y si el escritorio
    // arrancara pidiendo una contraseña que no existe no habría forma de entrar a
    // crearla. En cuanto existe el primer usuario, el portero empieza a trabajar.
    if (!(await hayUsuarios())) return next()

    const quien = req.quien

    // LA RUTA SE COMPARA EN MINUSCULAS, Y ESTO NO ES COSMETICA: ERA UNA PUERTA ABIERTA.
    //
    // Express 4 rutea SIN distinguir mayusculas salvo que se le pida lo contrario, y
    // nadie se lo pidio. Asi que `GET /API/usuarios` llega al mismo handler que
    // `/api/usuarios`. Pero las tres decisiones de aca abajo se tomaban contra `req.path`
    // tal cual venia, y las tres distinguen mayusculas: `startsWith('/api/')`, el
    // `startsWith('/app/')` y la busqueda en PAGINAS, que es una clave de objeto.
    //
    // Resultado: el pedido en mayusculas NO entraba por ninguna de las tres ramas, caia
    // en el `next()` del final -el que deja pasar las tablets y los iconos- y el handler
    // corria SIN PORTERO. Sin ninguna sesion y desde cualquier maquina de la red:
    //
    //   GET  /API/usuarios          la lista entera de quien entra al sistema
    //   PUT  /API/usuarios/:id      cambiarle el rol a cualquiera, admin incluido
    //   POST /API/usuarios/:id/clave ponerle la contrasena que uno quiera a cualquiera
    //   GET  /API/pines             los PIN de los ocho sectores
    //   GET  /API/reportes          la produccion, /API/leche/tanque, /API/maestros...
    //
    // Y con los archivos estaticos pasaba lo mismo por otro camino: el disco de Windows
    // tampoco distingue mayusculas, asi que /Reportes.html servia la pagina mientras
    // PAGINAS['/Reportes.html'] daba undefined y el portero la dejaba pasar.
    //
    // Minusculas para DECIDIR, nada mas. Al handler le sigue llegando `req.path` intacto.
    //
    // Se arregla aca y no con `app.set('case sensitive routing', true)` porque eso
    // tapa la mitad: los estaticos no pasan por el router, los resuelve el sistema de
    // archivos. El portero es el unico lugar por el que pasan las dos cosas.
    const ruta = req.path.toLowerCase()

    if (ruta.startsWith('/api/')) {
      // Lo que no es GET, escribe. HEAD y OPTIONS los manda el navegador solo.
      const mira = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS'
      const necesita = exige(req.method, ruta)

      if (necesita === 'abierto') {
        // ABIERTO QUIERE DECIR "SIN SESIÓN ALCANZA", NO "VALE TODO".
        //
        // Las direcciones de anular producción están abiertas porque las tablets las
        // necesitan y las tablets no tienen con qué identificarse. Pero si el pedido
        // VIENE con una sesión, el rol de esa sesión manda igual. Si no, un usuario de
        // sólo lectura tendría prohibido anular desde su pantalla y permitido hacerlo
        // escribiéndole a la misma dirección que usa la tablet de lechería: el permiso
        // se evitaría solo, sin hacer nada raro.
        //
        // Las tablets no se enteran de esto: no mandan cookie, así que `quien` es null
        // y pasan como siempre.
        if (quien && !mira && !escribe(quien.rol)) {
          return res.status(403).json({ error: MENSAJE_SOLO_MIRA })
        }
        return next()
      }

      if (!quien) return res.status(401).json({ error: MENSAJE_SIN_SESION })

      // 'sesion' QUIERE DECIR "ALCANZA CON SER VOS", Y EL ROL NO INTERVIENE NI PARA MIRAR
      // NI PARA ESCRIBIR.
      //
      // Hoy la única es cambiarse la propia contraseña. Pasarla por la regla de sólo
      // lectura la rompía: el usuario de reportes entraba, el sistema le exigía ponerse
      // una contraseña propia —porque la que tenía se la había puesto otro— y al
      // guardarla se la rechazaba por no tener permiso de escritura. Quedaba atrapado en
      // la pantalla de entrada sin poder hacer nada.
      //
      // Y está bien que el rol no intervenga: la contraseña de uno no es un dato del
      // sistema, es la llave. Negársela a alguien es dejarle una llave que no puede
      // cambiar y que además conoce otra persona.
      if (necesita === 'sesion') return next()

      if (!puede(quien.rol, necesita)) {
        return res.status(403).json({ error: MENSAJE_SIN_PERMISO })
      }
      // El rol de sólo lectura, misma forma que solo-lectura.js.
      if (!mira && !escribe(quien.rol)) {
        return res.status(403).json({ error: MENSAJE_SOLO_MIRA })
      }
      return next()
    }

    // El escritorio nuevo. Adentro, el menú filtra por rol; para entrar alcanza con
    // tener sesión.
    if (ruta === '/app' || ruta.startsWith('/app/')) {
      if (!quien) return aEntrar(req, res)
      return next()
    }

    // Las páginas sueltas del escritorio viejo.
    const necesita = PAGINAS[ruta]
    if (necesita) {
      if (!quien) return aEntrar(req, res)
      if (!puede(quien.rol, necesita)) {
        return paginaCortada(res, 'No te corresponde', MENSAJE_SIN_PERMISO)
      }
      return next()
    }

    // Todo lo demás —las tablets, el tablero, el lanzador, los iconos— sigue abierto.
    next()
  }

  // ---------------------------------------------------------------- entrar y salir

  // Freno a la prueba de contraseñas. En memoria y por usuario: no es un sistema
  // antifraude, es que probar diez mil claves contra el escritorio de la fábrica no sea
  // gratis. Se olvida al reiniciar, y está bien que se olvide.
  const fallos = new Map()
  const TOPE = 8
  const ESPERA = 60_000

  app.post('/api/entrar', async (req, res) => {
    const usuario = String(req.body?.usuario ?? '').trim().toLowerCase()
    const clave = String(req.body?.clave ?? '')
    if (!usuario || !clave) return res.status(400).json({ error: 'Faltan el usuario y la clave.' })

    const f = fallos.get(usuario)
    if (f && f.n >= TOPE && Date.now() - f.ultimo < ESPERA) {
      return res.status(429).json({
        error: 'Demasiados intentos. Esperá un minuto y volvé a probar.',
      })
    }

    const u = await q.porNombre.get(usuario)
    // Se verifica igual aunque el usuario no exista, contra un hash descartable: si
    // contestara al instante, probar nombres diría cuáles existen y cuáles no.
    const bien = await verificar(clave, u?.hash ?? 'scrypt:00:00')

    if (!u || !u.activo || !bien) {
      fallos.set(usuario, { n: (f?.n ?? 0) + 1, ultimo: Date.now() })
      // Un solo mensaje para los tres casos, a propósito: "ese usuario no existe"
      // le dice a cualquiera qué nombres probar.
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' })
    }

    fallos.delete(usuario)

    // Aprovecha el login para barrer lo vencido. No hace falta una tarea para esto: la
    // tabla crece de a una fila por persona por día.
    await q.limpiarVencidas.run(ahora())

    const token = randomBytes(32).toString('base64url')
    await q.abrirSesion.run({
      token: sellar(token),
      usuario_id: u.id,
      creada_en: ahora(),
      vence_en: new Date(Date.now() + DURACION).toISOString(),
      desde: String(req.headers['user-agent'] ?? '').slice(0, 120) || null,
    })
    await q.marcarAcceso.run(ahora(), u.id)
    ponerCookie(res, token, DURACION / 1000)

    res.json({
      usuario: u.usuario,
      nombre: u.nombre,
      rol: u.rol,
      debe_cambiar: Boolean(u.debe_cambiar),
      permisos: ROLES[u.rol]?.permisos ?? [],
      escribe: escribe(u.rol),
    })
  })

  app.post('/api/salir', async (req, res) => {
    const token = leerCookie(req, COOKIE)
    if (token) await q.cerrarSesion.run(sellar(token))
    borrarCookie(res)
    res.json({ ok: true })
  })

  // El enlace de salir de las páginas sueltas, que no pueden hacer un POST.
  app.get('/salir', async (req, res) => {
    const token = leerCookie(req, COOKIE)
    if (token) await q.cerrarSesion.run(sellar(token))
    borrarCookie(res)
    res.redirect('/entrar.html')
  })

  // Quién soy. Lo primero que pregunta el escritorio al abrirse.
  app.get('/api/yo', async (req, res) => {
    res.json({
      sesion: req.quien,
      // Con esto el escritorio sabe que todavía no hay nadie cargado y puede avisarlo
      // en vez de hacer de cuenta que el sistema está protegido.
      sin_usuarios: !(await hayUsuarios()),
      roles: Object.entries(ROLES).map(([clave, r]) => ({
        clave,
        nombre: r.nombre,
        descripcion: r.descripcion,
        permisos: r.permisos,
        // Los mismos permisos, escritos para que los lea una persona.
        pantallas: r.permisos.map((s) => NOMBRE_DE_SECCION[s] ?? s),
        escribe: r.escribe,
      })),
    })
  })

  // Cambiarse la propia clave. Lo puede hacer cualquiera, incluido el rol que no escribe:
  // su propia contraseña no es un dato del sistema.
  app.post('/api/yo/clave', async (req, res) => {
    const actual = String(req.body?.actual ?? '')
    const nueva = String(req.body?.nueva ?? '')
    const malo = revisarClave(nueva)
    if (malo) return res.status(400).json({ error: malo })

    const u = await q.porId.get(req.quien.id)
    if (!(await verificar(actual, u.hash))) {
      return res.status(401).json({ error: 'La contraseña actual no es la correcta.' })
    }
    await q.cambiarClave.run({ id: u.id, hash: await hashear(nueva), debe_cambiar: false })
    res.json({ ok: true })
  })

  // ---------------------------------------------------------------- la gente

  app.get('/api/usuarios', async (_req, res) => {
    res.json(
      (await q.todos.all()).map((u) => ({
        ...u,
        activo: Boolean(u.activo),
        debe_cambiar: Boolean(u.debe_cambiar),
        rol_nombre: ROLES[u.rol]?.nombre ?? u.rol,
      })),
    )
  })

  app.post('/api/usuarios', async (req, res) => {
    const usuario = String(req.body?.usuario ?? '').trim().toLowerCase()
    const nombre = String(req.body?.nombre ?? '').trim()
    const rol = String(req.body?.rol ?? '')
    const clave = String(req.body?.clave ?? '')

    if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) {
      return res.status(400).json({
        error: 'El usuario va en minúsculas, sin espacios ni acentos, de 3 a 30 caracteres.',
      })
    }
    if (!nombre) return res.status(400).json({ error: 'Falta el nombre y apellido.' })
    if (!ROLES[rol]) return res.status(400).json({ error: 'Ese rol no existe.' })
    const malo = revisarClave(clave)
    if (malo) return res.status(400).json({ error: malo })
    if (await q.porNombre.get(usuario)) {
      return res.status(409).json({ error: `Ya hay un usuario que se llama "${usuario}".` })
    }

    const info = await q.crear.run({
      usuario,
      nombre,
      rol,
      hash: await hashear(clave),
      // Alta hecha por otro: la primera vez que entre tiene que ponerse la suya. Quien
      // la creó la conoce, y una contraseña que dos personas conocen no identifica a nadie.
      debe_cambiar: true,
      creado_en: ahora(),
    })
    res.status(201).json(await q.porId.get(info.lastInsertRowid))
  })

  app.put('/api/usuarios/:id', async (req, res) => {
    const u = await q.porId.get(Number(req.params.id))
    if (!u) return res.status(404).json({ error: 'No existe ese usuario.' })
    const nombre = String(req.body?.nombre ?? '').trim()
    const rol = String(req.body?.rol ?? '')
    if (!nombre) return res.status(400).json({ error: 'Falta el nombre y apellido.' })
    if (!ROLES[rol]) return res.status(400).json({ error: 'Ese rol no existe.' })

    // No dejarse a uno mismo sin poder administrar, ni al sistema sin administradores.
    if (u.rol === 'admin' && rol !== 'admin' && (await ultimoAdmin(u))) {
      return res.status(409).json({ error: ERROR_ULTIMO_ADMIN })
    }
    await q.editar.run({ id: u.id, nombre, rol })
    // El rol cambió: las sesiones abiertas llevan el anterior. Se cierran y vuelve a entrar.
    if (u.rol !== rol) await q.cerrarLasDe.run(u.id)
    res.json(await q.porId.get(u.id))
  })

  app.post('/api/usuarios/:id/clave', async (req, res) => {
    const u = await q.porId.get(Number(req.params.id))
    if (!u) return res.status(404).json({ error: 'No existe ese usuario.' })
    const clave = String(req.body?.clave ?? '')
    const malo = revisarClave(clave)
    if (malo) return res.status(400).json({ error: malo })

    await q.cambiarClave.run({ id: u.id, hash: await hashear(clave), debe_cambiar: true })
    // Le cambiaron la clave: lo que estuviera abierto a su nombre deja de valer.
    await q.cerrarLasDe.run(u.id)
    res.json({ ok: true })
  })

  app.put('/api/usuarios/:id/activo', async (req, res) => {
    const u = await q.porId.get(Number(req.params.id))
    if (!u) return res.status(404).json({ error: 'No existe ese usuario.' })
    if (typeof req.body?.activo !== 'boolean') {
      return res.status(400).json({ error: 'activo debe ser true o false' })
    }
    if (!req.body.activo) {
      if (u.id === req.quien?.id) {
        return res.status(409).json({ error: 'No te podés dar de baja a vos mismo.' })
      }
      if (await ultimoAdmin(u)) return res.status(409).json({ error: ERROR_ULTIMO_ADMIN })
    }
    await q.cambiarActivo.run({ id: u.id, activo: req.body.activo })
    // Dado de baja: afuera ya, no cuando venza la sesión.
    if (!req.body.activo) await q.cerrarLasDe.run(u.id)
    res.json(await q.porId.get(u.id))
  })
}

// ---------------------------------------------------------------- reglas sueltas

const ERROR_ULTIMO_ADMIN =
  'Es el único administrador activo. Si se va, no queda nadie que pueda crear usuarios ' +
  'ni cambiar contraseñas, y habría que arreglarlo desde la consola del servidor. ' +
  'Nombrá otro administrador primero.'

const ultimoAdmin = async (u) =>
  u.rol === 'admin' && u.activo && (await q.cuantosAdmins.get()).n <= 1

/**
 * Qué le pedimos a una contraseña.
 *
 * Ocho caracteres y nada más. Nada de "una mayúscula, un número y un símbolo": eso en
 * una fábrica produce `Belgrano1!` pegado en un papel abajo del teclado, que es peor que
 * una frase larga que la persona se acuerda. El largo es lo único que sirve de verdad y
 * es lo único que se exige.
 */
function revisarClave(clave) {
  if (clave.length < 8) return 'La contraseña tiene que tener al menos 8 caracteres.'
  if (clave.length > 200) return 'La contraseña es demasiado larga.'
  return null
}

/**
 * La línea de arranque que dice si el sistema está cerrado o abierto.
 *
 * EL .catch NO ES DECORATIVO. Esto corre adentro del callback de app.listen, donde una
 * promesa rechazada que nadie agarra mata el proceso en Node 20. Si falta la migración
 * 017 la consulta falla, y sin este catch el servidor se caería al arrancar por no poder
 * imprimir un cartel: la planta entera sin registrar producción porque falta una tabla
 * que todavía no usa nadie.
 */
export function avisarUsuarios() {
  // try Y catch: el try para el throw sincrónico que puede salir al pedir la consulta,
  // el catch de la promesa para el fallo de la consulta en sí.
  try {
    q.cuantos
      .get()
      .then(({ n }) => {
        if (!n) {
          console.log('Usuarios: NINGUNO. El escritorio entra sin contraseña.')
          console.log(
            '          Creá el administrador:  npm run usuarios -- crear alexis "Alexis" admin',
          )
        } else {
          console.log(`Usuarios: ${n} cargado(s). El escritorio pide usuario y contraseña.`)
        }
      })
      .catch(avisarQueFalta)
  } catch {
    avisarQueFalta()
  }
}

const avisarQueFalta = () => {
  console.log('Usuarios: falta la migración 017. El escritorio entra sin contraseña.')
  console.log('          Corré:  node migraciones/017-usuarios-y-roles.js --confirmar')
}
