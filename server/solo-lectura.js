// Convierte este mismo servidor en la ventana de sólo lectura del espejo.
//
//   SOLO_LECTURA=1 DATABASE_URL=<url del espejo> node server/index.js
//
// Se activa SOLO si existe la variable `SOLO_LECTURA`. Sin ella no cambia nada, que es
// lo que tiene que pasar en la fábrica.
//
// POR QUÉ ESTO EXISTE
//
// Afuera de la fábrica hace falta mirar informes, y la base que se puede mirar desde
// afuera es el espejo del hosting (docs/15-informes-en-la-web.md). El espejo se pisa
// entero cada hora: lo que alguien cargue ahí desaparece en la próxima corrida, sin
// aviso y sin dejar rastro. Trabajo perdido, y nadie entiende por qué.
//
// NO ES LA GARANTÍA, ES LA CORTESÍA
//
// La garantía es el rol de sólo lectura de PostgreSQL: el sitio web se conecta al espejo
// con `belgrano_lectura`, que tiene SELECT y nada más, así que un INSERT falla en la
// base aunque alguien llegue por un camino que nadie previó —una pantalla vieja en
// caché, un link guardado, un `curl`—.
//
// Esto de acá convierte ese error de permisos, que sale como un 500 que no dice nada, en
// una frase que explica qué pasó y dónde se carga de verdad. Las dos cosas van juntas:
// sin el rol esto es decorativo, y sin esto el rol es áspero.
//
// POR QUÉ ES UN SOLO MIDDLEWARE Y NO UNA MARCA EN CADA RUTA
//
// Porque son 51 endpoints y la regla es una sola: lo que no es GET, escribe. Marcarlos
// uno por uno es exactamente la clase de lista que queda incompleta el día que se agrega
// el endpoint 52, y el que falte sería el que deja cargar sobre una base que se borra.
//
// HEAD y OPTIONS pasan porque no escriben: los manda el navegador solo.

const PROHIBIDO =
  'Esta es la copia para mirar informes desde afuera de la fábrica, y se rehace ' +
  'entera cada hora: lo que se cargue acá se pierde en la próxima copia. ' +
  'Para registrar producción hay que entrar al sistema de la planta.'

export const soloLectura = process.env.SOLO_LECTURA ? aplicar : (_req, _res, next) => next()

function aplicar(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next()
  res.status(403).json({ error: PROHIBIDO })
}

export function avisarSoloLectura() {
  if (process.env.SOLO_LECTURA) {
    console.log('SOLO LECTURA: se rechaza todo lo que no sea GET (esto es un espejo)')
  }
}
