// Cuánta leche cruda queda en el tanque.
//
//   "En el tablero de control queremos ir teniendo el remanente de leche que hay en la
//    fábrica, y a medida que se van haciendo quesos se va descontando. El lunes cuando
//    arranca la semana quieren conocer el remanente que tienen para tomar medidas."
//   — Leandro, 14/12/2026, trayendo el pedido de Alexis
//
// POR QUÉ ES UN SALDO Y NO UN NÚMERO DEL DÍA
//
// "Entró hoy menos consumido hoy" el lunes a las siete de la mañana da cero, que es
// justo la hora a la que lo quieren mirar. La leche que llegó el sábado está en el
// tanque. El saldo tiene que arrastrar.
//
// POR QUÉ HACE FALTA MEDIR EL TANQUE
//
// La cuenta se despega de la realidad y no es culpa de nadie: la crema que se separa,
// las mermas, la leche que se vende cruda y lo que simplemente no se cargó no pasan por
// ninguna pantalla. Un saldo que arrastra desde el primer día acumula todo eso y en unas
// semanas nadie lo mira más. La medición es el punto de apoyo: alguien mira el tanque,
// carga el número, y la cuenta vuelve a arrancar de ahí.
//
// POR QUÉ LA RECETA ES POR TINA Y NO POR PIEZA
//
// La tina es un volumen fijo de leche; lo que varía es cuántas piezas salen (117 / 120 /
// 124 según la altura de la masa, dice el esquema). Si la receta fuera por pieza, la
// tina que rindió MEJOR descontaría más leche, que es al revés de lo que pasó.
//
// QUÉ DESCUENTA, Y POR QUÉ ESTOS TRES
//
//   - las tinas de quesería, por receta (`tipos_queso.litros_leche_por_tina`)
//   - los pallets de lechería, por receta (`productos.litros_crudos_por_litro`)
//   - el yogur, por receta (`productos.litros_leche_por_unidad`)
//
// Las tres son recetas y ninguna se deduce del registro. La de lechería es la que más
// cuesta ver: un pallet trae sus litros, pero son litros de producto YA ENVASADO, y un
// litro de leche cruda no da un litro de sachet. Se pierde en las cañerías, en el
// arranque y la parada, en el descarte de las primeras unidades; y en la descremada lo
// que falta ni se perdió, se fue como crema. Por eso el factor va por producto.
//
// Son los tres lugares donde la leche sale del tanque para convertirse en algo. Si
// faltara uno, el remanente quedaría ALTO —diría que hay leche que no hay— y sobre ese
// número se toman decisiones de compra.
//
// LO QUE FALTA SE DICE, NO SE ASUME CERO
//
// Un queso sin receta no descuenta nada. Eso no se puede distinguir de "este queso no
// lleva leche" mirando el total, así que el cálculo devuelve la lista de lo que no tiene
// receta y el tablero la muestra. Un remanente con recetas faltantes es un número que
// todavía no sirve, y tiene que verse que no sirve.

export function montarLeche(app, db, { ahora, hoyLocal }) {
  const q = {
    ultimaMedicion: db.prepare(`
      SELECT id, fecha_hora, litros, observacion
        FROM mediciones_tanque
       WHERE anulado = 0
       ORDER BY fecha_hora DESC, id DESC
       LIMIT 1
    `),
    historial: db.prepare(`
      SELECT id, fecha_hora, litros, observacion, anulado
        FROM mediciones_tanque
       ORDER BY fecha_hora DESC, id DESC
       LIMIT 50
    `),
    medir: db.prepare(
      'INSERT INTO mediciones_tanque (fecha_hora, litros, observacion) VALUES (@fecha_hora, @litros, @observacion)'
    ),
    anular: db.prepare(
      'UPDATE mediciones_tanque SET anulado = 1, anulado_en = ? WHERE id = ? AND anulado = 0'
    ),

    // Las cuatro cuentas van desde la última medición hacia adelante, y el corte es por
    // `fecha_hora` y no por cuándo se tecleó: si alguien mide el tanque a las 10 y a las
    // 11 carga una tina de AYER, esa leche ya estaba descontada en lo que se midió.
    entro: db.prepare(`
      SELECT COALESCE(SUM(litros), 0) AS litros, COUNT(*) AS n
        FROM recepciones
       WHERE anulado = 0 AND fecha_hora > ?
    `),
    // Un pallet necesita DOS números para descontar, y le puede faltar cualquiera de
    // los dos: sus litros envasados (que salen del formato del envase) y el factor de
    // su producto. Se cuentan por separado porque lo que hay que ir a hacer es
    // distinto: completar la equivalencia del envase, o cargar la receta de la leche.
    // El pallet al que le faltan los dos cae en `sin_litros`, que es el primero que
    // hay que resolver.
    envasado: db.prepare(`
      SELECT COALESCE(SUM(r.litros * p.litros_crudos_por_litro), 0) AS litros,
             COUNT(*) AS n,
             SUM(CASE WHEN r.litros IS NULL THEN 1 ELSE 0 END) AS sin_litros,
             SUM(CASE WHEN r.litros IS NOT NULL AND p.litros_crudos_por_litro IS NULL
                      THEN 1 ELSE 0 END) AS sin_receta
        FROM registros_pallet r
        JOIN productos p ON p.id = r.producto_id
       WHERE r.anulado = 0 AND r.fecha_hora > ?
    `),
    queseria: db.prepare(`
      SELECT COALESCE(SUM(q.litros_leche_por_tina), 0) AS litros,
             COUNT(*) AS n,
             SUM(CASE WHEN q.litros_leche_por_tina IS NULL THEN 1 ELSE 0 END) AS sin_receta
        FROM tinas t
        JOIN tipos_queso q ON q.id = t.tipo_queso_id
       WHERE t.anulado = 0 AND t.fecha_hora > ?
    `),
    yogur: db.prepare(`
      SELECT COALESCE(SUM(y.unidades * p.litros_leche_por_unidad), 0) AS litros,
             COUNT(*) AS n,
             SUM(CASE WHEN p.litros_leche_por_unidad IS NULL THEN 1 ELSE 0 END) AS sin_receta
        FROM registros_yogur y
        JOIN productos p ON p.id = y.producto_id
       WHERE y.anulado = 0 AND y.fecha_hora > ?
    `),

    // Qué recetas faltan. Sólo de lo que está ACTIVO: un queso dado de baja que nunca
    // tuvo receta no es un pendiente, es historia.
    quesosSinReceta: db.prepare(`
      SELECT nombre FROM tipos_queso
       WHERE activo = 1 AND litros_leche_por_tina IS NULL
       ORDER BY orden, nombre
    `),
    yogursSinReceta: db.prepare(`
      SELECT nombre FROM productos
       WHERE activo = 1 AND familia = 'yogur' AND litros_leche_por_unidad IS NULL
       ORDER BY orden, nombre
    `),
    lechesSinReceta: db.prepare(`
      SELECT nombre FROM productos
       WHERE activo = 1 AND familia = 'leche' AND litros_crudos_por_litro IS NULL
       ORDER BY orden, nombre
    `),

    // Lo del día, para el tablero: cuánto se consumió desde las 00:00 de hoy. Es otra
    // pregunta que el saldo y por eso es otra consulta —"cuánto queda" y "cuánto se usó
    // hoy" se leen juntas pero no son la misma cuenta.
    consumoDelDia: db.prepare(`
      SELECT
        (SELECT COALESCE(SUM(q.litros_leche_por_tina), 0)
           FROM tinas t JOIN tipos_queso q ON q.id = t.tipo_queso_id
          WHERE t.anulado = 0 AND date(t.fecha_hora, 'localtime') = ?) AS queseria,
        (SELECT COALESCE(SUM(r.litros * p.litros_crudos_por_litro), 0)
           FROM registros_pallet r JOIN productos p ON p.id = r.producto_id
          WHERE r.anulado = 0 AND date(r.fecha_hora, 'localtime') = ?) AS lecheria,
        (SELECT COALESCE(SUM(y.unidades * p.litros_leche_por_unidad), 0)
           FROM registros_yogur y JOIN productos p ON p.id = y.producto_id
          WHERE y.anulado = 0 AND date(y.fecha_hora, 'localtime') = ?) AS yogur
    `),
  }

  // Redondeo a litro entero. La leche se mide en litros, no en mililitros: un remanente
  // con tres decimales se lee como una precisión que la medición del tanque no tiene.
  const litros = (n) => Math.round(Number(n ?? 0))

  /** El saldo, con de dónde sale cada parte. Lo usan el endpoint y el tablero. */
  async function estadoDelTanque() {
    const medicion = await q.ultimaMedicion.get()

    // SIN UNA MEDICIoN NO HAY SALDO, y no es lo mismo que un saldo de cero.
    //
    // Arrancar del principio de los tiempos con el tanque vacío da un negativo
    // gigante: la base trae meses de pallets y de tinas que descuentan contra una
    // nada. La primera vez que esto se instala, la pared diría "QUEDA EN EL TANQUE
    // -196.038 litros", y un número así quema la confianza en el número antes de
    // que exista. Fingir un cero sería igual de malo: cero es un dato, y acá no lo
    // hay.
    //
    // Entonces no se contesta un número. Se contesta que falta medir, que es lo
    // único cierto, y las dos pantallas lo dicen con todas las letras. Lo de hoy
    // (`consumoDeHoy`) sí se sigue informando: ese no depende de la medición.
    if (!medicion) {
      return {
        litros: null,
        medicion: null,
        desde: null,
        entro: { litros: 0, entregas: 0 },
        consumio: {
          total: 0,
          queseria: { litros: 0, tinas: 0 },
          lecheria: { litros: 0, pallets: 0 },
          yogur: { litros: 0, registros: 0 },
        },
        faltan: await recetasQueFaltan(),
      }
    }

    const desde = medicion.fecha_hora

    const [entro, envasado, queseria, yogur] = await Promise.all([
      q.entro.get(desde),
      q.envasado.get(desde),
      q.queseria.get(desde),
      q.yogur.get(desde),
    ])

    const salida = litros(queseria.litros) + litros(envasado.litros) + litros(yogur.litros)

    return {
      // El número de la pared.
      litros: litros(medicion.litros) + litros(entro.litros) - salida,
      // Desde cuándo se está contando. Sin esto, el número no se puede auditar: "quedan
      // 12.000 L" no dice nada si no se sabe que arranca de la medición del lunes.
      medicion: {
        id: medicion.id,
        fecha_hora: medicion.fecha_hora,
        litros: litros(medicion.litros),
        observacion: medicion.observacion,
      },
      desde,
      entro: { litros: litros(entro.litros), entregas: entro.n },
      consumio: {
        total: salida,
        queseria: { litros: litros(queseria.litros), tinas: queseria.n },
        lecheria: { litros: litros(envasado.litros), pallets: envasado.n },
        yogur: { litros: litros(yogur.litros), registros: yogur.n },
      },
      // Todo lo que hace que el número de arriba sea menos confiable de lo que parece.
      // Va junto y explícito: si esto se mirara sólo en una pantalla de configuración,
      // el de la pared leería un número roto sin enterarse.
      faltan: await recetasQueFaltan({
        // Registros ya cargados que no pudieron descontar nada.
        tinas: queseria.sin_receta,
        yogur: yogur.sin_receta,
        pallets: envasado.sin_litros,
        pallets_receta: envasado.sin_receta,
      }),
    }
  }

  /**
   * Qué recetas faltan cargar. Se contesta siempre, haya medición o no: son ciertas
   * igual, y sin medición son justamente lo otro que hay que ir a hacer.
   */
  async function recetasQueFaltan(yaCargados = {}) {
    const [quesos, yogures, leches] = await Promise.all([
      q.quesosSinReceta.all(),
      q.yogursSinReceta.all(),
      q.lechesSinReceta.all(),
    ])
    return {
      quesos: quesos.map((r) => r.nombre),
      yogures: yogures.map((r) => r.nombre),
      leches: leches.map((r) => r.nombre),
      tinas_sin_receta: Number(yaCargados.tinas ?? 0),
      yogur_sin_receta: Number(yaCargados.yogur ?? 0),
      pallets_sin_litros: Number(yaCargados.pallets ?? 0),
      pallets_sin_receta: Number(yaCargados.pallets_receta ?? 0),
    }
  }

  /** Lo que consumió cada sector HOY. Para el tablero, al lado de lo que entró. */
  async function consumoDeHoy() {
    const hoy = hoyLocal()
    const c = await q.consumoDelDia.get(hoy, hoy, hoy)
    const parte = {
      queseria: litros(c.queseria),
      lecheria: litros(c.lecheria),
      yogur: litros(c.yogur),
    }
    return { ...parte, total: parte.queseria + parte.lecheria + parte.yogur }
  }

  app.get('/api/leche/tanque', async (_req, res) => {
    res.json({ ...(await estadoDelTanque()), hoy: await consumoDeHoy() })
  })

  app.get('/api/leche/mediciones', async (_req, res) => {
    res.json(await q.historial.all())
  })

  app.post('/api/leche/mediciones', async (req, res) => {
    // Se acepta el CERO: un tanque vacío es un dato, y es justo el que hay que poder
    // cargar un lunes a la mañana antes de que llegue el primer camión.
    //
    // Pero NO se acepta el vacío, y por eso esto no es un `Number()` pelado: `Number()`
    // convierte `null`, `''` y `[]` en 0, así que un formulario mandado sin completar
    // entraría como "el tanque está vacío". Una medición es el punto de apoyo de toda
    // la cuenta: "no puse nada" no puede significar "no hay leche". Y como el cero es
    // válido a propósito, después no hay forma de distinguir uno del otro.
    //
    // Es al revés que en la receta, donde el vacío SÍ significa algo ("todavía no se
    // sabe") y se guarda como NULL. Dos campos de litros, dos lecturas del vacío, y
    // cada una dice lo que ese campo necesita decir.
    const crudo = req.body?.litros
    const n =
      typeof crudo === 'number' ? crudo
      : typeof crudo === 'string' && crudo.trim() !== '' ? Number(crudo)
      : NaN
    if (!Number.isFinite(n) || n < 0) return res.status(400).json({ error: 'litros inválidos' })
    if (n > 1_000_000) return res.status(400).json({ error: 'litros fuera de rango' })
    const observacion = typeof req.body?.observacion === 'string' ? req.body.observacion.trim() : ''
    await q.medir.run({
      fecha_hora: ahora(),
      litros: Math.round(n * 100) / 100,
      observacion: observacion || null,
    })
    res.status(201).json({ ...(await estadoDelTanque()), hoy: await consumoDeHoy() })
  })

  // Anular y no editar, por lo mismo que en todo el resto: una medición es algo que
  // pasó. La corrección es cargar otra, que pasa a mandar por ser la última.
  app.post('/api/leche/mediciones/:id/anular', async (req, res) => {
    const r = await q.anular.run(ahora(), Number(req.params.id))
    if (r.changes === 0) return res.status(404).json({ error: 'no existe o ya estaba anulada' })
    res.json({ ...(await estadoDelTanque()), hoy: await consumoDeHoy() })
  })

  // El tablero lo pide junto con todo lo demás, no por separado: ya hace un fetch cada
  // diez segundos y un segundo viaje sólo para esto duplicaría el tráfico de la pared.
  return { estadoDelTanque, consumoDeHoy }
}
