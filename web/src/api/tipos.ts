// Tipos del dominio, escritos contra las respuestas reales de la API.
//
// Están a mano y no generados porque la API no publica un esquema todavía. Cuando se
// rehaga en Postgres nativo conviene generarlos; mientras tanto, esto ya es más de lo
// que había: el bug que rompió la pantalla de envasado fue un `id` del HTML que no
// coincidía con el JS, y es exactamente la clase de cosa que acá no compila.

/** Un booleano que puede venir como 0/1: SQLite no tiene BOOLEAN y Postgres sí. */
export type BoolApi = boolean | 0 | 1

export type Familia = 'leche' | 'yogur'

export interface Operario {
  id: number
  nombre: string
}

export interface Marca {
  id: number
  nombre: string
}

export interface Producto {
  id: number
  nombre: string
  unidades_por_bin: number | null
  kilos_por_unidad: number | null
  datos_provisorios: BoolApi
}

export interface TipoQueso {
  id: number
  nombre: string
  familia: string
  se_envasa: BoolApi
}

export interface QuesoDias extends TipoQueso {
  madura: BoolApi
  dias_minimos: number | null
  dias_optimos: number | null
  dias_maximos: number | null
  dias_provisorios: BoolApi
}

export interface FormatoYogur {
  id: number
  nombre: string
  unidades_por_bin: number | null
  kilos_por_unidad: number | null
  datos_provisorios: BoolApi
  kilos_por_bin: number | null
  bins: number
  /** Bins ya cargados sin kilos: completar el peso los va a completar a ellos. */
  bins_sin_kilos: number
}

/** Días que efectivamente tardaron los lotes que ya salieron de cámara. */
export interface DiasReales {
  queso: string
  lotes: number
  promedio: number
  minimo: number
  maximo: number
}

export interface Envase {
  id: number
  nombre: string
  bultos_por_pallet: number | null
  unidades_por_bulto: number | null
  /**
   * Cuánto mide UNA unidad. El nombre dice litros porque los envases empezaron siendo
   * solo de leche; para los de yogur contiene kilos. Lo que vale es `unidad`.
   */
  litros_por_unidad: number | null
  litros_por_pallet: number | null
  provisorio: BoolApi
  activo: BoolApi
  /** Posición en la lista de la tablet. El más usado va primero. */
  orden: number
  /** Cargas registradas con este formato, de leche y de yogur. */
  pallets: number
  /** 'leche' | 'yogur'. Decide qué tablet lo ofrece. */
  familia: string
  /** 'L' o 'kg'. La leche se cuenta y el yogur se pesa. */
  unidad: string
  /** Con valor, el formato es de una sola marca: la caja de yogur es de 15 en Lácteos
   *  Belgrano y de 16 en Central Lechera. En null lo usan todas. */
  marca_id: number | null
  marca: string | null
}

export interface Catalogo {
  operarios: Operario[]
  marcas: Marca[]
  productos: Producto[]
  quesos: TipoQueso[]
  envases: Envase[]
  /** Por qué puede quedar observada una entrega de leche cruda. */
  motivos_recepcion: Marca[]
}

// ---------------------------------------------------------------- reportes

export interface ResumenReporte {
  piezas: number
  tinas: number
  pallets: number
  litros: number
  /**
   * Las tres formas del yogur van POR SEPARADO y no se suman: un pallet son 70 cajas
   * contadas, un bin es un recipiente de ~500 sachets estimado y una caja de potes son
   * 24 potes. Lo unico comparable entre las tres son las unidades.
   */
  yogur_pallets: number
  yogur_bins: number
  /** Cajas de potes, no cargas: tres cargas de 12 cajas son 36. */
  yogur_cajas: number
  yogur_unidades: number
  en_sal: number
  /** Mediana, no promedio: una tina marcada al otro día no puede mover este número. */
  minutos_a_sal: number | null
  muestras_a_sal: number
  /** Tinas marcadas más de 12 h tarde. Se cuentan aparte en vez de descartarlas. */
  tardias: number
}

export interface DiaReporte {
  fecha: string
  piezas: number
  tinas: number
  pallets: number
  litros: number
}

export interface RendimientoQueso {
  queso: string
  familia: string
  tinas: number
  piezas: number
  promedio: number
  minimo: number
  maximo: number
}

export interface FilaLecheria {
  marca: string
  producto: string
  pallets: number
  litros: number
}

export interface FilaYogur {
  marca: string
  sabor: string
  /** En que salio: pallets | bins | cajas. Ver formaDelYogur en el servidor. */
  forma: 'pallets' | 'bins' | 'cajas'
  /** Pallets, bins o CAJAS de potes, segun `forma`. Nunca la suma de las tres. */
  n: number
  unidades: number
  kilos: number
}

export interface RegistroTina {
  fecha_hora: string
  queso: string
  cantidad: number
  operario: string
  origen: 'online' | 'offline'
}

export interface Reporte {
  desde: string
  hasta: string
  resumen: ResumenReporte
  dias: DiaReporte[]
  rendimiento: RendimientoQueso[]
  lecheria: FilaLecheria[]
  yogur: FilaYogur[]
  /**
   * Orden canónico de productos, servido por el backend.
   * De acá sale el color de cada serie. Si saliera del orden de los datos filtrados,
   * cambiar el rango de fechas repintaría las series y comparar dos períodos
   * induciría a error.
   */
  productos: string[]
  detalle: RegistroTina[]
}

// ---------------------------------------------------------------- pedidos

export type EstadoPedido = 'pendiente' | 'armando' | 'listo' | 'facturado'

export interface Cliente {
  id: number
  nombre: string
}

/** Fila de la lista. Trae los totales ya calculados, no las líneas. */
export interface Pedido {
  id: number
  estado: EstadoPedido
  origen: 'tablet' | 'encargado'
  creado_en: string
  armado_en: string | null
  facturado_en: string | null
  cliente: string
  armador: string | null
  /** Piezas y gramos son SÓLO de queso: sumar cajones con piezas no significa nada. */
  piezas: number
  piezas_pedidas: number
  /** Gramos enteros, nunca kilos con coma: este número termina en una factura. */
  gramos: number
  bultos: number
  bultos_pedidos: number
  litros: number
  unidades_yogur: number
  unidades_yogur_pedidas: number
  /** Cantidad de líneas, no las líneas. Para eso está el detalle. */
  lineas: number
}

export interface PesoPieza {
  id: number
  gramos: number
  fecha_hora: string
  origen: 'online' | 'offline'
}

export interface CargaPreparada {
  id: number
  cantidad: number
  fecha_hora: string
  origen: 'online' | 'offline'
}

/**
 * Una línea es de queso o de producto, nunca de las dos.
 *
 * El queso se cumple pesando pieza por pieza porque cada una pesa distinto; la leche y el
 * yogur se cumplen contando. Por eso conviven `pesos` y `cantidades`, y sólo una de las
 * dos tiene contenido. Para no tener que preguntarlo en cada pantalla, el servidor manda
 * `clase`, `unidad`, `descripcion` y `entregado` ya resueltos.
 */
export interface LineaPedido {
  id: number
  clase: 'queso' | 'leche' | 'yogur'
  /** Cómo hay que leer `cantidad_pedida` y `entregado`. */
  unidad: 'piezas' | 'bultos' | 'unidades'
  /** Lo que se muestra: el queso, o "Entera · Lácteos Belgrano · Cajón lácteo x 18". */
  descripcion: string
  cantidad_pedida: number
  entregado: number
  /** Entregado menos pedido. Puede ser negativo: el sistema lo muestra, no lo impide. */
  diferencia: number

  tipo_queso_id: number | null
  queso: string | null
  familia: string | null
  pesos: PesoPieza[]
  piezas: number
  gramos: number

  producto_id: number | null
  producto: string | null
  marca_id: number | null
  marca: string | null
  envase_id: number | null
  envase: string | null
  cantidades: CargaPreparada[]
  /** Sólo en leche, y sólo si el formato tiene los números cargados. */
  litros: number
}

export interface PedidoDetalle extends Omit<Pedido, 'lineas'> {
  client_id: string
  nota: string | null
  anulado: BoolApi
  lineas: LineaPedido[]
}

/**
 * Una línea a crear. `tipo_queso_id` O `producto_id`, nunca los dos — el servidor lo
 * rechaza con 400 si vienen juntos o si no viene ninguno.
 *
 * `envase_id` es obligatorio en leche (se pide en cajones, y x 18 contra x 20 son 80
 * litros de diferencia en el mismo pallet) y prohibido en yogur, que se pide en unidades.
 */
export interface LineaNueva {
  tipo_queso_id?: number
  producto_id?: number
  marca_id?: number
  envase_id?: number
  cantidad_pedida: number
}

// ---------------------------------------------------------------- leche cruda

export interface Tambo {
  id: number
  numero: number
  nombre: string | null
}

export interface FilaTambo {
  tambo: number
  nombre: string | null
  /** Entrega de vez en cuando: se marca en la tabla, pero cuenta como cualquier otro. */
  ocasional: boolean
  entregas: number
  litros: number
  temp_promedio: number | null
  temp_maxima: number | null
  /** Acidez en grados Dornic. Null cuando ninguna entrega del período se midió. */
  acidez_promedio: number | null
  acidez_maxima: number | null
  primera: string
  ultima: string
}

export interface EntregaLeche {
  /** Necesario para poder anularla: la corrección que queda fuera de la ventana de 60 s. */
  id: number
  fecha_hora: string
  tambo: number
  tambo_nombre: string | null
  /** Entrega de un tambo que no es de los de todos los días. */
  ocasional: boolean
  litros: number
  temperatura: number | null
  /** Grados Dornic. Null es "no se midió", que NO es lo mismo que cero. */
  acidez: number | null
  remito: string | null
  /** De la lista corta y configurable: "Cortada", "Con olor"… Casi siempre null. */
  motivo: string | null
  /** Texto libre, para lo que no entra en la lista. */
  observacion: string | null
  operario: string
}

export interface ReporteLecheCruda {
  desde: string
  hasta: string
  por_tambo: FilaTambo[]
  por_dia: { fecha: string; entregas: number; litros: number }[]
  detalle: EntregaLeche[]
  total: { litros: number; entregas: number; tambos: number }
}

// ---------------------------------------------------------------- lechería

export interface RegistroPallet {
  id: number
  client_id: string
  fecha_hora: string
  origen: 'online' | 'offline'
  anulado: BoolApi
  litros: number | null
  operario: string
  marca: string
  producto: string
  envase: string | null
  /** Lo que realmente entró en el pallet, congelado en el alta. */
  bultos: number | null
  unidades_por_bulto: number | null
  /** Lo que el formato dice que entra. Sirve para saber si el pallet fue completo. */
  bultos_formato: number | null
}

/**
 * Una carga de yogur, como la devuelve /api/yogur. Las tres formas -pallet, bin y caja
 * de potes- viven en la misma tabla y se distinguen por estos campos; ver `formaDelYogur`
 * en el servidor, que es la regla y no se replica acá.
 */
export interface RegistroYogur {
  id: number
  client_id: string
  fecha_hora: string
  origen: 'online' | 'offline'
  anulado: BoolApi
  operario: string
  marca: string
  producto: string
  presentacion: 'bin' | 'caja'
  unidades: number
  kilos: number | null
  /** Sólo el bin: cuánto se llenó, estimado. */
  llenado: number | null
  /** Sólo los potes: cuántas cajas se contaron. */
  cajas: number | null
  envase_id: number | null
  envase: string | null
  /** Lo que realmente entró, congelado en el alta. */
  bultos: number | null
  unidades_por_bulto: number | null
  /** Lo que el formato dice que entra, para saber si el pallet fue completo. */
  bultos_por_pallet: number | null
  unidades_formato: number | null
  motivo: string | null
}

export interface DiaYogur {
  fecha: string
  pallets: number
  bins: number
  cajas: number
  bins_equivalentes: number
  pallets_equivalentes: number
  unidades: number
  kilos: number
  por_marca_producto: {
    marca: string
    producto: string
    unidad: 'pallets' | 'bins' | 'cajas'
    n: number
    unidades: number
    kilos: number
  }[]
  /** Incluye los anulados: la pantalla los muestra tachados para que se vea qué pasó. */
  registros: RegistroYogur[]
}

export interface DiaLecheria {
  /** Igual a `hasta`. Se conserva por compatibilidad con quien ya la leía. */
  fecha: string
  desde: string
  hasta: string
  /**
   * Los totales son del PERÍODO completo, no de la página: los calcula la base. Si se
   * sumaran sobre la página cambiarían al pasar de página y no serían el total de nada.
   */
  total: number
  litros: number
  /** Pallets cuyo formato todavía no tiene equivalencia: no suman litros. */
  sin_litros: number
  por_producto: { producto: string; n: number }[]
  pagina: number
  por_pagina: number
  paginas: number
  /** Filas del período, anuladas incluidas. Es lo que se pagina. */
  filas: number
  /** Sólo la página pedida. Incluye anulados, que se muestran como tales. */
  registros: RegistroPallet[]
}

// ---------------------------------------------------------------- tablero LED

export interface SeccionTablero {
  clave: string
  nombre: string
  descripcion: string | null
  visible: BoolApi
}

/** Preferencias de las pantallas de planta. Viven en la base, no en cada tablet. */
export interface OpcionTablet {
  clave: string
  nombre: string
  descripcion: string | null
  activo: BoolApi
}

// ---------------------------------------------------------------- datos maestros

export interface Sector {
  clave: string
  nombre: string
}

/** Lo común a todos los maestros: nada se borra, se da de baja. */
interface Maestro {
  id: number
  activo: BoolApi
  orden: number
  /** Cuántos registros vivos lo referencian. Para mirar antes de tocar algo. */
  usos: number
  /**
   * Si se puede borrar de verdad, en vez de sólo darlo de baja. Lo decide el servidor y
   * NO es `usos === 0`: `usos` ignora los registros anulados —lo anulado no es
   * producción— pero una fila anulada igual lo nombra, y eso alcanza para que no se
   * pueda borrar.
   */
  borrable: boolean
}

export interface OperarioMaestro extends Maestro {
  nombre: string
  sector: string
}

export interface ClienteMaestro extends Maestro {
  nombre: string
}

export interface TamboMaestro extends Maestro {
  /** La clave con la que la fábrica los conoce: el remito dice "tambo 14". */
  numero: number
  nombre: string | null
  /** Entrega de vez en cuando: no va en la planilla diaria, se elige desde "Otros tambos". */
  ocasional: BoolApi
}

export interface MarcaMaestro extends Maestro {
  nombre: string
  es_propia: BoolApi
  /** Qué produce. La lechería filtra por esto: el yogur va en dos marcas, no en tres. */
  familias: string[]
}

export interface QuesoMaestro extends Maestro {
  nombre: string
  /** La pasta: blando | semiduro | duro. Agrupa y ordena; no decide el circuito. */
  familia: string
  /** El sardo no se envasa: sale de cámara y ya está. */
  se_envasa: BoolApi
  /** Las dos preguntas del circuito, independientes entre sí: el pategrás dice sí a las dos. */
  pasa_por_sal: BoolApi
  madura_antes_de_envasar: BoolApi
  /** Madura DESPUÉS de envasarse, así que no bloquea nada. Se edita en días de cámara. */
  madura: BoolApi
  /**
   * La receta: litros de leche cruda que se lleva UNA TINA de este queso.
   *
   * Por tina y no por pieza: la tina es volumen fijo y el rendimiento varía.
   * `null` = todavía no se sabe, y entonces ese queso no descuenta del tanque. Es
   * distinto de cero, que afirmaría que no lleva leche.
   */
  litros_leche_por_tina: number | null
}

export interface ProductoMaestro extends Maestro {
  nombre: string
  /** leche | yogur. Decide en qué tabla termina lo que se carga, y no se cambia. */
  familia: string
  /** bin | caja: cómo lo cuenta el operario. Sólo significa algo en yogur. */
  presentacion: string
  /** null = lo hacen todas las marcas de su familia. */
  marca_id: number | null
  /** El formato se carga en la pantalla de envases; acá sólo se muestra si falta. */
  unidades_por_bin: number | null
  kilos_por_unidad: number | null
  datos_provisorios: BoolApi
  /** Sólo yogur: litros de leche cruda por unidad producida. `null` = no se sabe. */
  litros_leche_por_unidad: number | null
  /**
   * Sólo leche: litros de leche CRUDA que hacen falta para envasar un litro de
   * producto. `null` = no se sabe, y entonces los pallets de ese producto no
   * descuentan nada. Va entre 1 y 3: de un litro de cruda no sale más de un litro
   * envasado, y ese piso ataja el 0,95 de quien piensa en "95% de rendimiento".
   */
  litros_crudos_por_litro: number | null
}

/** Lo que devuelve /api/leche/tanque. Ver server/leche.js para cómo sale el saldo. */
export interface Tanque {
  /**
   * El remanente: la última medición, más lo que entró, menos lo que se consumió.
   * `null` mientras nadie haya medido el tanque: ahí no hay saldo, y un cero sería
   * un dato que no existe. Va junto con `medicion: null` y todo lo demás en cero.
   */
  litros: number | null
  medicion: { id: number; fecha_hora: string; litros: number; observacion: string | null } | null
  desde: string | null
  entro: { litros: number; entregas: number }
  consumio: {
    total: number
    queseria: { litros: number; tinas: number }
    lecheria: { litros: number; pallets: number }
    yogur: { litros: number; registros: number }
  }
  /** Todo lo que hace que el número de arriba sea menos confiable de lo que parece. */
  faltan: {
    quesos: string[]
    yogures: string[]
    /** Productos de leche sin su factor de litros crudos por litro envasado. */
    leches: string[]
    tinas_sin_receta: number
    yogur_sin_receta: number
    /** Pallets cuyo ENVASE todavía no tiene cargada su equivalencia en litros. */
    pallets_sin_litros: number
    /** Pallets con litros, pero de un producto sin factor: no descontaron nada. */
    pallets_sin_receta: number
  }
  hoy: { queseria: number; lecheria: number; yogur: number; total: number }
}

export interface MedicionTanque {
  id: number
  fecha_hora: string
  litros: number
  observacion: string | null
  anulado: BoolApi
}

export interface Maestros {
  sectores: Sector[]
  operarios: OperarioMaestro[]
  clientes: ClienteMaestro[]
  motivos_recepcion: ClienteMaestro[]
  tambos: TamboMaestro[]
  marcas: MarcaMaestro[]
  tipos_queso: QuesoMaestro[]
  productos: ProductoMaestro[]
}

export type TipoMaestro =
  | 'operarios'
  | 'clientes'
  | 'tambos'
  | 'marcas'
  | 'motivos_recepcion'
  | 'tipos_queso'
  | 'productos'
