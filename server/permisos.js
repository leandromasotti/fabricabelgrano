// QUIÉN PUEDE TOCAR QUÉ.
//
// Dos cosas viven acá y nada más: los roles que existen, y qué permiso pide cada
// dirección del sistema. El cómo —sesiones, contraseñas, cookies— está en usuarios.js.
//
//
// 1. LA API CIERRA POR DEFECTO
//
// La regla es al revés de la de solo-lectura.js, y es deliberado. Allá la lista enumera
// lo que se PROHÍBE, así que un endpoint nuevo que nadie agregó a la lista queda
// permitido: el olvido deja pasar una escritura sobre una base que se borra sola, y no
// se nota nunca. Acá la lista enumera lo que se PERMITE, así que un endpoint nuevo que
// nadie agregó queda pidiendo rol de administrador. El olvido se ve en el acto —la
// pantalla da 403 la primera vez que alguien la abre— y se arregla agregando una línea.
//
// Entre una lista que al quedar incompleta abre de más y una que al quedar incompleta
// cierra de más, la segunda. Equivocarse tiene que doler rápido y barato.
//
//
// 2. LAS TABLETS SIGUEN SIN CONTRASEÑA, Y ESO TIENE UN COSTO HONESTO
//
// Las pantallas de sector entran sin nada: el operario con guantes a las seis de la
// mañana no tipea contraseñas, y una tablet que pide login es una tablet que no se usa.
// Los PIN por sector son la etapa siguiente.
//
// Mientras tanto hay que decirlo claro: los endpoints que las tablets necesitan quedan
// abiertos, y entre ellos están los GET que devuelven la producción del día. O sea que
// el dato de lechería o de yogures se puede leer sin sesión si alguien conoce la
// dirección exacta de la API. Lo que esta lista protege es el ESCRITORIO —los informes,
// los maestros, la configuración, los pedidos— que es lo que se pidió.
//
// El día de los PIN esta lista se achica y esa puerta se cierra sola.
//
//
// 3. LOS ROLES VIVEN EN CÓDIGO
//
// Porque sumar un rol no es sumar una fila: es decidir qué pantallas ve, y esas
// pantallas son código. Un editor de roles para dos roles sería una pantalla de
// configuración que no configura nada todavía. Cuando haya cinco o seis y se repitan
// entre sí, ahí se mueve a la base y esto queda como el juego inicial.

// Las secciones del escritorio. Una por grupo de pantallas que se otorga junto.
export const SECCIONES = [
  'pedidos',      // nuevo pedido, despacho, remitos
  'lecheria',     // consulta de lechería
  'yogures',      // consulta de yogures
  'leche-cruda',  // recepción de leche cruda, tanque, mediciones
  'queseria',     // reportes de producción: tinas, rendimiento, kilos
  'maestros',     // datos maestros, envases, días de maduración
  'pantallas',    // qué muestran el tablero y las tablets
  'usuarios',     // altas, bajas y contraseñas
]

// LOS ROLES.
//
// `escribe` es un eje aparte de los permisos a propósito. Las tres pantallas que el rol
// de reportes tiene que ver —consulta de lechería, consulta de yogures, leche cruda—
// son justamente las que tienen botón de ANULAR. Si el permiso fuera sólo "ve esta
// sección", el usuario de reportes aterrizaría en la pantalla que le corresponde y desde
// ahí podría anular producción. Esconder el botón no alcanza: el endpoint sigue ahí.
//
// Con `escribe: false` el servidor rechaza cualquier cosa que no sea GET, pase lo que
// pase en la pantalla. La pantalla esconde el botón además, pero por prolijidad, no
// porque sea la defensa.
export const ROLES = {
  admin: {
    nombre: 'Administrador',
    descripcion: 'Todo el sistema, incluidos los usuarios y las contraseñas.',
    permisos: SECCIONES,
    escribe: true,
  },
  reportes: {
    nombre: 'Reportes',
    descripcion: 'Mira los informes de producción. No puede cargar ni anular nada.',
    permisos: ['lecheria', 'yogures', 'leche-cruda', 'queseria'],
    escribe: false,
  },
}

// Cómo se llama cada sección en castellano, para mostrársela a quien administra.
//
// Las claves de arriba son nombres de programa —`leche-cruda`, `queseria`— y sirven para
// que las tres listas del sistema se puedan comparar de un vistazo. Pero a Alexis, que
// es quien reparte los permisos, decirle "queseria" no le dice qué va a ver esa persona.
export const NOMBRE_DE_SECCION = {
  pedidos: 'Pedidos y despacho',
  lecheria: 'Consulta de lechería',
  yogures: 'Consulta de yogures',
  'leche-cruda': 'Leche cruda y tanque',
  queseria: 'Reportes de producción',
  maestros: 'Datos maestros, envases y días de maduración',
  pantallas: 'Pantallas de planta',
  usuarios: 'Usuarios y contraseñas',
}

export const puede = (rol, seccion) => Boolean(ROLES[rol]?.permisos.includes(seccion))
export const escribe = (rol) => Boolean(ROLES[rol]?.escribe)

// ---------------------------------------------------------------- la lista

// ABIERTO: sin sesión, para cualquiera que llegue.
const ABIERTO = Symbol('abierto')
// SESION: hace falta estar adentro, pero sirve cualquier rol.
const SESION = Symbol('sesion')

// Las direcciones se escriben como las rutas de Express. `:algo` es un tramo cualquiera.
// Gana la PRIMERA regla que coincide, así que lo específico va antes que lo general.
const REGLAS = [
  // --- entrar y salir. Tienen que estar abiertas o no se puede ni llegar al login.
  ['POST', '/api/entrar', ABIERTO],
  ['POST', '/api/salir', ABIERTO],
  ['GET', '/api/yo', ABIERTO], // contesta quién sos, o que no sos nadie
  ['POST', '/api/yo/clave', SESION], // cambiarse la propia clave: lo puede todo el mundo

  // --- lo que usan TODAS las tablets
  ['GET', '/api/catalogo', ABIERTO],

  // --- el tablero de pared. Nadie lo opera: cuelga de una pared y se refresca solo.
  ['GET', '/api/tablero', ABIERTO],

  // --- tablet de recepción y planilla de recepción
  ['GET', '/api/tambos', ABIERTO],
  ['GET', '/api/tambos/otros', ABIERTO],
  ['GET', '/api/recepciones', ABIERTO],
  ['POST', '/api/recepciones', ABIERTO],
  ['PUT', '/api/recepciones/observacion', ABIERTO],
  ['POST', '/api/recepciones/:id/anular', ABIERTO],
  ['GET', '/api/recepciones/planilla', ABIERTO],

  // --- tablet de lechería
  ['GET', '/api/registros', ABIERTO],
  ['POST', '/api/registros', ABIERTO],
  ['PUT', '/api/registros/cantidades', ABIERTO],
  ['POST', '/api/registros/:id/anular', ABIERTO],

  // --- tablet de yogures
  ['GET', '/api/yogur', ABIERTO],
  ['POST', '/api/yogur', ABIERTO],
  ['PUT', '/api/yogur/llenado', ABIERTO],
  ['PUT', '/api/yogur/cantidades', ABIERTO],
  ['POST', '/api/yogur/:id/anular', ABIERTO],

  // --- tablet de quesería
  ['GET', '/api/tinas', ABIERTO],
  ['POST', '/api/tinas', ABIERTO],
  ['POST', '/api/tinas/:id/anular', ABIERTO],

  // --- tablet de saladero
  ['GET', '/api/saladero', ABIERTO],
  ['GET', '/api/saladero/pendientes', ABIERTO],
  ['GET', '/api/saladero/en-sal', ABIERTO],
  ['POST', '/api/saladero', ABIERTO],
  ['POST', '/api/saladero/:id/anular', ABIERTO],

  // --- tablet de maduración
  ['GET', '/api/maduracion', ABIERTO],
  ['GET', '/api/maduracion/pendientes', ABIERTO],
  ['GET', '/api/maduracion/camara', ABIERTO],
  ['POST', '/api/maduracion', ABIERTO],
  ['POST', '/api/maduracion/:id/anular', ABIERTO],

  // --- tablet de envasado
  ['GET', '/api/envasado', ABIERTO],
  ['GET', '/api/envasado/pendientes', ABIERTO],
  ['POST', '/api/envasado', ABIERTO],
  ['POST', '/api/envasado/:id/anular', ABIERTO],

  // --- tablet de pedidos (la de planta, no el escritorio).
  //
  // Esta tablet ARMA pedidos además de prepararlos: `postear('/api/pedidos', ...)` en
  // public/pedidos.js. Cerrar ese POST habría dejado a la planta sin poder cargar un
  // pedido, que es justo lo que no puede pasar.
  //
  // Lo que NO hace esta tablet y por eso queda del lado cerrado: anular un pedido,
  // facturarlo y bajar el remito. Esas tres son del escritorio.
  ['GET', '/api/clientes', ABIERTO],
  ['GET', '/api/pedidos', ABIERTO],
  ['POST', '/api/pedidos', ABIERTO],
  ['GET', '/api/pedidos/:id', ABIERTO],
  ['POST', '/api/pedidos/:id/tomar', ABIERTO],
  ['POST', '/api/pedidos/:id/cerrar', ABIERTO],
  ['POST', '/api/pedidos/:id/reabrir', ABIERTO],
  ['POST', '/api/pedidos/pesos', ABIERTO],
  ['POST', '/api/pedidos/pesos/:id/anular', ABIERTO],
  ['POST', '/api/pedidos/cantidades', ABIERTO],
  ['POST', '/api/pedidos/cantidades/:id/anular', ABIERTO],

  // ------------------------------------------------- de acá para abajo, escritorio

  // --- pedidos: lo que sólo se hace desde el escritorio
  ['POST', '/api/pedidos/:id/anular', 'pedidos'],
  ['POST', '/api/pedidos/:id/facturar', 'pedidos'],
  ['GET', '/api/pedidos/:id/remito.csv', 'pedidos'],

  // --- informes
  ['GET', '/api/reportes', 'queseria'],
  ['GET', '/api/reportes.csv', 'queseria'],
  ['GET', '/api/registros.csv', 'lecheria'],
  ['GET', '/api/recepciones/reporte', 'leche-cruda'],
  ['GET', '/api/recepciones.csv', 'leche-cruda'],

  // --- el tanque de leche cruda
  ['GET', '/api/leche/tanque', 'leche-cruda'],
  ['GET', '/api/leche/mediciones', 'leche-cruda'],
  ['POST', '/api/leche/mediciones', 'leche-cruda'],
  ['POST', '/api/leche/mediciones/:id/anular', 'leche-cruda'],

  // --- datos maestros
  ['GET', '/api/maestros', 'maestros'],
  ['POST', '/api/maestros/:tipo', 'maestros'],
  ['PUT', '/api/maestros/:tipo/:id', 'maestros'],
  ['PUT', '/api/maestros/:tipo/:id/visibilidad', 'maestros'],
  ['DELETE', '/api/maestros/:tipo/:id', 'maestros'],
  ['GET', '/api/envases', 'maestros'],
  ['POST', '/api/envases', 'maestros'],
  ['PUT', '/api/envases/:id', 'maestros'],
  ['PUT', '/api/envases/:id/visibilidad', 'maestros'],
  ['PUT', '/api/yogur/formato/:id', 'maestros'],
  ['GET', '/api/quesos/dias', 'maestros'],
  ['PUT', '/api/quesos/:id/dias', 'maestros'],

  // --- qué muestran el tablero y las tablets
  ['GET', '/api/tablets/opciones', 'pantallas'],
  ['PUT', '/api/tablets/opciones/:clave', 'pantallas'],
  ['GET', '/api/tablero/secciones', 'pantallas'],
  ['PUT', '/api/tablero/secciones/:clave', 'pantallas'],

  // --- la gente
  ['GET', '/api/usuarios', 'usuarios'],
  ['POST', '/api/usuarios', 'usuarios'],
  ['PUT', '/api/usuarios/:id', 'usuarios'],
  ['POST', '/api/usuarios/:id/clave', 'usuarios'],
  ['PUT', '/api/usuarios/:id/activo', 'usuarios'],

  // Los PIN de las tablets. Van con `usuarios` y no con `pantallas` porque son control
  // de acceso —quién puede cargar dónde— y no configuración de lo que la tablet muestra.
  // Las llaves de la casa, todas en el mismo cajón.
  ['GET', '/api/pines', 'usuarios'],
  ['PUT', '/api/pines/:sector', 'usuarios'],
  ['POST', '/api/pines/:sector/trabar', 'usuarios'],
  ['POST', '/api/pines/trabar', 'usuarios'],
]

// Se compila una sola vez al cargar el módulo, no por pedido.
const COMPILADAS = REGLAS.map(([metodo, patron, permiso]) => ({
  metodo,
  permiso,
  re: new RegExp(`^${patron.replace(/:[^/]+/g, '[^/]+')}$`),
}))

// Las páginas sueltas del escritorio VIEJO, el que había antes del /app de React.
//
// Siguen vivas y sirven los mismos datos. Poner la contraseña sólo en /app las dejaría
// como una puerta de atrás: quien conozca la dirección entra igual y ve todo. No se
// borran porque borrar es irreversible y alguien puede tener un favorito guardado;
// se les pide el mismo permiso que a la pantalla equivalente del escritorio nuevo.
export const PAGINAS = {
  '/reportes.html': 'queseria',
  '/despacho.html': 'pedidos',
  '/nuevo-pedido.html': 'pedidos',
  '/consulta.html': 'lecheria',
  '/leche-cruda.html': 'leche-cruda',
  '/envases.html': 'maestros',
  '/maduracion-dias.html': 'maestros',
}

/**
 * Qué hace falta para este pedido.
 *
 *   'abierto'      cualquiera
 *   'sesion'       estar adentro, con el rol que sea
 *   <una sección>  estar adentro y tener ese permiso
 *
 * Lo que no figura en la lista cae en 'usuarios', que es el permiso que sólo tiene el
 * administrador. Un endpoint nuevo nace cerrado y se abre a mano.
 */
export function exige(metodo, ruta) {
  const m = COMPILADAS.find((r) => r.metodo === metodo && r.re.test(ruta))
  if (!m) return 'usuarios'
  if (m.permiso === ABIERTO) return 'abierto'
  if (m.permiso === SESION) return 'sesion'
  return m.permiso
}
