import { useState } from 'react'
import {
  useAnularEntrega,
  useAnularMedicion,
  useLecheCruda,
  useMedirTanque,
  useMediciones,
  useTambos,
  useTanque,
} from '../api/cliente'
import { decimal, diasAtras, fechaCorta, fechaDelInstante, hhmm, hoy, num } from '../ui/formato'
import { Boton, Kpi, Panel, Tabla, Vacio, type Columna } from '../ui/primitivos'
import { useSesion } from '../api/sesion'
import type { EntregaLeche, FilaTambo, Tanque } from '../api/tipos'

/**
 * Litros por tambo. Este reporte reemplaza trabajo de verdad: hoy el pago a cada tambo
 * se calcula sumando las cantidades a mano. La pantalla de carga sólo mueve el tipeo de
 * lugar; esto hace desaparecer la suma.
 */
// El 1 es "Hoy": un rango de un día. Va primero porque es la pregunta más frecuente
// —"¿cómo venimos hoy?"— y porque la pantalla de consulta ya arranca ahí; que dos
// pantallas del mismo sistema ofrezcan períodos distintos obliga a reaprender cada una.
const PRESETS = [1, 7, 30, 90] as const

/** El 1 se lee "Hoy", no "1 días". */
const etiquetaPreset = (d: number) => (d === 1 ? 'Hoy' : `${d} días`)

/**
 * Umbral provisorio: la leche tiene que llegar fría y por encima de esto conviene
 * mirarla. Falta el límite real de la fábrica.
 */
const TEMP_ALTA = 8
// Grados Dornic: leche fresca da 14-18. Mismo umbral que la tablet de recepción.
const ACIDEZ_ALTA = 18

const grados = (t: number | null) => (t == null ? '—' : `${decimal(t)} °C`)
const dornic = (a: number | null) => (a == null ? '—' : `${decimal(a)} °D`)

export function LecheCruda() {
  const [desde, setDesde] = useState(() => diasAtras(29))
  const [hasta, setHasta] = useState(hoy)
  /**
   * Varios tambos a la vez, no uno.
   *
   * "Quiero seleccionar tambo 1, 7, 8 y que sólo me aparezcan las entregas de estos."
   * Con un desplegable de uno solo, comparar tres tambos eran tres pantallas y una suma
   * a mano — que es exactamente lo que este reporte vino a sacar.
   *
   * Vacío = todos, que es el caso habitual y por eso es el estado inicial.
   */
  const [elegidos, setElegidos] = useState<number[]>([])

  const tambo = elegidos.join(',')
  const { data, isError, error, isFetching } = useLecheCruda({ desde, hasta, tambo })
  const { data: tambos } = useTambos()
  const anular = useAnularEntrega()
  // Qué puede hacer el que está mirando. Las acciones de carga y anulación desaparecen
  // para el rol de sólo lectura; el servidor las rechaza igual (server/permisos.js).
  const { escribe } = useSesion()

  const alternar = (numero: number) =>
    setElegidos((prev) =>
      prev.includes(numero) ? prev.filter((n) => n !== numero) : [...prev, numero].sort((a, b) => a - b),
    )

  const preset = (dias: number) => {
    setDesde(diasAtras(dias - 1))
    setHasta(hoy())
  }
  const activo = PRESETS.find((d) => desde === diasAtras(d - 1) && hasta === hoy())

  const query = new URLSearchParams({ desde, hasta, tambo }).toString()
  const dias = data?.por_dia.length || 1

  return (
    <>
      <div className="no-imprimir">
        <header className="mb-5">
          <h1 className="text-[23px] font-semibold">Leche cruda por tambo</h1>
          <p className="text-[14px] text-tinta-2">
            {data ? `${fechaCorta(data.desde)} al ${fechaCorta(data.hasta)}` : 'Cargando…'}
            {isFetching && data && <span className="ml-2 text-tinta-suave">actualizando…</span>}
          </p>
        </header>

        <div className="mb-5 flex flex-wrap items-center gap-2.5 rounded-xl border border-borde bg-superficie px-3.5 py-3">
          <label className="text-[13px] text-tinta-2" htmlFor="desde">
            Desde
          </label>
          <input
            id="desde"
            type="date"
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
            className="rounded-md border border-eje bg-superficie px-2.5 py-1.5 text-[14px] text-tinta"
          />
          <label className="text-[13px] text-tinta-2" htmlFor="hasta">
            Hasta
          </label>
          <input
            id="hasta"
            type="date"
            value={hasta}
            onChange={(e) => setHasta(e.target.value)}
            className="rounded-md border border-eje bg-superficie px-2.5 py-1.5 text-[14px] text-tinta"
          />
          {PRESETS.map((d) => (
            <Boton key={d} onClick={() => preset(d)} activo={activo === d}>
              {etiquetaPreset(d)}
            </Boton>
          ))}

          <div className="flex-1" />
          <Boton onClick={() => (window.location.href = `/api/recepciones.csv?${query}`)}>
            Descargar CSV
          </Boton>
          <Boton onClick={() => window.print()} variante="primario">
            Imprimir
          </Boton>
        </div>

        {/* Los tambos van en su propia fila y como botones, no en un desplegable: con un
            desplegable no se ve de un vistazo CUÁLES están elegidos, que es justo lo que
            hay que saber antes de leer los números. La lista sale del catálogo y no del
            reporte: filtrado por tres, el reporte devuelve tres y el control se quedaría
            sin las demás opciones. */}
        <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-borde bg-superficie px-3.5 py-3">
          <span className="text-[13px] text-tinta-2">Tambos</span>
          <Boton onClick={() => setElegidos([])} activo={elegidos.length === 0}>
            Todos
          </Boton>
          <span className="mx-1 h-5 w-px bg-eje" />
          {(tambos ?? []).map((t) => (
            <Boton key={t.id} onClick={() => alternar(t.numero)} activo={elegidos.includes(t.numero)}>
              {t.nombre ? `${t.numero} · ${t.nombre}` : t.numero}
            </Boton>
          ))}
          {elegidos.length > 0 && (
            <span className="ml-1 text-[12.5px] text-tinta-suave">
              {elegidos.length} de {(tambos ?? []).length} · mostrando sólo esos
            </span>
          )}
        </div>

        {isError && (
          <Panel>
            <Vacio>No se pudo cargar el reporte: {error.message}</Vacio>
          </Panel>
        )}
      </div>

      <div className="mb-5 no-imprimir">
        <ElTanque />
      </div>

      {data && (
        <div className="flex flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi valor={num(data.total.litros)} titulo="Litros recibidos" />
            <Kpi valor={num(data.total.entregas)} titulo="Entregas" />
            <Kpi valor={num(data.total.tambos)} titulo="Tambos" />
            <Kpi
              valor={num(Math.round(data.total.litros / dias))}
              titulo="Litros por día"
              nota={`sobre ${dias} día${dias === 1 ? '' : 's'} con entregas`}
            />
          </div>

          <Panel titulo="Por tambo" nota="Esto es lo que hoy se suma a mano para liquidar">
            <Tabla
              columnas={COLUMNAS_TAMBO}
              filas={data.por_tambo}
              claveDe={(r) => r.tambo}
              sinDatos="Sin recepciones en el período."
              pie={['TOTAL', num(data.total.entregas), num(data.total.litros), null, null, null, null]}
            />
          </Panel>

          <Panel
            titulo="Detalle de entregas"
            nota={`${num(data.detalle.length)} entregas`}
          >
            <Tabla
              columnas={columnasDetalle(anular, escribe)}
              filas={data.detalle}
              claveDe={(r) => r.id}
              sinDatos="Sin entregas con estos filtros."
              altoMax={460}
            />
          </Panel>

          {/* Sólo se ve en papel: el que recibe la hoja tiene que saber de qué período
              es y cuándo se emitió, o el número queda sin contexto. */}
          <p className="hidden text-[11px] text-tinta-2 print:block">
            Período {fechaCorta(data.desde)} al {fechaCorta(data.hasta)} · emitido el{' '}
            {new Date().toLocaleString('es-AR')}
          </p>
        </div>
      )}
    </>
  )
}

/**
 * Cuánta leche queda en el tanque.
 *
 *   "El lunes cuando arranca la semana ellos quieren conocer cuál es el remanente de
 *    leche que tienen, para tomar medidas."
 *
 * Va arriba de todo y en esta pantalla porque es la pregunta de la mañana, antes de
 * mirar ningún período: el reporte de abajo cuenta lo que pasó, esto cuenta lo que hay.
 *
 * TRES COSAS JUNTAS, Y LAS TRES HACEN FALTA
 *
 *   el número   — lo que queda
 *   la cuenta   — de dónde sale, renglón por renglón. Un saldo sin su desglose no se
 *                 puede ni creer ni desconfiar, y entonces no se usa para decidir nada
 *   lo que falta— qué recetas no están cargadas. Mientras falte una, el número está
 *                 incompleto y tiene que decirlo donde se lo lee
 */
function ElTanque() {
  const { escribe } = useSesion()
  const { data, isLoading } = useTanque()
  const [abierto, setAbierto] = useState(false)

  if (isLoading) return null
  if (!data) return null

  return (
    <Panel
      titulo="Leche en el tanque"
      nota={
        data.medicion
          ? `contando desde la medición del ${fechaDelInstante(data.medicion.fecha_hora)}`
          : 'falta medir el tanque'
      }
      acciones={
        // Medir el tanque es cargar un dato. Quien sólo mira informes ve el saldo y la
        // última medición, que es lo que vino a ver, pero no el botón para tocarlo.
        escribe ? (
          <Boton onClick={() => setAbierto((v) => !v)}>
            {abierto ? 'Cerrar' : 'Medir el tanque'}
          </Boton>
        ) : undefined
      }
    >
      {data.litros === null ? (
        <SinMedir />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi valor={num(data.litros)} titulo="Litros que quedan" />
            <Kpi
              valor={num(data.entro.litros)}
              titulo="Entró desde entonces"
              nota={`${num(data.entro.entregas)} entrega${data.entro.entregas === 1 ? '' : 's'}`}
            />
            <Kpi valor={num(data.consumio.total)} titulo="Se consumió desde entonces" />
            <Kpi valor={num(data.hoy.total)} titulo="Se consumió hoy" />
          </div>

          <Cuenta t={data} />
        </>
      )}
      <Faltantes t={data} />
      {abierto && <Medir alGuardar={() => setAbierto(false)} />}
    </Panel>
  )
}

/**
 * Lo que se ve antes de la primera medición.
 *
 * No hay saldo porque la cuenta no tiene de dónde arrancar, y un cero sería un dato
 * inventado. Peor todavía sería mostrar la cuenta igual: descontar meses de producción
 * contra un tanque vacío da un negativo enorme, y un número así quema la confianza en
 * el remanente antes de que exista. Así que se dice qué falta hacer.
 */
function SinMedir() {
  return (
    <div className="rounded-lg border border-borde bg-plano px-4 py-3.5">
      <p className="text-[13.5px] font-semibold">Todavía nadie midió el tanque</p>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-tinta-2">
        El remanente es un saldo: arranca de una medición y se va corrigiendo con lo que
        entra y lo que se consume. Hasta que alguien mire el tanque y cargue el número no
        hay de dónde arrancar. Conviene hacerlo un lunes temprano, antes del primer
        camión.
      </p>
    </div>
  )
}

/** El saldo renglón por renglón, con el mismo signo con el que entra en la cuenta. */
function Cuenta({ t }: { t: Tanque }) {
  const filas: [string, number, string][] = [
    ['Medición del tanque', t.medicion?.litros ?? 0, ''],
    [
      'Leche cruda recibida',
      t.entro.litros,
      `${num(t.entro.entregas)} entrega${t.entro.entregas === 1 ? '' : 's'}`,
    ],
    [
      '− Quesería',
      -t.consumio.queseria.litros,
      `${num(t.consumio.queseria.tinas)} tina${t.consumio.queseria.tinas === 1 ? '' : 's'}`,
    ],
    [
      '− Lechería',
      -t.consumio.lecheria.litros,
      `${num(t.consumio.lecheria.pallets)} pallet${t.consumio.lecheria.pallets === 1 ? '' : 's'}`,
    ],
    [
      '− Yogur',
      -t.consumio.yogur.litros,
      `${num(t.consumio.yogur.registros)} registro${t.consumio.yogur.registros === 1 ? '' : 's'}`,
    ],
  ]
  return (
    <div className="mt-4 border-t border-borde pt-3">
      <ul className="flex flex-col text-[13.5px]">
        {filas.map(([que, litros, nota]) => (
          <li key={que} className="flex items-baseline justify-between border-b border-borde/60 py-1.5 last:border-0">
            <span className="text-tinta-2">
              {que}
              {nota && <span className="ml-2 text-[12px] text-tinta-suave">{nota}</span>}
            </span>
            <span className="cifras tabular-nums">{num(litros)} L</span>
          </li>
        ))}
        <li className="flex items-baseline justify-between border-t-2 border-borde py-1.5 font-semibold">
          <span>Queda en el tanque</span>
          <span className="cifras tabular-nums">{num(t.litros ?? 0)} L</span>
        </li>
      </ul>
    </div>
  )
}

/**
 * Lo que hace que el número de arriba valga menos de lo que parece.
 *
 * No es un detalle de configuración: mientras falte la receta del cremoso, cada tina de
 * cremoso que se produce NO descuenta nada y el remanente queda más alto que la
 * realidad. Eso tiene que leerse al lado del número, no en otra pantalla.
 */
function Faltantes({ t }: { t: Tanque }) {
  const avisos: string[] = []
  if (t.faltan.quesos.length) {
    avisos.push(
      `Sin receta cargada: ${t.faltan.quesos.join(', ')}. Se carga en Maestros → Quesos.`,
    )
  }
  if (t.faltan.yogures.length) {
    avisos.push(
      `Yogures sin receta: ${t.faltan.yogures.join(', ')}. Se carga en Maestros → Productos.`,
    )
  }
  // La receta de la leche se nombra distinto que las otras dos a propósito. "Sin
  // receta" no dice nada acá: el pallet YA trae sus litros y quien lo lee da por
  // sentado que con eso alcanza. Lo que falta es el factor que convierte esos litros
  // envasados en litros de tanque, y hay que decirlo con esas palabras.
  if (t.faltan.leches.length) {
    avisos.push(
      `Leches sin su factor de leche cruda: ${t.faltan.leches.join(', ')}. ` +
        'Hasta que se cargue, sus pallets no descuentan nada. Se carga en Maestros → Productos.',
    )
  }
  if (t.faltan.pallets_sin_receta) {
    const n = t.faltan.pallets_sin_receta
    avisos.push(
      `${num(n)} ${n === 1 ? 'pallet ya cargado no descontó' : 'pallets ya cargados no descontaron'} leche: su producto todavía no tiene el factor.`,
    )
  }
  if (t.faltan.pallets_sin_litros) {
    const n = t.faltan.pallets_sin_litros
    avisos.push(
      `${num(n)} ${n === 1 ? 'pallet sin litros: es' : 'pallets sin litros: son'} de un formato cuya equivalencia todavía no se cargó en Envases.`,
    )
  }
  if (!avisos.length) return null

  return (
    <div className="mt-3 rounded-lg border border-atencion/40 bg-atencion/10 px-3.5 py-2.5">
      <p className="text-[12.5px] font-semibold text-atencion">
        El remanente está incompleto
      </p>
      <ul className="mt-1 flex flex-col gap-0.5 text-[12.5px] text-tinta-2">
        {avisos.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Cargar una medición y ver las anteriores.
 *
 * Medir es la única forma de que el saldo vuelva a la realidad: la crema que se separa,
 * las mermas y la leche que se vende cruda no pasan por ninguna pantalla. La diferencia
 * contra lo que decía la cuenta se muestra en el historial, y ahí es donde se ve si hay
 * una pérdida de verdad o si falta cargar una receta.
 */
function Medir({ alGuardar }: { alGuardar: () => void }) {
  const { escribe } = useSesion()
  const [litros, setLitros] = useState('')
  const [observacion, setObservacion] = useState('')
  const medir = useMedirTanque()
  const anular = useAnularMedicion()
  const { data: historial } = useMediciones()

  const n = Number(litros)
  const puede = litros.trim() !== '' && Number.isFinite(n) && n >= 0

  return (
    <div className="mt-4 rounded-lg border border-borde bg-plano px-3.5 py-3">
      <p className="text-[13px] font-semibold">Medir el tanque</p>
      <p className="mt-0.5 text-[12.5px] text-tinta-2">
        El saldo vuelve a arrancar de este número. Lo anterior queda como historial.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <input
          type="number"
          min={0}
          step="1"
          value={litros}
          aria-label="Litros que hay en el tanque"
          placeholder="Litros"
          onChange={(e) => setLitros(e.target.value)}
          className="w-32 rounded-md border border-eje bg-superficie px-2.5 py-1.5 text-right text-[14px] text-tinta tabular-nums"
        />
        <input
          type="text"
          value={observacion}
          aria-label="Quién midió y con qué"
          placeholder="Quién midió, con qué (opcional)"
          maxLength={200}
          onChange={(e) => setObservacion(e.target.value)}
          className="w-72 rounded-md border border-eje bg-superficie px-2.5 py-1.5 text-[14px] text-tinta"
        />
        <Boton
          variante="primario"
          onClick={() =>
            puede &&
            medir.mutate(
              { litros: n, observacion: observacion.trim() },
              {
                onSuccess: () => {
                  setLitros('')
                  setObservacion('')
                  alGuardar()
                },
              },
            )
          }
          deshabilitado={!puede || medir.isPending}
        >
          {medir.isPending ? 'Guardando…' : 'Guardar la medición'}
        </Boton>
      </div>

      {medir.isError && (
        <p className="mt-2 text-[12.5px] text-alerta">{medir.error.message}</p>
      )}

      {historial && historial.length > 0 && (
        <div className="mt-4">
          <p className="text-[12px] font-semibold tracking-wide text-tinta-suave uppercase">
            Mediciones anteriores
          </p>
          <ul className="mt-1 flex flex-col text-[12.5px]">
            {historial.map((m) => (
              <li
                key={m.id}
                className={`flex items-baseline justify-between gap-3 border-b border-borde/60 py-1 last:border-0 ${
                  m.anulado ? 'text-tinta-suave line-through' : ''
                }`}
              >
                <span>
                  {fechaDelInstante(m.fecha_hora)} {hhmm(m.fecha_hora)}
                  <span className="ml-2 cifras tabular-nums">{num(m.litros)} L</span>
                  {m.observacion && <span className="ml-2 text-tinta-2">{m.observacion}</span>}
                </span>
                {!m.anulado && escribe && (
                  <Boton
                    deshabilitado={anular.isPending}
                    onClick={() => {
                      if (confirm(`¿Anular la medición de ${num(m.litros)} litros?`)) {
                        anular.mutate(m.id)
                      }
                    }}
                  >
                    Anular
                  </Boton>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/**
 * Los tambos que entregan de vez en cuando se marcan, no se separan: son un tambo como
 * cualquier otro, con su número y su liquidación. Pero antes de pagar un mes que no se
 * esperaba conviene ver de un saque cuál no es de los de todos los días.
 */
const Excepcional = () => (
  <span className="rounded bg-atencion/15 px-1.5 py-0.5 text-[11px] font-semibold text-atencion">
    excepcional
  </span>
)

const COLUMNAS_TAMBO: Columna<FilaTambo>[] = [
  {
    titulo: 'Tambo',
    celda: (r) => (
      <span className="flex flex-wrap items-baseline gap-1.5">
        {r.nombre ? `${r.tambo} · ${r.nombre}` : String(r.tambo)}
        {r.ocasional && <Excepcional />}
      </span>
    ),
  },
  { titulo: 'Entregas', num: true, celda: (r) => num(r.entregas) },
  { titulo: 'Litros', num: true, celda: (r) => num(r.litros) },
  { titulo: 'Promedio', num: true, celda: (r) => num(Math.round(r.litros / r.entregas)) },
  { titulo: 'Temp. prom.', num: true, celda: (r) => grados(r.temp_promedio) },
  {
    // La máxima es la que importa para calidad: un promedio tibio esconde un pico.
    titulo: 'Temp. máx.',
    num: true,
    celda: (r) => (
      <span className={(r.temp_maxima ?? 0) > TEMP_ALTA ? 'font-bold text-alerta' : ''}>
        {grados(r.temp_maxima)}
      </span>
    ),
  },
  {
    // Igual que con la temperatura, acá importa el pico y no el promedio: un tambo que
    // entrega bien casi siempre y manda una cortada queda igual que uno mediocre
    // constante si sólo se mira el promedio.
    titulo: 'Acidez máx.',
    num: true,
    celda: (r) => (
      <span className={(r.acidez_maxima ?? 0) > ACIDEZ_ALTA ? 'font-bold text-alerta' : ''}>
        {dornic(r.acidez_maxima)}
      </span>
    ),
  },
  { titulo: 'Última entrega', celda: (r) => fechaCorta(r.ultima) },
]

/**
 * Las columnas del detalle se arman con la mutación adentro, igual que en Consulta: la
 * de anular necesita el hook, que sólo existe dentro del componente.
 */
const columnasDetalle = (
  anular: ReturnType<typeof useAnularEntrega>,
  escribe: boolean,
): Columna<EntregaLeche>[] => [
  { titulo: 'Fecha', celda: (r) => new Date(r.fecha_hora).toLocaleDateString('es-AR') },
  { titulo: 'Hora', celda: (r) => hhmm(r.fecha_hora) },
  {
    titulo: 'Tambo',
    celda: (r) => (
      <span className="flex flex-wrap items-baseline gap-1.5">
        {String(r.tambo)}
        {r.ocasional && <Excepcional />}
      </span>
    ),
  },
  { titulo: 'Litros', num: true, celda: (r) => num(r.litros) },
  {
    titulo: 'Temp.',
    num: true,
    celda: (r) => (
      <span className={(r.temperatura ?? 0) > TEMP_ALTA ? 'font-bold text-alerta' : ''}>
        {grados(r.temperatura)}
      </span>
    ),
  },
  {
    titulo: 'Acidez',
    num: true,
    celda: (r) => (
      <span className={(r.acidez ?? 0) > ACIDEZ_ALTA ? 'font-bold text-alerta' : ''}>
        {dornic(r.acidez)}
      </span>
    ),
  },
  { titulo: 'Operario', celda: (r) => r.operario },
  {
    // La observación es lo primero que hay que ver antes de liquidarle al tambo: una
    // entrega cortada no se paga igual. Por eso el motivo va resaltado y no como texto
    // suelto — en una tabla de 40 filas, gris entre gris no lo ve nadie.
    titulo: 'Observación',
    celda: (r) =>
      r.motivo || r.observacion ? (
        <span className="flex flex-wrap items-baseline gap-1.5">
          {r.motivo && (
            <span className="rounded bg-alerta/15 px-1.5 py-0.5 text-[12px] font-semibold text-alerta">
              {r.motivo}
            </span>
          )}
          {r.observacion && <span className="text-[13px] text-tinta-2">{r.observacion}</span>}
        </span>
      ) : (
        <span className="text-tinta-suave">—</span>
      ),
  },
  {
    titulo: '',
    // print:hidden porque esta pantalla se imprime para liquidarle al tambo, y una
    // columna de botones en el papel es ruido.
    celda: (r) =>
      !escribe ? null : (
      <span className="print:hidden">
        <Boton
          deshabilitado={anular.isPending}
          onClick={() => {
            // El diálogo dice el tambo y los litros, no sólo "¿confirma?": es lo único
            // que distingue una entrega de la de al lado, y anular la equivocada saldría
            // más caro que el error original.
            const q = `¿Anular la entrega del tambo ${r.tambo}, ${num(r.litros)} litros de las ${hhmm(r.fecha_hora)}?`
            if (confirm(q)) anular.mutate(r.id)
          }}
        >
          Anular
        </Boton>
      </span>
      ),
  },
]
