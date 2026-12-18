// ABM de los datos maestros: operarios, clientes, tambos, marcas, quesos y productos.
//
// Hasta ahora agregar un operario o un cliente necesitaba un desarrollador con una
// terminal abierta. Eso convierte en un pedido por chat lo que debería ser un minuto de
// la persona que sabe cómo se llama su gente, y garantiza que el sistema arranque con
// "Operario 1" y "Cliente 3" en la pantalla.
//
// NADA QUE SE HAYA USADO SE BORRA. Se da de baja con `activo`, exactamente por la misma
// razón por la que no se borra un pallet: un operario que ya registró producción tiene
// que seguir existiendo para que su nombre aparezca en el historial. La baja lo saca de
// las pantallas, no de la historia.
//
// LO QUE NUNCA SE USÓ SÍ SE BORRA, y es la otra mitad de la misma idea, no una excepción
// a ella. Un sabor de yogur que alguien cargó mal y que todavía no registró nadie no es
// historia de nada: es un error de tipeo. Darlo de baja lo deja para siempre en la
// lista, gris, al lado de los buenos, y el que lo mire el año que viene no va a poder
// distinguir "esto se dejó de hacer" de "esto nunca existió". Lo primero hay que
// conservarlo; lo segundo es basura que ensucia la pantalla donde se cargan las recetas.
//
// `usadoEn` es lo que separa un caso del otro: dice, maestro por maestro, TODAS las
// tablas que lo nombran. Está escrito a mano y tiene que coincidir con las claves
// foráneas del esquema —se verificó una por una contra `PRAGMA foreign_key_list`—,
// porque es lo que decide si el borrado se ofrece. Si alguna vez se agrega una tabla que
// apunte a un maestro, va acá: olvidarla no rompe nada (la clave foránea rechaza el
// DELETE igual), pero convierte un "no se puede, ya está en uso" en un error de base.
//
// Las definiciones son declarativas y la tabla NUNCA sale del request: sólo de este
// mapa. Es lo que hace que un handler genérico no sea una puerta de entrada.

const FAMILIAS = ['leche', 'yogur']

// La pasta del queso. Es una etiqueta para agrupar y ordenar, no un circuito: por dónde
// pasa cada queso lo deciden `pasa_por_sal` y `madura_antes_de_envasar`, que son otra
// cosa. Un blando puede pasar por sal y otro no.
const PASTAS = ['blando', 'semiduro', 'duro']

// Cómo se cuenta el yogur: de a bin, o por cajas de potes.
const PRESENTACIONES = ['bin', 'caja']

export const SECTORES = [
  { clave: 'lecheria', nombre: 'Lechería' },
  { clave: 'yogures', nombre: 'Yogures' },
  { clave: 'recepcion', nombre: 'Recepción de leche' },
  { clave: 'queseria', nombre: 'Quesería' },
  { clave: 'saladero', nombre: 'Saladero' },
  { clave: 'maduracion', nombre: 'Maduración' },
  { clave: 'envasado', nombre: 'Envasado' },
  { clave: 'pedidos', nombre: 'Armado de pedidos' },
]

const texto = (v) => (typeof v === 'string' ? v.trim() : '')

/**
 * La receta: cuánta leche cruda consume una tina de queso o una unidad de yogur.
 *
 * NULL es un valor legítimo y distinto de cero: significa "todavía no se sabe". Un
 * queso sin receta no descuenta nada del tanque, y el tablero lo dice en vez de
 * mostrar un remanente que parece bueno. Por eso se acepta el vacío y se rechaza el
 * cero: un cero sería afirmar que ese queso no lleva leche.
 *
 * `decimales` son los que la COLUMNA tiene de verdad —2 para la tina, 3 para la unidad
 * de yogur— y el redondeo pasa ANTES de aprobar el valor, no después. Las dos cosas
 * importan, y las dos salieron de probar valores raros a propósito:
 *
 *   - Redondear a 3 decimales algo que la columna guarda con 2 hace que el mismo ABM
 *     deje un número en SQLite y otro en PostgreSQL.
 *   - Aprobar antes de redondear deja pasar 0,0001: es mayor que cero, así que la
 *     validación lo acepta, y recién después se convierte en 0. Queda una RECETA
 *     FANTASMA: la columna no es NULL, así que el queso no figura entre los que
 *     faltan, pero cada tina descuenta cero. El remanente queda alto y nadie avisa,
 *     que es exactamente lo que todo este módulo trata de evitar.
 */
function receta(valor, actual, { tope, decimales, piso = 0, que = 'los litros de leche', siEsMenor }) {
  if (valor === undefined) return { valor: actual ?? null }
  if (valor === null || valor === '') return { valor: null }
  const n = Number(valor)
  if (!Number.isFinite(n) || n <= 0) return { error: `${que} tienen que ser un número mayor que cero, o vacío si todavía no se sabe` }
  if (n > tope) return { error: `${que} no pueden pasar de ${tope}` }

  const paso = 10 ** decimales
  const redondeado = Math.round(n * paso) / paso

  // Sin `piso` el mínimo es lo más chico que la columna puede guardar sin volverse cero,
  // que es la regla de las dos recetas de consumo. El factor de la leche pide uno más
  // alto y por un motivo físico, explicado donde se usa.
  const minimo = piso || 1 / paso
  if (redondeado < minimo) {
    return { error: siEsMenor ?? `${que} no pueden ser menos de ${minimo}, o vacío si todavía no se sabe` }
  }
  return { valor: redondeado }
}

/**
 * Cada maestro declara: cómo se lista (con su cuenta de uso), qué campos acepta, cómo
 * se validan y cómo se cuenta un duplicado. El resto —alta, edición, baja, orden— es
 * igual para los cuatro y vive una sola vez, más abajo.
 */
export const MAESTROS = {
  operarios: {
    etiqueta: 'operario',
    // El uso suma los siete lugares donde un operario deja rastro. Sirve para una sola
    // cosa, pero importante: ver si alguien ya registró producción antes de tocarlo.
    listar: `
      SELECT o.id, o.nombre, o.sector, o.activo, o.orden,
             (SELECT COUNT(*) FROM registros_pallet      x WHERE x.operario_id = o.id AND x.anulado = 0)
           + (SELECT COUNT(*) FROM registros_yogur       x WHERE x.operario_id = o.id AND x.anulado = 0)
           + (SELECT COUNT(*) FROM recepciones           x WHERE x.operario_id = o.id AND x.anulado = 0)
           + (SELECT COUNT(*) FROM tinas                 x WHERE x.operario_id = o.id AND x.anulado = 0)
           + (SELECT COUNT(*) FROM movimientos_saladero  x WHERE x.operario_id = o.id AND x.anulado = 0)
           + (SELECT COUNT(*) FROM movimientos_maduracion x WHERE x.operario_id = o.id AND x.anulado = 0)
           + (SELECT COUNT(*) FROM movimientos_envasado  x WHERE x.operario_id = o.id AND x.anulado = 0)
             AS usos
        FROM operarios o
       ORDER BY o.sector, o.orden, o.nombre
    `,
    // El orden y la unicidad son POR SECTOR: puede haber un "Juan" en lechería y otro
    // en quesería, y son dos personas distintas con el mismo nombre de pila.
    agrupaPor: 'sector',
    leer(cuerpo, actual) {
      const nombre = texto(cuerpo?.nombre) || actual?.nombre
      const sector = texto(cuerpo?.sector) || actual?.sector
      if (!nombre) return { error: 'falta el nombre' }
      if (nombre.length > 60) return { error: 'nombre demasiado largo' }
      if (!SECTORES.some((s) => s.clave === sector)) return { error: 'sector inválido' }
      return { valores: { nombre, sector } }
    },
    // Las ocho tablas que nombran a un operario. `pedidos.armado_por` NO está en la
    // cuenta de uso de arriba —armar un pedido no es registrar producción— pero sí acá:
    // para la clave foránea es una referencia como cualquier otra.
    usadoEn: [
      { tabla: 'registros_pallet', campo: 'operario_id' },
      { tabla: 'registros_yogur', campo: 'operario_id' },
      { tabla: 'recepciones', campo: 'operario_id' },
      { tabla: 'tinas', campo: 'operario_id' },
      { tabla: 'movimientos_saladero', campo: 'operario_id' },
      { tabla: 'movimientos_maduracion', campo: 'operario_id' },
      { tabla: 'movimientos_envasado', campo: 'operario_id' },
      { tabla: 'pedidos', campo: 'armado_por' },
    ],
    duplicado: 'SELECT id FROM operarios WHERE nombre = @nombre AND sector = @sector',
    insertar: 'INSERT INTO operarios (nombre, sector, activo, orden) VALUES (@nombre, @sector, true, @orden)',
    actualizar: 'UPDATE operarios SET nombre = @nombre, sector = @sector WHERE id = @id',
    maxOrden: 'SELECT COALESCE(MAX(orden), 0) AS n FROM operarios WHERE sector = @sector',
  },

  // Los motivos por los que una entrega de leche cruda queda observada. Van acá porque
  // la lista la conoce la fábrica, no el código: el sembrado ("cortada", "con olor"...)
  // es un punto de partida y el encargado lo ajusta a lo que realmente pasa.
  motivos_recepcion: {
    etiqueta: 'motivo',
    listar: `
      SELECT m.id, m.nombre, m.activo, m.orden,
             (SELECT COUNT(*) FROM recepciones r WHERE r.motivo_id = m.id AND r.anulado = 0) AS usos
        FROM motivos_recepcion m
       ORDER BY m.orden, m.nombre
    `,
    leer(cuerpo, actual) {
      const nombre = texto(cuerpo?.nombre) || actual?.nombre
      if (!nombre) return { error: 'falta el nombre' }
      // Corto a propósito: son botones en una tablet, y un motivo largo no entra.
      if (nombre.length > 40) return { error: 'nombre demasiado largo' }
      return { valores: { nombre } }
    },
    usadoEn: [{ tabla: 'recepciones', campo: 'motivo_id' }],
    duplicado: 'SELECT id FROM motivos_recepcion WHERE nombre = @nombre',
    insertar: 'INSERT INTO motivos_recepcion (nombre, activo, orden) VALUES (@nombre, true, @orden)',
    actualizar: 'UPDATE motivos_recepcion SET nombre = @nombre WHERE id = @id',
    maxOrden: 'SELECT COALESCE(MAX(orden), 0) AS n FROM motivos_recepcion',
  },

  clientes: {
    etiqueta: 'cliente',
    listar: `
      SELECT c.id, c.nombre, c.activo, c.orden,
             (SELECT COUNT(*) FROM pedidos p WHERE p.cliente_id = c.id AND p.anulado = 0) AS usos
        FROM clientes c
       ORDER BY c.orden, c.nombre
    `,
    leer(cuerpo, actual) {
      const nombre = texto(cuerpo?.nombre) || actual?.nombre
      if (!nombre) return { error: 'falta el nombre' }
      if (nombre.length > 80) return { error: 'nombre demasiado largo' }
      return { valores: { nombre } }
    },
    usadoEn: [{ tabla: 'pedidos', campo: 'cliente_id' }],
    duplicado: 'SELECT id FROM clientes WHERE nombre = @nombre',
    insertar: 'INSERT INTO clientes (nombre, activo, orden) VALUES (@nombre, true, @orden)',
    actualizar: 'UPDATE clientes SET nombre = @nombre WHERE id = @id',
    maxOrden: 'SELECT COALESCE(MAX(orden), 0) AS n FROM clientes',
  },

  tambos: {
    etiqueta: 'tambo',
    listar: `
      SELECT t.id, t.numero, t.nombre, t.activo, t.ocasional, t.orden,
             (SELECT COUNT(*) FROM recepciones r WHERE r.tambo_id = t.id AND r.anulado = 0) AS usos
        FROM tambos t
       ORDER BY t.ocasional, t.numero
    `,
    leer(cuerpo, actual) {
      // El número es la clave con la que la fábrica los conoce: en el remito del
      // caudalímetro figura "tambo 14", no un nombre. El nombre es opcional y se agrega
      // cuando alguien lo sabe.
      const crudo = cuerpo?.numero ?? actual?.numero
      const numero = Number(crudo)
      if (!Number.isInteger(numero) || numero < 1 || numero > 9999) {
        return { error: 'número de tambo inválido' }
      }
      const nombre = texto(cuerpo?.nombre) || (cuerpo?.nombre === '' ? null : actual?.nombre ?? null)
      if (nombre && nombre.length > 80) return { error: 'nombre demasiado largo' }
      // Habitual o excepcional. Un tambo NUEVO arranca excepcional: la lista de los que
      // entregan todos los días ya está cargada, así que el que se da de alta ahora es,
      // por definición, uno que apareció. Si entra a la rutina se lo cambia con un clic.
      const ocasional =
        cuerpo?.ocasional === undefined ? (actual ? actual.ocasional : true) : Boolean(cuerpo.ocasional)
      return { valores: { numero, nombre, ocasional } }
    },
    usadoEn: [{ tabla: 'recepciones', campo: 'tambo_id' }],
    duplicado: 'SELECT id FROM tambos WHERE numero = @numero',
    insertar:
      'INSERT INTO tambos (numero, nombre, activo, orden, ocasional) VALUES (@numero, @nombre, true, @orden, @ocasional)',
    actualizar: 'UPDATE tambos SET numero = @numero, nombre = @nombre, ocasional = @ocasional WHERE id = @id',
    maxOrden: 'SELECT COALESCE(MAX(orden), 0) AS n FROM tambos',
  },

  marcas: {
    etiqueta: 'marca',
    listar: `
      SELECT m.id, m.nombre, m.es_propia, m.activo, m.orden,
             (SELECT COUNT(*) FROM registros_pallet x WHERE x.marca_id = m.id AND x.anulado = 0)
           + (SELECT COUNT(*) FROM registros_yogur  x WHERE x.marca_id = m.id AND x.anulado = 0)
             AS usos
        FROM marcas m
       ORDER BY m.orden, m.nombre
    `,
    leer(cuerpo, actual) {
      const nombre = texto(cuerpo?.nombre) || actual?.nombre
      if (!nombre) return { error: 'falta el nombre' }
      if (nombre.length > 60) return { error: 'nombre demasiado largo' }
      const es_propia =
        cuerpo?.es_propia === undefined ? Boolean(actual?.es_propia) : Boolean(cuerpo.es_propia)
      // Qué familias produce esta marca. La lechería las usa para filtrar: el yogur va
      // en dos marcas y Obenac no lo hace, y sin esto la tablet ofrece marcas que no
      // corresponden.
      const familias = Array.isArray(cuerpo?.familias)
        ? cuerpo.familias.filter((f) => FAMILIAS.includes(f))
        : null
      if (familias && !familias.length) {
        return { error: 'la marca tiene que producir al menos una familia' }
      }
      return { valores: { nombre, es_propia }, familias }
    },
    // `marcas_familias` no está en la lista a propósito: es la tabla hija de la marca,
    // no alguien que la use. Se borra junto con ella, abajo.
    usadoEn: [
      { tabla: 'registros_pallet', campo: 'marca_id' },
      { tabla: 'registros_yogur', campo: 'marca_id' },
      { tabla: 'pedido_lineas', campo: 'marca_id' },
      { tabla: 'productos', campo: 'marca_id' },
      { tabla: 'envases', campo: 'marca_id' },
    ],
    duplicado: 'SELECT id FROM marcas WHERE nombre = @nombre',
    insertar: 'INSERT INTO marcas (nombre, es_propia, activo, orden) VALUES (@nombre, @es_propia, true, @orden)',
    actualizar: 'UPDATE marcas SET nombre = @nombre, es_propia = @es_propia WHERE id = @id',
    maxOrden: 'SELECT COALESCE(MAX(orden), 0) AS n FROM marcas',
    // Relación aparte, que se reemplaza entera al guardar.
    familiasDe: 'SELECT familia FROM marcas_familias WHERE marca_id = ?',
    borrarFamilias: 'DELETE FROM marcas_familias WHERE marca_id = ?',
    agregarFamilia: 'INSERT INTO marcas_familias (marca_id, familia) VALUES (?, ?)',
  },

  // Los quesos que la fábrica produce, con su circuito por la planta.
  //
  // Hasta ahora esta tabla sólo se tocaba por migración: dar de alta un queso nuevo —la
  // masa de la mozzarella, sin ir más lejos— era un pedido por chat y un desarrollador
  // con una terminal abierta. Peor todavía, los dos tildes del circuito no se podían
  // cambiar desde ningún lado, así que un queso que no pasa por sal necesitaba que
  // alguien editara la base a mano.
  //
  // LOS DÍAS DE CÁMARA NO SE EDITAN ACÁ. Tienen su propia pantalla, que muestra los tres
  // umbrales con cuántas tinas los están esperando. Acá va lo que define al queso y por
  // dónde pasa; allá, cuánto tarda.
  tipos_queso: {
    etiqueta: 'queso',
    listar: `
      SELECT q.id, q.nombre, q.familia, q.se_envasa, q.pasa_por_sal,
             q.madura_antes_de_envasar, q.madura, q.activo, q.orden,
             q.litros_leche_por_tina,
             (SELECT COUNT(*) FROM tinas t WHERE t.tipo_queso_id = q.id AND t.anulado = 0) AS usos
        FROM tipos_queso q
       ORDER BY q.orden, q.nombre
    `,
    leer(cuerpo, actual) {
      const nombre = texto(cuerpo?.nombre) || actual?.nombre
      if (!nombre) return { error: 'falta el nombre' }
      if (nombre.length > 60) return { error: 'nombre demasiado largo' }
      const familia = texto(cuerpo?.familia) || actual?.familia
      if (!PASTAS.includes(familia)) return { error: 'pasta inválida' }

      // Los tres tildes del circuito. Un alta sin decir nada queda como el queso más
      // común de la casa —se envasa y pasa por sal— porque es lo que menos sorprende:
      // el que no pasa por sal es la excepción y se destilda a propósito.
      const bandera = (clave, porDefecto) =>
        cuerpo?.[clave] === undefined
          ? actual
            ? Boolean(actual[clave])
            : porDefecto
          : Boolean(cuerpo[clave])

      // Cuánta leche se lleva una tina de este queso. Es lo que descuenta del tanque.
      // Una tina de cremoso son los mismos litros salgan 117 o 124 piezas.
      const litros = receta(cuerpo?.litros_leche_por_tina, actual?.litros_leche_por_tina, { tope: 100000, decimales: 2 })
      if (litros.error) return { error: litros.error }

      return {
        valores: {
          nombre,
          familia,
          litros_leche_por_tina: litros.valor,
          se_envasa: bandera('se_envasa', true),
          // Las dos preguntas del circuito son INDEPENDIENTES y pueden ser las dos que
          // sí: el pategrás sale de sal y recién después va a cámara. Por eso son dos
          // tildes y no una lista de tres opciones. Ver docs/12-circuitos-del-queso.md.
          pasa_por_sal: bandera('pasa_por_sal', true),
          madura_antes_de_envasar: bandera('madura_antes_de_envasar', false),
        },
      }
    },
    usadoEn: [
      { tabla: 'tinas', campo: 'tipo_queso_id' },
      { tabla: 'pedido_lineas', campo: 'tipo_queso_id' },
    ],
    duplicado: 'SELECT id FROM tipos_queso WHERE nombre = @nombre',
    insertar: `
      INSERT INTO tipos_queso
        (nombre, familia, litros_leche_por_tina, se_envasa, pasa_por_sal,
         madura_antes_de_envasar, activo, orden)
      VALUES
        (@nombre, @familia, @litros_leche_por_tina, @se_envasa, @pasa_por_sal,
         @madura_antes_de_envasar, true, @orden)
    `,
    // `madura` y los días quedan afuera a propósito: los maneja la otra pantalla y este
    // UPDATE no los puede pisar sin querer.
    actualizar: `
      UPDATE tipos_queso
         SET nombre = @nombre, familia = @familia, se_envasa = @se_envasa,
             litros_leche_por_tina = @litros_leche_por_tina,
             pasa_por_sal = @pasa_por_sal, madura_antes_de_envasar = @madura_antes_de_envasar
       WHERE id = @id
    `,
    maxOrden: 'SELECT COALESCE(MAX(orden), 0) AS n FROM tipos_queso',
  },

  // Lo que se produce en lechería y en la sala de yogur. La leche y el yogur comparten
  // tabla porque son la misma pregunta —qué se está haciendo— pero `familia` decide en
  // cuál de las dos tablas de registro termina lo que se carga.
  //
  // EL FORMATO NO SE EDITA ACÁ. Las unidades por bin y los kilos por unidad viven en la
  // pantalla de envases, junto a las equivalencias de los pallets, y ahí se ve cuántos
  // registros quedarían mal si se cambian. Un producto nuevo nace sin formato y aparece
  // allá para completar, que es exactamente lo que tiene que pasar.
  productos: {
    etiqueta: 'producto',
    listar: `
      SELECT p.id, p.nombre, p.familia, p.presentacion, p.marca_id, p.activo, p.orden,
             p.unidades_por_bin, p.kilos_por_unidad, p.datos_provisorios,
             p.litros_leche_por_unidad, p.litros_crudos_por_litro,
             (SELECT COUNT(*) FROM registros_pallet x WHERE x.producto_id = p.id AND x.anulado = 0)
           + (SELECT COUNT(*) FROM registros_yogur  x WHERE x.producto_id = p.id AND x.anulado = 0)
             AS usos
        FROM productos p
       ORDER BY p.familia, p.orden, p.nombre
    `,
    leer(cuerpo, actual) {
      const nombre = texto(cuerpo?.nombre) || actual?.nombre
      if (!nombre) return { error: 'falta el nombre' }
      if (nombre.length > 80) return { error: 'nombre demasiado largo' }

      // LA FAMILIA NO SE CAMBIA DESPUÉS DEL ALTA, y por eso se lee de lo guardado y no
      // del cuerpo. Un producto de leche con pallets encima que pasa a yogur deja ese
      // historial en `registros_pallet`, donde la pantalla de yogur no lo ve nunca más:
      // el producto cambia de lado y sus registros no. Si hace falta, se da de baja el
      // viejo y se crea el de la otra familia.
      const familia = actual ? actual.familia : texto(cuerpo?.familia)
      if (!FAMILIAS.includes(familia)) return { error: 'familia inválida' }

      // Bin o caja: cómo lo cuenta el operario. Un bebible sale de a bin; un pote se
      // cuenta por cajas. En leche no cambia nada —el pallet elige su envase— así que se
      // fuerza el valor por defecto en vez de guardar una elección que nadie va a mirar.
      const presentacion =
        familia === 'yogur'
          ? texto(cuerpo?.presentacion) || actual?.presentacion || 'bin'
          : 'bin'
      if (!PRESENTACIONES.includes(presentacion)) return { error: 'presentación inválida' }

      // Vacío = lo hacen todas las marcas de su familia, que es el caso de los bebibles.
      // Con marca, sólo esa: los potes son sólo de la marca propia.
      const crudo = cuerpo?.marca_id === undefined ? actual?.marca_id ?? null : cuerpo.marca_id
      const marca_id = crudo === null || crudo === '' ? null : Number(crudo)
      if (marca_id !== null && (!Number.isInteger(marca_id) || marca_id < 1)) {
        return { error: 'marca inválida' }
      }

      // La receta del yogur: leche cruda por unidad producida.
      const litros =
        familia === 'yogur'
          ? receta(cuerpo?.litros_leche_por_unidad, actual?.litros_leche_por_unidad, { tope: 1000, decimales: 3 })
          : { valor: null }
      if (litros.error) return { error: litros.error }

      /*
        La receta de la leche, que es la tercera y la que más cuesta explicar.

        UN LITRO DE LECHE CRUDA NO ES UN LITRO DE SACHET. Hasta acá el sistema daba por
        hecho que sí: descontaba del tanque los litros del pallet, que son litros de
        producto YA ENVASADO. Entre el tanque y el sachet se pierde en las cañerías, en
        el arranque y la parada, en el descarte de las primeras unidades. El error iba
        siempre para el mismo lado —el remanente quedaba ALTO— y como es un porcentaje
        no se nota en un día: se nota a fin de mes, cuando el tanque medido no coincide
        con el calculado y no hay forma de saber cuál de los dos está mal.

        VA POR LITRO ENVASADO Y NO POR UNIDAD, que es la decisión que importa. El sachet
        de un litro, el de medio y la botella son tres formatos del mismo producto y el
        operario los elige pallet por pallet. Un factor por litro vale para los tres; uno
        por unidad habría que cargarlo para cada combinación de producto y envase, y
        volver a cargarlo el día que aparezca un formato nuevo.

        VA POR PRODUCTO Y NO POR FAMILIA porque los procesos no se parecen. En la entera
        lo que falta se perdió. En la descremada NO se perdió: se fue como crema, y por
        eso su factor es bastante más alto sin que el proceso sea peor. (El día que la
        crema se registre como producto propio, ojo: esos litros de cruda ya se
        descontaron acá, y contarlos de nuevo descuenta la misma leche dos veces.)

        EL PISO ES 1 Y NO ES UN CAPRICHO. De un litro de leche cruda no puede salir más
        de un litro envasado. Ese piso existe para atrapar el error más probable de
        todos: cargar 0,95 pensando en "95% de rendimiento", que es como se habla en
        planta. El número que va acá es el recíproco, 1,05.
      */
      const crudos =
        familia === 'leche'
          ? receta(cuerpo?.litros_crudos_por_litro, actual?.litros_crudos_por_litro, {
              tope: 3,
              decimales: 3,
              piso: 1,
              que: 'el factor',
              siEsMenor:
                'el factor no puede ser menor que 1: de un litro de leche cruda no sale más de un litro envasado. ' +
                'Si estás pensando en el rendimiento (por ejemplo 95%), acá va el número al revés: 1,053',
            })
          : { valor: null }
      if (crudos.error) return { error: crudos.error }

      return {
        valores: {
          nombre, familia, presentacion, marca_id,
          litros_leche_por_unidad: litros.valor,
          litros_crudos_por_litro: crudos.valor,
        },
      }
    },
    // La marca tiene que existir, y eso no lo puede comprobar `leer`, que es sincrónico
    // y no toca la base. Sin esto una marca inventada sale por la clave foránea, que
    // termina en un 500 sin explicación en vez de un "marca inexistente".
    referencias: [{ campo: 'marca_id', tabla: 'marcas', etiqueta: 'marca' }],
    // `pedido_lineas` no está en la cuenta de uso de arriba, que sólo mira producción.
    // Un producto pedido y nunca producido igual no se puede borrar: la línea del pedido
    // lo nombra.
    usadoEn: [
      { tabla: 'registros_pallet', campo: 'producto_id' },
      { tabla: 'registros_yogur', campo: 'producto_id' },
      { tabla: 'pedido_lineas', campo: 'producto_id' },
    ],
    duplicado: 'SELECT id FROM productos WHERE nombre = @nombre AND familia = @familia',
    insertar: `
      INSERT INTO productos
        (nombre, familia, presentacion, marca_id, litros_leche_por_unidad,
         litros_crudos_por_litro, activo, orden)
      VALUES
        (@nombre, @familia, @presentacion, @marca_id, @litros_leche_por_unidad,
         @litros_crudos_por_litro, true, @orden)
    `,
    // Sin `familia`: que no esté en el UPDATE es lo que hace que la regla de arriba no
    // dependa de que nadie se olvide.
    actualizar: `
      UPDATE productos
         SET nombre = @nombre, presentacion = @presentacion, marca_id = @marca_id,
             litros_leche_por_unidad = @litros_leche_por_unidad,
             litros_crudos_por_litro = @litros_crudos_por_litro
       WHERE id = @id
    `,
    maxOrden: 'SELECT COALESCE(MAX(orden), 0) AS n FROM productos WHERE familia = @familia',
  },
}

/**
 * Los ids de un maestro que alguna fila nombra. Una sola consulta en vez de una por
 * tabla, y la MISMA para las dos preguntas que dependen de esto: si la pantalla ofrece
 * borrar, y si el borrado se acepta. Que sean la misma es el punto: con dos criterios
 * distintos, la pantalla ofrecería borrar cosas que el servidor después rechaza.
 *
 * NO filtra `anulado`, y ahí se separa de la cuenta de uso que ve el encargado. Esa
 * cuenta ignora lo anulado a propósito, porque lo anulado no es producción. Pero una
 * fila anulada sigue siendo una fila que apunta acá: para la clave foránea vale igual
 * que cualquier otra. Borrar contra la cuenta visible daría un error de base en vez de
 * un "no se puede", que es exactamente el tipo de cartel que nadie sabe qué hacer con.
 */
const sqlEnUso = (usadoEn) =>
  usadoEn
    .map((r) => `SELECT ${r.campo} AS id FROM ${r.tabla} WHERE ${r.campo} IS NOT NULL`)
    .join(' UNION ')

export function montarMaestros(app, db) {
  const q = {}
  for (const [tipo, def] of Object.entries(MAESTROS)) {
    q[tipo] = {
      listar: db.prepare(def.listar),
      duplicado: db.prepare(def.duplicado),
      insertar: db.prepare(def.insertar),
      actualizar: db.prepare(def.actualizar),
      maxOrden: db.prepare(def.maxOrden),
      uno: db.prepare(`SELECT * FROM ${tipo} WHERE id = ?`),
      enUso: db.prepare(sqlEnUso(def.usadoEn)),
      visibilidad: db.prepare(`UPDATE ${tipo} SET activo = @activo, orden = @orden WHERE id = @id`),
      referencias: Object.fromEntries(
        (def.referencias ?? []).map((r) => [
          r.campo,
          db.prepare(`SELECT id FROM ${r.tabla} WHERE id = ?`),
        ])
      ),
      ...(def.familiasDe
        ? {
            familiasDe: db.prepare(def.familiasDe),
            borrarFamilias: db.prepare(def.borrarFamilias),
            agregarFamilia: db.prepare(def.agregarFamilia),
          }
        : {}),
    }
  }

  const definicion = (req, res) => {
    const def = MAESTROS[req.params.tipo]
    if (!def) {
      res.status(404).json({ error: 'maestro inexistente' })
      return null
    }
    return def
  }

  async function listado(tipo) {
    const filas = await q[tipo].listar.all()
    // `borrable` viaja con cada fila porque la pantalla no puede deducirlo: la cuenta de
    // uso que muestra dice "sin uso" también cuando lo único que hubo fue un registro
    // anulado, y eso igual impide el borrado.
    const usados = new Set((await q[tipo].enUso.all()).map((r) => Number(r.id)))
    const filasConBorrable = filas.map((f) => ({ ...f, borrable: !usados.has(Number(f.id)) }))
    if (!MAESTROS[tipo].familiasDe) return filasConBorrable
    // Las familias van con cada marca: la pantalla las edita junto al nombre, no en
    // otro lado.
    return Promise.all(
      filasConBorrable.map(async (m) => ({
        ...m,
        familias: (await q[tipo].familiasDe.all(m.id)).map((f) => f.familia),
      }))
    )
  }

  /**
   * Las validaciones que necesitan la base. `leer` es sincrónico y no la toca a
   * propósito —es lo que lo mantiene declarativo y testeable—, así que lo que hay que
   * ir a buscar se comprueba acá. Devuelve el mensaje de error, o null si está todo.
   */
  async function referenciasRotas(tipo, valores) {
    for (const r of MAESTROS[tipo].referencias ?? []) {
      const id = valores[r.campo]
      if (id === null || id === undefined) continue
      if (!(await q[tipo].referencias[r.campo].get(id))) return `${r.etiqueta} inexistente`
    }
    return null
  }

  async function guardarFamilias(tipo, id, familias) {
    if (!familias || !MAESTROS[tipo].familiasDe) return
    await q[tipo].borrarFamilias.run(id)
    for (const f of familias) await q[tipo].agregarFamilia.run(id, f)
  }

  // Todo junto: la pantalla es una sola y pedir cuatro veces sería cuatro idas y
  // vueltas para pintar lo mismo.
  app.get('/api/maestros', async (_req, res) => {
    const salida = { sectores: SECTORES }
    for (const tipo of Object.keys(MAESTROS)) salida[tipo] = await listado(tipo)
    res.json(salida)
  })

  app.post('/api/maestros/:tipo', async (req, res) => {
    const def = definicion(req, res)
    if (!def) return
    const tipo = req.params.tipo

    const leido = def.leer(req.body, null)
    if (leido.error) return res.status(400).json({ error: leido.error })

    const roto = await referenciasRotas(tipo, leido.valores)
    if (roto) return res.status(400).json({ error: roto })

    if (await q[tipo].duplicado.get(leido.valores)) {
      return res.status(409).json({ error: `ya existe ese ${def.etiqueta}` })
    }

    // El orden arranca al final de su grupo: lo recién creado no se mete en el medio de
    // una lista que alguien ordenó a mano.
    const orden = ((await q[tipo].maxOrden.get(leido.valores)).n ?? 0) + 1
    const info = await q[tipo].insertar.run({ ...leido.valores, orden })
    await guardarFamilias(tipo, info.lastInsertRowid, leido.familias)
    res.status(201).json(await listado(tipo))
  })

  app.put('/api/maestros/:tipo/:id', async (req, res) => {
    const def = definicion(req, res)
    if (!def) return
    const tipo = req.params.tipo
    const id = Number(req.params.id)

    const actual = await q[tipo].uno.get(id)
    if (!actual) return res.status(404).json({ error: `${def.etiqueta} inexistente` })

    const leido = def.leer(req.body, actual)
    if (leido.error) return res.status(400).json({ error: leido.error })

    const roto = await referenciasRotas(tipo, leido.valores)
    if (roto) return res.status(400).json({ error: roto })

    const choque = await q[tipo].duplicado.get(leido.valores)
    if (choque && choque.id !== id) {
      return res.status(409).json({ error: `ya existe ese ${def.etiqueta}` })
    }

    await q[tipo].actualizar.run({ ...leido.valores, id })
    await guardarFamilias(tipo, id, leido.familias)
    res.json(await listado(tipo))
  })

  // Alta y baja, separada de los datos: mover algo de lugar o sacarlo de las pantallas
  // no debería obligar a reescribir su nombre.
  app.put('/api/maestros/:tipo/:id/visibilidad', async (req, res) => {
    const def = definicion(req, res)
    if (!def) return
    const tipo = req.params.tipo
    const id = Number(req.params.id)

    const actual = await q[tipo].uno.get(id)
    if (!actual) return res.status(404).json({ error: `${def.etiqueta} inexistente` })

    const activo = req.body?.activo === undefined ? Boolean(actual.activo) : Boolean(req.body.activo)
    const orden = Number(req.body?.orden)
    if (req.body?.orden !== undefined && (!Number.isInteger(orden) || orden < 0 || orden > 999)) {
      return res.status(400).json({ error: 'orden inválido' })
    }

    await q[tipo].visibilidad.run({
      id,
      activo,
      orden: req.body?.orden === undefined ? actual.orden : orden,
    })
    res.json(await listado(tipo))
  })

  // Lo único que se borra en todo el módulo: lo que nunca se usó.
  //
  // LA CONDICIÓN SE VUELVE A COMPROBAR ACÁ, no alcanza con que la pantalla haya ofrecido
  // el botón. Entre que se pintó la lista y alguien lo apretó puede haber entrado un
  // registro desde una tablet, y en esta fábrica eso no es una hipótesis: la pantalla de
  // maestros queda abierta en la oficina mientras los seis sectores cargan producción.
  // Por eso la comprobación y el DELETE van en la MISMA transacción: preguntar afuera y
  // borrar adentro deja justo la ventana que se trata de cerrar.
  app.delete('/api/maestros/:tipo/:id', async (req, res) => {
    const def = definicion(req, res)
    if (!def) return
    const tipo = req.params.tipo
    const id = Number(req.params.id)

    const actual = await q[tipo].uno.get(id)
    if (!actual) return res.status(404).json({ error: `${def.etiqueta} inexistente` })

    // Los statements preparados de `q` cuelgan del pool, no de la transacción: usarlos
    // acá dejaría la lectura afuera del BEGIN en PostgreSQL, que es el único motor donde
    // la diferencia se nota y el único donde importa.
    const resultado = await db.transaccion(async (tx) => {
      const usados = await tx.prepare(sqlEnUso(def.usadoEn)).all()
      if (usados.some((r) => Number(r.id) === id)) return 'en uso'
      // La marca se lleva sus familias: son suyas, no de otro.
      if (def.borrarFamilias) await tx.prepare(def.borrarFamilias).run(id)
      await tx.prepare(`DELETE FROM ${tipo} WHERE id = ?`).run(id)
      return 'borrado'
    })

    if (resultado === 'en uso') {
      return res.status(409).json({
        error:
          `no se puede borrar: ya hay registros cargados con este ${def.etiqueta}. ` +
          'Se puede dar de baja, que lo saca de las tablets sin tocar el historial.',
      })
    }
    res.json(await listado(tipo))
  })
}
