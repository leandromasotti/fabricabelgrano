import { useState } from 'react'
import { useAnularYogur, useYogur } from '../api/cliente'
import { useSesion } from '../api/sesion'
import { fechaCorta, hhmm, hoy, num } from '../ui/formato'
import { Boton, Kpi, Panel, Tabla, Tag, Vacio, type Columna } from '../ui/primitivos'
import type { RegistroYogur } from '../api/tipos'

/**
 * Lo que se cargó en la sala de yogur, por día, y la forma de anular lo que salió mal.
 *
 * Es el equivalente de "Consulta de lechería" y existe por el mismo motivo: fuera de los
 * 60 s de la tablet, una carga mal hecha no se podía arreglar desde ningún lado. El
 * endpoint de anular estaba desde el principio; lo que faltaba era una pantalla.
 *
 * VA POR DÍA Y NO POR RANGO, al revés que lechería. Allá el listado está paginado en el
 * servidor porque son cientos de pallets; acá /api/yogur devuelve el día entero de una
 * vez, y el día es lo que alcanza para lo que se viene a hacer: encontrar la carga que
 * alguien acaba de avisar que está mal.
 */
export function ConsultaYogur() {
  const [fecha, setFecha] = useState(hoy)
  const { data, isPending, isError, isFetching } = useYogur(fecha)
  const anular = useAnularYogur()
  // SIN PERMISO PARA ESCRIBIR, EL BOTÓN DE ANULAR NO APARECE. No se muestra apagado: un
  // botón gris invita a preguntar por qué, y la respuesta ya la dio el menú. La columna
  // queda igual, porque la marca "anulado" de las filas anuladas también le sirve a quien
  // sólo viene a mirar.
  //
  // Esto ESCONDE, no protege: quien llegue igual a la dirección de anular se lleva un 403
  // del servidor, que es el que decide de verdad (server/permisos.js).
  const { escribe } = useSesion()

  // Las tres formas NO se suman entre sí: un pallet son 70 cajas contadas, un bin es un
  // recipiente de ~500 sachets que alguien mira, y una caja de potes son 24 potes. Lo
  // único comparable son los sachets y los kilos, y por eso son los que van primero.
  const columnas: Columna<RegistroYogur>[] = [
    { titulo: 'Hora', celda: (r) => <span className="cifras">{hhmm(r.fecha_hora)}</span> },
    { titulo: 'Marca', celda: (r) => r.marca },
    { titulo: 'Sabor', celda: (r) => r.producto },
    { titulo: 'Formato', celda: (r) => r.envase ?? (r.presentacion === 'caja' ? 'Cajas' : '—') },
    {
      titulo: 'Cómo salió',
      // Sólo se marca lo que NO fue completo. Ponerlo en todas las filas convierte en
      // ruido justo lo que hay que poder distinguir de un vistazo.
      celda: (r) => <ComoSalio r={r} />,
    },
    {
      titulo: 'Unidades',
      num: true,
      // El "≈" es sólo del bin: sus sachets se estiman, los del pallet se cuentan.
      celda: (r) => (
        <span>
          {esBin(r) && '≈ '}
          {num(r.unidades)}
        </span>
      ),
    },
    { titulo: 'Kilos', num: true, celda: (r) => (r.kilos == null ? '—' : num(Math.round(r.kilos))) },
    { titulo: 'Motivo', celda: (r) => r.motivo ?? <span className="text-tinta-suave">—</span> },
    { titulo: 'Operario', celda: (r) => r.operario },
    { titulo: '', celda: (r) => (r.origen === 'offline' ? <Tag>offline</Tag> : null) },
    {
      titulo: '',
      celda: (r) =>
        r.anulado ? (
          <span className="text-[12px] text-tinta-suave">anulado</span>
        ) : !escribe ? null : (
          <Boton
            onClick={() => {
              // El cartel nombra la carga: lo que hay que confirmar no es la intención,
              // es CUÁL de las filas de la lista.
              const que = `${r.producto} de las ${hhmm(r.fecha_hora)}`
              if (confirm(`¿Anular la carga de ${que}?`)) anular.mutate(r.id)
            }}
          >
            Anular
          </Boton>
        ),
    },
  ]

  const vivos = data?.registros.filter((r) => !r.anulado).length ?? 0
  const anulados = (data?.registros.length ?? 0) - vivos

  return (
    <>
      <header className="mb-5">
        <h1 className="text-[23px] font-semibold">Producción · Yogures</h1>
        <p className="text-[14px] text-tinta-2">
          {fechaCorta(fecha)}
          {isFetching && data && <span className="ml-2 text-tinta-suave">actualizando…</span>}
        </p>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-2.5 rounded-xl border border-borde bg-superficie px-3.5 py-3">
        <label className="text-[13px] text-tinta-2" htmlFor="fecha">
          Día
        </label>
        <input
          id="fecha"
          type="date"
          value={fecha}
          max={hoy()}
          onChange={(e) => setFecha(e.target.value)}
          className="rounded-md border border-eje bg-superficie px-2.5 py-1.5 text-[14px] text-tinta"
        />
        <Boton onClick={() => setFecha(hoy())} activo={fecha === hoy()}>
          Hoy
        </Boton>
      </div>

      {isPending && <Vacio>Cargando…</Vacio>}
      {isError && <Vacio>No se pudieron cargar las cargas de yogur.</Vacio>}

      {data && (
        <div className="flex flex-col gap-5">
          {/* Los sachets primero: es lo único que compara las tres formas entre sí. */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi
              valor={`${data.bins ? '≈ ' : ''}${num(data.unidades)}`}
              titulo="Unidades"
              {...(data.bins ? { nota: 'lo del bin es estimado' } : {})}
            />
            <Kpi valor={num(data.pallets)} titulo="Pallets" />
            {data.bins > 0 && <Kpi valor={num(data.bins)} titulo="Bins" />}
            {data.cajas > 0 && <Kpi valor={num(data.cajas)} titulo="Cajas de potes" />}
            {data.kilos > 0 && <Kpi valor={num(Math.round(data.kilos))} titulo="Kilos" />}
          </div>

          <Panel
            titulo="Cargas del día"
            nota={
              data.registros.length
                ? `${num(vivos)} en el día` + (anulados ? ` · ${num(anulados)} anuladas` : '')
                : 'Sin cargas este día'
            }
          >
            <Tabla
              columnas={columnas}
              filas={data.registros}
              claveDe={(r) => r.id}
              sinDatos="Sin cargas este día."
            />
            {anular.isError && (
              <p className="mt-2 text-[13px] text-alerta">{anular.error.message}</p>
            )}
          </Panel>
        </div>
      )}
    </>
  )
}

/** El bin es el formato de UN solo bulto: no hace falta un flag para reconocerlo. */
const esBin = (r: RegistroYogur) =>
  r.presentacion !== 'caja' && (r.envase_id == null || r.bultos_por_pallet === 1)

/**
 * En qué salió esta carga, y si salió como el formato dice. Las tres formas se leen
 * distinto porque se miden distinto: las cajas de un pallet se cuentan, el contenido de
 * un bin se estima, y los potes se cuentan al final de la producción.
 */
function ComoSalio({ r }: { r: RegistroYogur }) {
  if (r.presentacion === 'caja') {
    return <span className="text-tinta-2">{num(r.cajas ?? 0)} cajas</span>
  }
  if (esBin(r)) {
    const lleno = (r.llenado ?? 100) === 100
    return (
      <span className={lleno ? 'text-tinta-2' : 'font-semibold text-atencion'}>
        {lleno ? 'Bin lleno' : `Bin al ${r.llenado}%`}
      </span>
    )
  }
  const cajasCompletas = r.bultos === r.bultos_por_pallet
  const comoElFormato = cajasCompletas && r.unidades_por_bulto === r.unidades_formato
  return (
    <span className={comoElFormato ? 'text-tinta-2' : 'font-semibold text-atencion'}>
      {cajasCompletas ? `${num(r.bultos ?? 0)} cajas` : `${num(r.bultos ?? 0)} de ${num(r.bultos_por_pallet ?? 0)} cajas`}
      {r.unidades_por_bulto !== r.unidades_formato && ` · ${num(r.unidades_por_bulto ?? 0)} c/u`}
      {!comoElFormato && ' · incompleto'}
    </span>
  )
}
