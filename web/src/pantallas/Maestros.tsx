import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import {
  useCrearMaestro,
  useEditarMaestro,
  useMaestros,
  useVisibilidadMaestro,
  useBorrarMaestro,
} from '../api/cliente'
import { num } from '../ui/formato'
import { useAviso } from '../ui/campos'
import { Boton, Panel, Vacio } from '../ui/primitivos'
import type {
  ClienteMaestro,
  MarcaMaestro,
  OperarioMaestro,
  ProductoMaestro,
  QuesoMaestro,
  TamboMaestro,
  TipoMaestro,
} from '../api/tipos'

/**
 * Alta y baja de los datos maestros.
 *
 * Hasta ahora agregar un operario o un cliente necesitaba un desarrollador con una
 * terminal abierta. Eso convierte en un pedido por chat lo que debería ser un minuto de
 * la persona que sabe cómo se llama su gente, y garantiza que el sistema arranque con
 * "Operario 1" en la pantalla de lechería.
 *
 * Nada se borra: se da de baja. Un operario que ya registró producción tiene que seguir
 * existiendo para que su nombre aparezca en el historial.
 */
export function Maestros() {
  const { data, isPending, isError } = useMaestros()

  if (isPending) return <Vacio>Cargando…</Vacio>
  if (isError) return <Vacio>No se pudieron cargar los datos maestros.</Vacio>

  return (
    <>
      <header className="mb-5">
        <h1 className="text-[23px] font-semibold">Datos maestros</h1>
        <p className="text-[14px] text-tinta-2">
          Quién trabaja en cada sector, a quién se le vende, qué tambos entregan, qué
          marcas, quesos y productos se hacen, y por qué puede quedar observada una
          entrega. Nada se borra: dar de baja lo saca de las pantallas, no del historial.
        </p>
      </header>

      <div className="flex flex-col gap-5">
        <Operarios operarios={data.operarios} sectores={data.sectores} />
        <Clientes clientes={data.clientes} />
        <Tambos tambos={data.tambos} />
        <Marcas marcas={data.marcas} />
        <Quesos quesos={data.tipos_queso} />
        <Productos productos={data.productos} marcas={data.marcas} />
        <MotivosRecepcion motivos={data.motivos_recepcion} />
      </div>
    </>
  )
}

// ---------------------------------------------------------------- piezas comunes

function Entrada({
  valor,
  alCambiar,
  etiqueta,
  ancho = 'flex-1',
  tipo = 'text',
  placeholder,
}: {
  valor: string
  alCambiar: (v: string) => void
  etiqueta: string
  ancho?: string
  tipo?: 'text' | 'number'
  placeholder?: string
}) {
  return (
    <input
      type={tipo}
      value={valor}
      aria-label={etiqueta}
      placeholder={placeholder ?? ''}
      onChange={(e) => alCambiar(e.target.value)}
      className={`${ancho} min-w-0 rounded-md border border-eje bg-superficie px-2.5 py-1.5 text-[14px] text-tinta ${
        tipo === 'number' ? 'text-right tabular-nums' : ''
      }`}
    />
  )
}

/**
 * Una lista corta y cerrada. Es un <select> y no botones porque son atributos de una
 * fila entre veinte: tres botones por fila serían sesenta cosas apretables compitiendo
 * con los nombres, que es lo que se vino a leer.
 */
function Elegir({
  valor,
  alCambiar,
  etiqueta,
  opciones,
}: {
  valor: string
  alCambiar: (v: string) => void
  etiqueta: string
  opciones: { clave: string; nombre: string }[]
}) {
  return (
    <select
      value={valor}
      aria-label={etiqueta}
      onChange={(e) => alCambiar(e.target.value)}
      className="min-w-0 rounded-md border border-eje bg-superficie px-2 py-1.5 text-[13px] text-tinta"
    >
      {opciones.map((o) => (
        <option key={o.clave} value={o.clave}>
          {o.nombre}
        </option>
      ))}
    </select>
  )
}

/** Lo que toda fila comparte: el interruptor, la cuenta de uso y el botón de guardar. */
function Fila({
  tipo,
  id,
  activo,
  usos,
  borrable,
  que,
  sustantivo,
  estado,
  puedeGuardar,
  alGuardar,
  children,
}: {
  tipo: TipoMaestro
  id: number
  activo: boolean
  usos: number
  /** Si nunca se usó y por lo tanto se puede borrar. Lo decide el servidor. */
  borrable: boolean
  /** Cómo nombrarlo en el cartel de confirmación: lo único que se lee antes de borrar. */
  que: string
  sustantivo: string
  /** Reemplaza el tilde "en uso". Para cuando dar de baja no es la única opción. */
  estado?: ReactNode
  puedeGuardar: boolean
  alGuardar: (editar: ReturnType<typeof useEditarMaestro>, avisar: (s: string) => void) => void
  children: ReactNode
}) {
  const editar = useEditarMaestro()
  const visibilidad = useVisibilidadMaestro()
  const borrar = useBorrarMaestro()
  const [aviso, setAviso] = useAviso(2500)

  return (
    <li
      className={`flex flex-wrap items-center gap-2 border-b border-borde/60 py-2 last:border-0 ${
        activo ? '' : 'opacity-55'
      }`}
    >
      {children}

      {estado ?? (
        <label className="flex items-center gap-1.5 text-[12.5px] whitespace-nowrap text-tinta-2">
          <input
            type="checkbox"
            checked={activo}
            disabled={visibilidad.isPending}
            onChange={(e) => visibilidad.mutate({ tipo, id, activo: e.target.checked })}
          />
          {activo ? 'en uso' : 'de baja'}
        </label>
      )}

      {/* La cuenta de uso no es decorativa: es lo que hay que mirar antes de renombrar.
          Cambiarle el nombre a alguien con 400 registros reescribe cómo se lee todo ese
          historial. Con 0, es un placeholder y no hay nada que perder. */}
      <span className="cifras w-24 text-right text-[12.5px] whitespace-nowrap text-tinta-suave">
        {/* El singular se saca quitando la s final. Alcanza para los cinco sustantivos
            que usa esta pantalla —registros, entregas, pedidos, tinas, pallets— y es un
            no-op en cualquier palabra que no termine en s, así que agregar otro no lo
            rompe. "1 tinas" es chico, pero es lo que distingue una pantalla terminada de
            una que se armó con lo que había. */}
        {usos
          ? `${num(usos)} ${usos === 1 ? sustantivo.replace(/s$/, '') : sustantivo}`
          : 'sin uso'}
      </span>

      {/* Deshabilitado mientras no haya nada que guardar, en vez de un cartel de "sin
          cambios" repetido en cada fila: con veinte operarios en pantalla, eso es veinte
          veces la misma frase compitiendo con los datos. */}
      <Boton
        onClick={() => alGuardar(editar, setAviso)}
        deshabilitado={!puedeGuardar || editar.isPending}
      >
        {editar.isPending ? 'Guardando…' : 'Guardar'}
      </Boton>
      {/* BORRAR SÓLO APARECE EN LO QUE NUNCA SE USÓ. No está deshabilitado ni tachado en
          el resto: directamente no está. Un botón gris invita a preguntarse qué hace
          falta para que se encienda, y acá la respuesta sería "borrar la producción de
          seis meses", que no es algo que haya que insinuar. Lo que sí se puede hacer con
          una fila usada —darla de baja— ya está a la izquierda.

          El cartel nombra la cosa en vez de preguntar "¿estás seguro?": lo que hay que
          confirmar no es la intención, es CUÁL de las veinte filas de la lista. */}
      {borrable && (
        <Boton
          onClick={() => {
            if (confirm(`¿Borrar ${que}? Nunca se usó, así que no hay historial que perder.`)) {
              borrar.mutate({ tipo, id })
            }
          }}
          deshabilitado={borrar.isPending}
        >
          {borrar.isPending ? 'Borrando…' : 'Borrar'}
        </Boton>
      )}
      {aviso && <span className="text-[12px] text-bien">{aviso}</span>}
      {(editar.isError || visibilidad.isError || borrar.isError) && (
        <span className="text-[12px] text-alerta">
          {(editar.error ?? visibilidad.error ?? borrar.error)?.message}
        </span>
      )}
    </li>
  )
}

/** Formulario de alta, plegado hasta que alguien lo abre. */
function Alta({
  titulo,
  children,
  alCrear,
  puedeCrear,
  crear,
}: {
  titulo: string
  children: ReactNode
  alCrear: () => void
  puedeCrear: boolean
  crear: ReturnType<typeof useCrearMaestro>
}) {
  const [abierto, setAbierto] = useState(false)

  if (!abierto) {
    return (
      <div className="pt-2">
        <Boton onClick={() => setAbierto(true)} variante="primario">
          + {titulo}
        </Boton>
      </div>
    )
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-borde bg-plano px-3 py-2.5">
      {children}
      <button
        type="button"
        disabled={!puedeCrear || crear.isPending}
        onClick={alCrear}
        className="cursor-pointer rounded-md border border-serie-1 bg-serie-1 px-3 py-1.5 text-[13px] font-semibold text-white disabled:opacity-40"
      >
        {crear.isPending ? 'Agregando…' : 'Agregar'}
      </button>
      <Boton onClick={() => setAbierto(false)}>Cancelar</Boton>
      {crear.isError && <span className="text-[12.5px] text-alerta">{crear.error.message}</span>}
    </div>
  )
}

// ---------------------------------------------------------------- operarios

function Operarios({
  operarios,
  sectores,
}: {
  operarios: OperarioMaestro[]
  sectores: { clave: string; nombre: string }[]
}) {
  return (
    <Panel
      titulo="Operarios"
      nota="Son los nombres que el operario toca en la tablet de su sector. Cada sector tiene los suyos."
    >
      <div className="flex flex-col gap-5">
        {sectores.map((s) => (
          <SectorOperarios
            key={s.clave}
            sector={s}
            // El mismo nombre en dos sectores son dos personas distintas, y el sistema
            // lo permite a propósito: puede haber un Juan en lechería y otro en quesería.
            operarios={operarios.filter((o) => o.sector === s.clave)}
          />
        ))}
      </div>
    </Panel>
  )
}

function SectorOperarios({
  sector,
  operarios,
}: {
  sector: { clave: string; nombre: string }
  operarios: OperarioMaestro[]
}) {
  const crear = useCrearMaestro()
  const [nuevo, setNuevo] = useState('')

  return (
    <section>
      <h3 className="mb-1 text-[12px] font-bold tracking-wide text-tinta-suave uppercase">
        {sector.nombre}
        <span className="ml-1.5 font-normal">
          ({operarios.filter((o) => o.activo).length})
        </span>
      </h3>

      {operarios.length ? (
        <ul className="flex flex-col">
          {operarios.map((o) => (
            <FilaOperario key={o.id} operario={o} />
          ))}
        </ul>
      ) : (
        <p className="py-2 text-[13px] text-tinta-suave">Nadie cargado todavía.</p>
      )}

      <Alta
        titulo={`Agregar a ${sector.nombre}`}
        crear={crear}
        puedeCrear={nuevo.trim().length > 0}
        alCrear={() =>
          crear.mutate(
            { tipo: 'operarios', datos: { nombre: nuevo.trim(), sector: sector.clave } },
            { onSuccess: () => setNuevo('') },
          )
        }
      >
        <Entrada
          valor={nuevo}
          alCambiar={setNuevo}
          etiqueta={`Nombre del operario de ${sector.nombre}`}
          placeholder="Nombre y apellido"
          ancho="w-64"
        />
      </Alta>
    </section>
  )
}

function FilaOperario({ operario: o }: { operario: OperarioMaestro }) {
  const [nombre, setNombre] = useState(o.nombre)
  const cambio = nombre.trim() !== o.nombre && nombre.trim().length > 0

  return (
    <Fila
      tipo="operarios"
      id={o.id}
      activo={Boolean(o.activo)}
      usos={o.usos}
      borrable={o.borrable}
      que={o.nombre}
      sustantivo="registros"
      puedeGuardar={cambio}
      alGuardar={(editar, avisar) =>
        cambio &&
        editar.mutate(
          { tipo: 'operarios', id: o.id, datos: { nombre: nombre.trim() } },
          { onSuccess: () => avisar('guardado') },
        )
      }
    >
      <Entrada valor={nombre} alCambiar={setNombre} etiqueta={`Nombre de ${o.nombre}`} ancho="w-64" />
    </Fila>
  )
}

// ---------------------------------------------------------------- clientes

function Clientes({ clientes }: { clientes: ClienteMaestro[] }) {
  const crear = useCrearMaestro()
  const [nuevo, setNuevo] = useState('')

  return (
    <Panel titulo="Clientes" nota="A quién se le arman pedidos">
      <ul className="flex flex-col">
        {clientes.map((c) => (
          <FilaCliente key={c.id} cliente={c} />
        ))}
      </ul>
      <Alta
        titulo="Agregar cliente"
        crear={crear}
        puedeCrear={nuevo.trim().length > 0}
        alCrear={() =>
          crear.mutate(
            { tipo: 'clientes', datos: { nombre: nuevo.trim() } },
            { onSuccess: () => setNuevo('') },
          )
        }
      >
        <Entrada valor={nuevo} alCambiar={setNuevo} etiqueta="Nombre del cliente" placeholder="Nombre" ancho="w-72" />
      </Alta>
    </Panel>
  )
}

// ---------------------------------------------------------------- motivos de recepción

/**
 * Por qué puede quedar observada una entrega de leche cruda.
 *
 * Son los botones que ve el operario de recepción, así que el orden y la brevedad
 * importan: el que más pasa arriba, y nombres que entren en un botón.
 */
function MotivosRecepcion({ motivos }: { motivos: ClienteMaestro[] }) {
  const crear = useCrearMaestro()
  const [nuevo, setNuevo] = useState('')

  return (
    <Panel
      titulo="Motivos de observación"
      nota="Por qué puede quedar observada una entrega de leche cruda. Son los botones de la tablet de recepción"
    >
      <ul className="flex flex-col">
        {motivos.map((m) => (
          <FilaMotivo key={m.id} motivo={m} />
        ))}
      </ul>
      <Alta
        titulo="Agregar motivo"
        crear={crear}
        puedeCrear={nuevo.trim().length > 0}
        alCrear={() =>
          crear.mutate(
            { tipo: 'motivos_recepcion', datos: { nombre: nuevo.trim() } },
            { onSuccess: () => setNuevo('') },
          )
        }
      >
        <Entrada
          valor={nuevo}
          alCambiar={setNuevo}
          etiqueta="Nombre del motivo"
          placeholder="Cortada"
          ancho="w-72"
        />
      </Alta>
    </Panel>
  )
}

function FilaMotivo({ motivo: m }: { motivo: ClienteMaestro }) {
  const [nombre, setNombre] = useState(m.nombre)
  const cambio = nombre.trim() !== m.nombre && nombre.trim().length > 0

  return (
    <Fila
      tipo="motivos_recepcion"
      id={m.id}
      activo={Boolean(m.activo)}
      usos={m.usos}
      borrable={m.borrable}
      que={m.nombre}
      sustantivo="entregas"
      puedeGuardar={cambio}
      alGuardar={(editar, avisar) =>
        cambio &&
        editar.mutate(
          { tipo: 'motivos_recepcion', id: m.id, datos: { nombre: nombre.trim() } },
          { onSuccess: () => avisar('guardado') },
        )
      }
    >
      <Entrada valor={nombre} alCambiar={setNombre} etiqueta={`Nombre de ${m.nombre}`} ancho="w-72" />
    </Fila>
  )
}

function FilaCliente({ cliente: c }: { cliente: ClienteMaestro }) {
  const [nombre, setNombre] = useState(c.nombre)
  const cambio = nombre.trim() !== c.nombre && nombre.trim().length > 0

  return (
    <Fila
      tipo="clientes"
      id={c.id}
      activo={Boolean(c.activo)}
      usos={c.usos}
      borrable={c.borrable}
      que={c.nombre}
      sustantivo="pedidos"
      puedeGuardar={cambio}
      alGuardar={(editar, avisar) =>
        cambio &&
        editar.mutate(
          { tipo: 'clientes', id: c.id, datos: { nombre: nombre.trim() } },
          { onSuccess: () => avisar('guardado') },
        )
      }
    >
      <Entrada valor={nombre} alCambiar={setNombre} etiqueta={`Nombre de ${c.nombre}`} ancho="w-72" />
    </Fila>
  )
}

// ---------------------------------------------------------------- tambos

/*
 * Un tambo está en uno de tres estados, y son excluyentes. Como dos tildes sueltos
 * —"en uso" y "entrega de vez en cuando"— se leen mal: no se ve que son un solo
 * atributo, y "dar de baja" queda escondido detrás de destildar algo que dice "en uso".
 * Nombrados los tres, no hay nada que deducir.
 */
const ESTADOS = [
  { clave: 'diario', nombre: 'Todos los días', ayuda: 'Va en la planilla, y si falta se pone en rojo' },
  { clave: 'otros', nombre: 'De vez en cuando', ayuda: 'No ensucia la planilla: se elige desde “Otros tambos”' },
  { clave: 'baja', nombre: 'De baja', ayuda: 'Ya no entrega: no aparece en ninguna pantalla' },
] as const

type Estado = (typeof ESTADOS)[number]['clave']
const estadoDe = (t: TamboMaestro): Estado => (!t.activo ? 'baja' : t.ocasional ? 'otros' : 'diario')


function Tambos({ tambos }: { tambos: TamboMaestro[] }) {
  const crear = useCrearMaestro()
  const [numero, setNumero] = useState('')
  const [nombre, setNombre] = useState('')
  /*
   * Un tambo nuevo arranca EXCEPCIONAL. La lista de los que entregan todos los días ya
   * está cargada, así que el que se da de alta hoy es, por definición, uno que apareció.
   * Si después entra en la rutina se destilda y pasa a la planilla diaria.
   */
  const [ocasional, setOcasional] = useState(true)

  return (
    <Panel
      titulo="Tambos"
      nota="El número es la clave con la que llegan: el remito del caudalímetro dice “tambo 14”, no un nombre. Los habituales van en la planilla diaria; los excepcionales, en “Otros tambos”"
    >
      <ul className="flex flex-col">
        {tambos.map((t) => (
          <FilaTambo key={t.id} tambo={t} />
        ))}
      </ul>
      <Alta
        titulo="Agregar tambo"
        crear={crear}
        puedeCrear={Number(numero) >= 1}
        alCrear={() =>
          crear.mutate(
            { tipo: 'tambos', datos: { numero: Number(numero), nombre: nombre.trim(), ocasional } },
            {
              onSuccess: () => {
                setNumero('')
                setNombre('')
                setOcasional(true)
              },
            },
          )
        }
      >
        <Entrada valor={numero} alCambiar={setNumero} etiqueta="Número de tambo" tipo="number" ancho="w-24" placeholder="14" />
        <Entrada valor={nombre} alCambiar={setNombre} etiqueta="Nombre del tambo" ancho="w-64" placeholder="Nombre (opcional)" />
        {/* Los mismos dos nombres que en las filas de arriba. "De baja" no está: nadie
            da de alta un tambo para dejarlo apagado. */}
        <span className="flex flex-wrap items-center gap-3">
          {ESTADOS.filter((e) => e.clave !== 'baja').map((e) => (
            <label
              key={e.clave}
              title={e.ayuda}
              className="flex items-center gap-1.5 text-[12.5px] whitespace-nowrap text-tinta-2"
            >
              <input
                type="radio"
                name="estado-tambo-nuevo"
                checked={ocasional === (e.clave === 'otros')}
                onChange={() => setOcasional(e.clave === 'otros')}
              />
              {e.nombre}
            </label>
          ))}
        </span>
      </Alta>
    </Panel>
  )
}

function FilaTambo({ tambo: t }: { tambo: TamboMaestro }) {
  const [numero, setNumero] = useState(String(t.numero))
  const [nombre, setNombre] = useState(t.nombre ?? '')
  const editar = useEditarMaestro()
  const visibilidad = useVisibilidadMaestro()
  const cambio =
    (Number(numero) !== t.numero || nombre.trim() !== (t.nombre ?? '')) && Number(numero) >= 1

  const actual = estadoDe(t)
  const trabajando = editar.isPending || visibilidad.isPending

  const ponerEstado = (destino: Estado) => {
    if (destino === actual || trabajando) return
    if (destino === 'baja') return visibilidad.mutate({ tipo: 'tambos', id: t.id, activo: false })
    // Los datos van con lo que está GUARDADO, no con lo que haya en los campos: cambiar
    // el estado no tiene que confirmar de paso un nombre a medio escribir.
    editar.mutate({
      tipo: 'tambos',
      id: t.id,
      datos: { numero: t.numero, nombre: t.nombre ?? '', ocasional: destino === 'otros' },
    })
    if (!t.activo) visibilidad.mutate({ tipo: 'tambos', id: t.id, activo: true })
  }

  return (
    <Fila
      tipo="tambos"
      id={t.id}
      activo={Boolean(t.activo)}
      usos={t.usos}
      borrable={t.borrable}
      que={`tambo ${t.numero}`}
      sustantivo="entregas"
      estado={
        <span className="flex flex-wrap items-center gap-3">
          {ESTADOS.map((e) => (
            <label
              key={e.clave}
              title={e.ayuda}
              className="flex items-center gap-1.5 text-[12.5px] whitespace-nowrap text-tinta-2"
            >
              <input
                type="radio"
                name={`estado-tambo-${t.id}`}
                checked={actual === e.clave}
                disabled={trabajando}
                onChange={() => ponerEstado(e.clave)}
              />
              {e.nombre}
            </label>
          ))}
        </span>
      }
      puedeGuardar={cambio}
      alGuardar={(editar, avisar) =>
        cambio &&
        editar.mutate(
          {
            tipo: 'tambos',
            id: t.id,
            datos: { numero: Number(numero), nombre: nombre.trim(), ocasional: Boolean(t.ocasional) },
          },
          { onSuccess: () => avisar('guardado') },
        )
      }
    >
      <Entrada valor={numero} alCambiar={setNumero} etiqueta={`Número del tambo ${t.numero}`} tipo="number" ancho="w-24" />
      <Entrada
        valor={nombre}
        alCambiar={setNombre}
        etiqueta={`Nombre del tambo ${t.numero}`}
        ancho="w-64"
        placeholder="Sin nombre"
      />
    </Fila>
  )
}

// ---------------------------------------------------------------- marcas

const FAMILIAS = [
  { clave: 'leche', nombre: 'Leche' },
  { clave: 'yogur', nombre: 'Yogur' },
]

function Marcas({ marcas }: { marcas: MarcaMaestro[] }) {
  const crear = useCrearMaestro()
  const [nombre, setNombre] = useState('')
  const [familias, setFamilias] = useState<string[]>(['leche'])
  const [propia, setPropia] = useState(false)

  return (
    <Panel
      titulo="Marcas"
      nota="Las familias deciden dónde aparece cada marca: el yogur se produce en dos marcas, no en las tres"
    >
      <ul className="flex flex-col">
        {marcas.map((m) => (
          <FilaMarca key={m.id} marca={m} />
        ))}
      </ul>
      <Alta
        titulo="Agregar marca"
        crear={crear}
        puedeCrear={nombre.trim().length > 0 && familias.length > 0}
        alCrear={() =>
          crear.mutate(
            { tipo: 'marcas', datos: { nombre: nombre.trim(), es_propia: propia, familias } },
            {
              onSuccess: () => {
                setNombre('')
                setFamilias(['leche'])
                setPropia(false)
              },
            },
          )
        }
      >
        <Entrada valor={nombre} alCambiar={setNombre} etiqueta="Nombre de la marca" ancho="w-56" placeholder="Nombre" />
        <Familias valor={familias} alCambiar={setFamilias} nombre="nueva" />
        <label className="flex items-center gap-1.5 text-[12.5px] text-tinta-2">
          <input type="checkbox" checked={propia} onChange={(e) => setPropia(e.target.checked)} />
          propia
        </label>
      </Alta>
    </Panel>
  )
}

function Familias({
  valor,
  alCambiar,
  nombre,
}: {
  valor: string[]
  alCambiar: (v: string[]) => void
  nombre: string
}) {
  return (
    <span className="flex items-center gap-3">
      {FAMILIAS.map((f) => (
        <label key={f.clave} className="flex items-center gap-1.5 text-[12.5px] text-tinta-2">
          <input
            type="checkbox"
            checked={valor.includes(f.clave)}
            aria-label={`${f.nombre} en ${nombre}`}
            onChange={(e) =>
              alCambiar(
                e.target.checked
                  ? [...valor, f.clave]
                  : valor.filter((x) => x !== f.clave),
              )
            }
          />
          {f.nombre}
        </label>
      ))}
    </span>
  )
}

function FilaMarca({ marca: m }: { marca: MarcaMaestro }) {
  const [nombre, setNombre] = useState(m.nombre)
  const [familias, setFamilias] = useState<string[]>(m.familias)
  const [propia, setPropia] = useState(Boolean(m.es_propia))

  const igualFamilias =
    familias.length === m.familias.length && familias.every((f) => m.familias.includes(f))
  const cambio =
    (nombre.trim() !== m.nombre || !igualFamilias || propia !== Boolean(m.es_propia)) &&
    nombre.trim().length > 0 &&
    familias.length > 0

  return (
    <Fila
      tipo="marcas"
      id={m.id}
      activo={Boolean(m.activo)}
      usos={m.usos}
      borrable={m.borrable}
      que={m.nombre}
      sustantivo="registros"
      puedeGuardar={cambio}
      alGuardar={(editar, avisar) =>
        cambio &&
        editar.mutate(
          {
            tipo: 'marcas',
            id: m.id,
            datos: { nombre: nombre.trim(), es_propia: propia, familias },
          },
          { onSuccess: () => avisar('guardado') },
        )
      }
    >
      <Entrada valor={nombre} alCambiar={setNombre} etiqueta={`Nombre de ${m.nombre}`} ancho="w-56" />
      <Familias valor={familias} alCambiar={setFamilias} nombre={m.nombre} />
      <label className="flex items-center gap-1.5 text-[12.5px] text-tinta-2">
        <input type="checkbox" checked={propia} onChange={(e) => setPropia(e.target.checked)} />
        propia
      </label>
    </Fila>
  )
}

// ---------------------------------------------------------------- quesos

/**
 * La receta en pantalla: texto vacío = “todavía no se sabe”, no cero.
 *
 * La distinción es todo el punto. Un queso sin receta no descuenta leche del tanque y
 * el tablero lo avisa; un queso con receta cero estaría afirmando que no lleva leche,
 * y el remanente quedaría mal sin que nadie se entere. El servidor rechaza el cero.
 */
const aTexto = (n: number | null) => (n == null ? '' : String(n))
const aNumero = (t: string) => (t.trim() === '' ? null : Number(t))
/**
 * Cuántos decimales guarda cada columna de verdad: dos la tina, tres la unidad de
 * yogur. No es un detalle de formato. Lo que se redondea a CERO al guardarse no puede
 * aceptarse, porque una receta en cero es peor que no tenerla: el queso deja de
 * figurar entre los que faltan y cada tina descuenta cero.
 *
 * La regla es la MISMA que la del servidor —redondear y recién ahí mirar si queda algo
 * mayor que cero— y no un mínimo a ojo. La diferencia se ve justo en el borde: 0,005
 * redondea a 0,01, así que es válido, y un mínimo de 0,01 lo habría marcado en rojo
 * mientras el servidor lo aceptaba.
 */
const DECIMALES_POR_TINA = 2
const DECIMALES_POR_UNIDAD = 3

/**
 * El factor de la leche —litros de cruda por litro envasado— tiene PISO y TECHO, al
 * revés que las otras dos recetas, donde cualquier número mayor que cero es posible.
 *
 * El piso es el que importa, y es físico: de un litro de leche cruda no puede salir
 * más de un litro envasado. Así que un 0,95 no es una receta chica, es un RENDIMIENTO
 * CARGADO AL REVÉS —"de la entera sacamos el 95%"— que es como se habla en planta.
 * Marcarlo en rojo mientras se escribe evita tener que mandarlo al servidor para
 * enterarse de que el número estaba dado vuelta.
 */
const DECIMALES_POR_LITRO = 3
const PISO_FACTOR = 1
const TECHO_FACTOR = 3

const recetaValida = (
  t: string,
  decimales = DECIMALES_POR_TINA,
  piso = 0,
  techo = Infinity,
) => {
  if (t.trim() === '') return true
  const n = Number(t)
  if (!Number.isFinite(n) || n <= 0) return false
  if (n > techo) return false
  const paso = 10 ** decimales
  const redondeado = Math.round(n * paso) / paso
  return redondeado >= (piso || 1 / paso)
}

const PASTAS = [
  { clave: 'blando', nombre: 'Blando' },
  { clave: 'semiduro', nombre: 'Semiduro' },
  { clave: 'duro', nombre: 'Duro' },
]

/** Los tres tildes que definen por dónde pasa un queso, juntos en un solo tipo. */
interface Circuito {
  se_envasa: boolean
  pasa_por_sal: boolean
  madura_antes_de_envasar: boolean
}

/**
 * El recorrido que implican los tildes, escrito.
 *
 * Son preguntas independientes y eso se presta a elegir mal: nadie tiene por qué saber
 * de memoria que destildar "pasa por sal" hace que la tina quede lista para envasar
 * apenas se produce, ni que el pategrás dice que sí a las dos. Escribir el circuito que
 * queda es la diferencia entre marcar casilleros y entender qué se está cambiando.
 */
function recorrido(c: Circuito) {
  const pasos = ['Producción']
  if (c.pasa_por_sal) pasos.push('saladero')
  if (c.madura_antes_de_envasar) pasos.push('cámara')
  // Sin envasado el recorrido TERMINA, no sigue de largo: el sardo sale de cámara y ya
  // está. Es también lo que se vería en un queso de masa que se consume adentro, y que
  // después de producirse no aparece en ninguna pantalla más.
  pasos.push(c.se_envasa ? 'envasado' : 'queda terminado')
  return pasos.join(' → ')
}

/**
 * El campo de la receta, con su unidad al lado.
 *
 * La unidad va escrita y no sólo en el placeholder: “5000” sin nada al lado se puede
 * leer como litros por pieza, y esa confusión es exactamente la que arruina el
 * remanente. Vacío se muestra como “falta” porque es un pendiente, no un valor.
 */
function Receta({
  valor,
  alCambiar,
  etiqueta,
  unidad = 'L por tina',
  paso = '1',
  decimales = DECIMALES_POR_TINA,
  piso = 0,
  techo = Infinity,
}: {
  valor: string
  alCambiar: (v: string) => void
  etiqueta: string
  unidad?: string
  paso?: string
  decimales?: number
  piso?: number
  techo?: number
}) {
  const falta = valor.trim() === ''
  const mal = !recetaValida(valor, decimales, piso, techo)
  return (
    <span className="flex items-center gap-1.5">
      <input
        type="number"
        min={0}
        step={paso}
        value={valor}
        aria-label={etiqueta}
        placeholder="—"
        onChange={(e) => alCambiar(e.target.value)}
        className={`w-24 rounded-md border bg-superficie px-2 py-1.5 text-right text-[14px] tabular-nums ${
          mal ? 'border-alerta text-alerta' : 'border-eje text-tinta'
        }`}
      />
      <span className={`text-[12px] whitespace-nowrap ${falta ? 'text-atencion' : 'text-tinta-suave'}`}>
        {falta ? `falta: ${unidad}` : unidad}
      </span>
    </span>
  )
}

function Tilde({
  marcado,
  alCambiar,
  etiqueta,
  ayuda,
}: {
  marcado: boolean
  alCambiar: (v: boolean) => void
  etiqueta: string
  ayuda: string
}) {
  return (
    <label
      title={ayuda}
      className="flex items-center gap-1.5 text-[12.5px] whitespace-nowrap text-tinta-2"
    >
      <input type="checkbox" checked={marcado} onChange={(e) => alCambiar(e.target.checked)} />
      {etiqueta}
    </label>
  )
}

function Tildes({
  valor,
  alCambiar,
  nombre,
}: {
  valor: Circuito
  alCambiar: (v: Circuito) => void
  nombre: string
}) {
  const poner = (campo: keyof Circuito) => (v: boolean) => alCambiar({ ...valor, [campo]: v })

  return (
    <span className="flex flex-wrap items-center gap-3">
      <Tilde
        marcado={valor.pasa_por_sal}
        alCambiar={poner('pasa_por_sal')}
        etiqueta="pasa por sal"
        ayuda={`Si no, la tina de ${nombre} no aparece en el saladero y queda lista para envasar apenas se produce`}
      />
      <Tilde
        marcado={valor.madura_antes_de_envasar}
        alCambiar={poner('madura_antes_de_envasar')}
        etiqueta="madura antes de envasar"
        ayuda="Va a cámara desnudo y recién al salir se puede envasar. No es lo mismo que madurar: el cremoso madura, pero después de envasado"
      />
      <Tilde
        marcado={valor.se_envasa}
        alCambiar={poner('se_envasa')}
        etiqueta="se envasa"
        ayuda="El sardo no: sale de cámara y ya está terminado"
      />
    </span>
  )
}

function Quesos({ quesos }: { quesos: QuesoMaestro[] }) {
  const crear = useCrearMaestro()
  const [nombre, setNombre] = useState('')
  const [pasta, setPasta] = useState('blando')
  const [litros, setLitros] = useState('')
  // Lo mismo que hace el servidor cuando no se le dice nada: el queso más común de la
  // casa. El que no pasa por sal es la excepción y se destilda a propósito.
  const [circuito, setCircuito] = useState<Circuito>({
    se_envasa: true,
    pasa_por_sal: true,
    madura_antes_de_envasar: false,
  })

  return (
    <Panel
      titulo="Quesos"
      nota="Qué se produce en quesería, por dónde pasa y cuánta leche se lleva cada tina. Los días de cámara se cargan en “Días de maduración”, no acá"
    >
      <ul className="flex flex-col">
        {quesos.map((q) => (
          <FilaQueso key={q.id} queso={q} />
        ))}
      </ul>
      <Alta
        titulo="Agregar queso"
        crear={crear}
        puedeCrear={nombre.trim().length > 0}
        alCrear={() =>
          crear.mutate(
            {
              tipo: 'tipos_queso',
              datos: {
                nombre: nombre.trim(),
                familia: pasta,
                litros_leche_por_tina: aNumero(litros),
                ...circuito,
              },
            },
            {
              onSuccess: () => {
                setNombre('')
                setPasta('blando')
                setLitros('')
                setCircuito({ se_envasa: true, pasa_por_sal: true, madura_antes_de_envasar: false })
              },
            },
          )
        }
      >
        <Entrada valor={nombre} alCambiar={setNombre} etiqueta="Nombre del queso" ancho="w-56" placeholder="Nombre" />
        <Elegir valor={pasta} alCambiar={setPasta} etiqueta="Pasta del queso nuevo" opciones={PASTAS} />
        <Receta valor={litros} alCambiar={setLitros} etiqueta="Litros de leche por tina del queso nuevo" />
        <Tildes valor={circuito} alCambiar={setCircuito} nombre="ese queso" />
        <span className="text-[12px] whitespace-nowrap text-tinta-suave">{recorrido(circuito)}</span>
      </Alta>
    </Panel>
  )
}

function FilaQueso({ queso: q }: { queso: QuesoMaestro }) {
  const [nombre, setNombre] = useState(q.nombre)
  const [pasta, setPasta] = useState(q.familia)
  const [litros, setLitros] = useState(aTexto(q.litros_leche_por_tina))
  const [circuito, setCircuito] = useState<Circuito>({
    se_envasa: Boolean(q.se_envasa),
    pasa_por_sal: Boolean(q.pasa_por_sal),
    madura_antes_de_envasar: Boolean(q.madura_antes_de_envasar),
  })

  const guardado: Circuito = {
    se_envasa: Boolean(q.se_envasa),
    pasa_por_sal: Boolean(q.pasa_por_sal),
    madura_antes_de_envasar: Boolean(q.madura_antes_de_envasar),
  }
  const igualCircuito = (Object.keys(guardado) as (keyof Circuito)[]).every(
    (k) => circuito[k] === guardado[k],
  )
  const cambio =
    (nombre.trim() !== q.nombre ||
      pasta !== q.familia ||
      litros !== aTexto(q.litros_leche_por_tina) ||
      !igualCircuito) &&
    nombre.trim().length > 0 &&
    recetaValida(litros)

  return (
    <Fila
      tipo="tipos_queso"
      id={q.id}
      activo={Boolean(q.activo)}
      usos={q.usos}
      borrable={q.borrable}
      que={q.nombre}
      sustantivo="tinas"
      puedeGuardar={cambio}
      alGuardar={(editar, avisar) =>
        cambio &&
        editar.mutate(
          {
            tipo: 'tipos_queso',
            id: q.id,
            datos: {
              nombre: nombre.trim(),
              familia: pasta,
              litros_leche_por_tina: aNumero(litros),
              ...circuito,
            },
          },
          { onSuccess: () => avisar('guardado') },
        )
      }
    >
      <Entrada valor={nombre} alCambiar={setNombre} etiqueta={`Nombre de ${q.nombre}`} ancho="w-56" />
      <Elegir valor={pasta} alCambiar={setPasta} etiqueta={`Pasta de ${q.nombre}`} opciones={PASTAS} />
      <Receta
        valor={litros}
        alCambiar={setLitros}
        etiqueta={`Litros de leche por tina de ${q.nombre}`}
      />
      <Tildes valor={circuito} alCambiar={setCircuito} nombre={q.nombre} />
      {/* Un renglón propio abajo, y no una columna más.
          Con los tres tildes al lado, el recorrido no entraba y empujaba a "Guardar"
          solo a una segunda línea en TODAS las filas, con lugar libre al costado. Como
          además es una consecuencia de lo de arriba y no otro campo para editar, leerlo
          debajo es lo que corresponde.
          `order-last` y no moverlo en el código: los controles de la fila tienen que ir
          juntos para quien navega con teclado, y el que llega acá ya terminó de elegir.
          Se pinta con lo que hay en los tildes AHORA y no con lo guardado: la idea es
          ver a dónde va a ir el queso antes de apretar Guardar. */}
      <span className="order-last basis-full text-[12px] text-tinta-suave">
        {recorrido(circuito)}
      </span>
    </Fila>
  )
}

// ---------------------------------------------------------------- productos

const PRESENTACIONES = [
  { clave: 'bin', nombre: 'Bin' },
  { clave: 'caja', nombre: 'Caja de potes' },
]

const FAMILIAS_PRODUCTO = [
  { clave: 'leche', nombre: 'Leche', sustantivo: 'pallets' },
  { clave: 'yogur', nombre: 'Yogur', sustantivo: 'registros' },
]

function Productos({
  productos,
  marcas,
}: {
  productos: ProductoMaestro[]
  marcas: MarcaMaestro[]
}) {
  return (
    <Panel
      titulo="Productos"
      nota="Lo que se elige en la tablet de lechería y en la de yogur. Las equivalencias —unidades por bin, kilos por unidad, litros por pallet— se cargan en “Envases”"
    >
      <div className="flex flex-col gap-5">
        {FAMILIAS_PRODUCTO.map((f) => (
          <FamiliaProductos
            key={f.clave}
            familia={f}
            productos={productos.filter((p) => p.familia === f.clave)}
            // Sólo las marcas que producen esa familia y siguen en uso: ofrecer Obenac
            // para un yogur sería ofrecer algo que la tablet después no va a mostrar.
            marcas={marcas.filter((m) => m.activo && m.familias.includes(f.clave))}
            // Y además todas, para las filas: un producto puede estar apuntando a una
            // marca que se dio de baja, y esa fila tiene que poder decir cuál es.
            todasLasMarcas={marcas}
          />
        ))}
      </div>
    </Panel>
  )
}

function FamiliaProductos({
  familia,
  productos,
  marcas,
  todasLasMarcas,
}: {
  familia: { clave: string; nombre: string; sustantivo: string }
  productos: ProductoMaestro[]
  marcas: MarcaMaestro[]
  todasLasMarcas: MarcaMaestro[]
}) {
  const crear = useCrearMaestro()
  const [nombre, setNombre] = useState('')
  const [presentacion, setPresentacion] = useState('bin')
  const [marca, setMarca] = useState('')
  const [litros, setLitros] = useState('')
  const [factor, setFactor] = useState('')
  const esYogur = familia.clave === 'yogur'
  const esLeche = familia.clave === 'leche'

  return (
    <section>
      <h3 className="mb-1 text-[12px] font-bold tracking-wide text-tinta-suave uppercase">
        {familia.nombre}
        <span className="ml-1.5 font-normal">({productos.filter((p) => p.activo).length})</span>
      </h3>

      {productos.length ? (
        <ul className="flex flex-col">
          {productos.map((p) => (
            <FilaProducto
              key={p.id}
              producto={p}
              marcas={marcas}
              todasLasMarcas={todasLasMarcas}
              sustantivo={familia.sustantivo}
            />
          ))}
        </ul>
      ) : (
        <p className="py-2 text-[13px] text-tinta-suave">Nada cargado todavía.</p>
      )}

      <Alta
        titulo={`Agregar producto de ${familia.nombre.toLowerCase()}`}
        crear={crear}
        puedeCrear={
          nombre.trim().length > 0 &&
          recetaValida(litros, DECIMALES_POR_UNIDAD) &&
          recetaValida(factor, DECIMALES_POR_LITRO, PISO_FACTOR, TECHO_FACTOR)
        }
        alCrear={() =>
          crear.mutate(
            {
              tipo: 'productos',
              datos: {
                nombre: nombre.trim(),
                familia: familia.clave,
                presentacion,
                marca_id: marca === '' ? null : Number(marca),
                ...(esYogur ? { litros_leche_por_unidad: aNumero(litros) } : {}),
                ...(esLeche ? { litros_crudos_por_litro: aNumero(factor) } : {}),
              },
            },
            {
              onSuccess: () => {
                setNombre('')
                setPresentacion('bin')
                setMarca('')
                setLitros('')
                setFactor('')
              },
            },
          )
        }
      >
        <Entrada
          valor={nombre}
          alCambiar={setNombre}
          etiqueta={`Nombre del producto de ${familia.nombre.toLowerCase()}`}
          ancho="w-64"
          placeholder="Nombre"
        />
        {/* Sólo en yogur: en leche el formato lo elige el operario en cada pallet, así
            que una presentación acá sería una opción que no cambia nada. */}
        {esYogur && (
          <Elegir
            valor={presentacion}
            alCambiar={setPresentacion}
            etiqueta="Cómo se cuenta el producto nuevo"
            opciones={PRESENTACIONES}
          />
        )}
        <ElegirMarca
          valor={marca}
          alCambiar={setMarca}
          marcas={marcas}
          // Un producto que se está creando no tiene marca guardada todavía.
          actual={undefined}
          etiqueta="Marca del producto nuevo"
        />
        {/* Cada familia descuenta la leche a su manera: el yogur por unidad producida
            y la leche por litro envasado. Las dos son recetas y ninguna sale del
            registro. */}
        {esYogur && (
          <Receta
            valor={litros}
            alCambiar={setLitros}
            etiqueta="Litros de leche por unidad del producto nuevo"
            unidad="L de leche por unidad"
            paso="0.001"
            decimales={DECIMALES_POR_UNIDAD}
          />
        )}
        {esLeche && (
          <Receta
            valor={factor}
            alCambiar={setFactor}
            etiqueta="Litros de leche cruda por litro envasado del producto nuevo"
            unidad="L de cruda por L envasado"
            paso="0.001"
            decimales={DECIMALES_POR_LITRO}
            piso={PISO_FACTOR}
            techo={TECHO_FACTOR}
          />
        )}
      </Alta>
    </section>
  )
}

function ElegirMarca({
  valor,
  alCambiar,
  marcas,
  etiqueta,
  // La marca que el producto tiene guardada, si no está entre las elegibles. Pasa de
  // verdad: una marca que se dio de baja desaparece de la lista, pero los productos que
  // la usaban siguen apuntándola. Sin esta opción el desplegable mostraría "Todas las
  // marcas" mientras el producto tiene una, que es mentirle al que vino a mirar.
  actual,
}: {
  valor: string
  alCambiar: (v: string) => void
  marcas: MarcaMaestro[]
  etiqueta: string
  actual: MarcaMaestro | undefined
}) {
  const huerfana = actual && !marcas.some((m) => m.id === actual.id)

  return (
    <Elegir
      valor={valor}
      alCambiar={alCambiar}
      etiqueta={etiqueta}
      // Vacío NO es "falta elegir": es "lo hacen todas", que es el caso normal. Decirlo
      // con todas las letras evita que alguien elija una marca sólo para no dejar el
      // campo en blanco, y termine escondiendo el producto de las otras dos.
      opciones={[
        { clave: '', nombre: 'Todas las marcas' },
        ...marcas.map((m) => ({ clave: String(m.id), nombre: m.nombre })),
        ...(huerfana ? [{ clave: String(actual.id), nombre: `${actual.nombre} (de baja)` }] : []),
      ]}
    />
  )
}

function FilaProducto({
  producto: p,
  marcas,
  todasLasMarcas,
  sustantivo,
}: {
  producto: ProductoMaestro
  marcas: MarcaMaestro[]
  todasLasMarcas: MarcaMaestro[]
  sustantivo: string
}) {
  const [nombre, setNombre] = useState(p.nombre)
  const [presentacion, setPresentacion] = useState(p.presentacion)
  const [marca, setMarca] = useState(p.marca_id === null ? '' : String(p.marca_id))
  const [litros, setLitros] = useState(aTexto(p.litros_leche_por_unidad))
  const [factor, setFactor] = useState(aTexto(p.litros_crudos_por_litro))
  const esYogur = p.familia === 'yogur'
  const esLeche = p.familia === 'leche'
  const marcaGuardada = p.marca_id === null ? '' : String(p.marca_id)

  const cambio =
    (nombre.trim() !== p.nombre ||
      presentacion !== p.presentacion ||
      marca !== marcaGuardada ||
      (esYogur && litros !== aTexto(p.litros_leche_por_unidad)) ||
      (esLeche && factor !== aTexto(p.litros_crudos_por_litro))) &&
    nombre.trim().length > 0 &&
    recetaValida(litros, DECIMALES_POR_UNIDAD) &&
    recetaValida(factor, DECIMALES_POR_LITRO, PISO_FACTOR, TECHO_FACTOR)

  return (
    <Fila
      tipo="productos"
      id={p.id}
      activo={Boolean(p.activo)}
      usos={p.usos}
      borrable={p.borrable}
      que={p.nombre}
      sustantivo={sustantivo}
      puedeGuardar={cambio}
      alGuardar={(editar, avisar) =>
        cambio &&
        editar.mutate(
          {
            tipo: 'productos',
            id: p.id,
            datos: {
              nombre: nombre.trim(),
              presentacion,
              marca_id: marca === '' ? null : Number(marca),
              ...(esYogur ? { litros_leche_por_unidad: aNumero(litros) } : {}),
              ...(esLeche ? { litros_crudos_por_litro: aNumero(factor) } : {}),
            },
          },
          { onSuccess: () => avisar('guardado') },
        )
      }
    >
      <Entrada valor={nombre} alCambiar={setNombre} etiqueta={`Nombre de ${p.nombre}`} ancho="w-64" />
      {esYogur && (
        <Elegir
          valor={presentacion}
          alCambiar={setPresentacion}
          etiqueta={`Cómo se cuenta ${p.nombre}`}
          opciones={PRESENTACIONES}
        />
      )}
      {esYogur && (
        <Receta
          valor={litros}
          alCambiar={setLitros}
          etiqueta={`Litros de leche por unidad de ${p.nombre}`}
          unidad="L de leche por unidad"
          paso="0.001"
          decimales={DECIMALES_POR_UNIDAD}
        />
      )}
      {esLeche && (
        <Receta
          valor={factor}
          alCambiar={setFactor}
          etiqueta={`Litros de leche cruda por litro envasado de ${p.nombre}`}
          unidad="L de cruda por L envasado"
          paso="0.001"
          decimales={DECIMALES_POR_LITRO}
          piso={PISO_FACTOR}
          techo={TECHO_FACTOR}
        />
      )}
      <ElegirMarca
        valor={marca}
        alCambiar={setMarca}
        marcas={marcas}
        actual={todasLasMarcas.find((m) => m.id === p.marca_id)}
        etiqueta={`Marca de ${p.nombre}`}
      />
      {/* Un producto de yogur sin equivalencia se puede registrar igual, pero sus bins
          no suman kilos en ningún reporte. Decirlo acá —donde se acaba de crear— es la
          única forma de que no pase desapercibido hasta que falte el número. */}
      {esYogur && !p.kilos_por_unidad && (
        <Link to="/envases" className="text-[12px] text-alerta underline underline-offset-2">
          sin kilos por unidad
        </Link>
      )}
    </Fila>
  )
}
