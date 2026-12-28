import { useState } from 'react'
import {
  useActivarUsuario,
  useClaveDeOtro,
  useCrearUsuario,
  useEditarUsuario,
  useSesion,
  useUsuarios,
  type Usuario,
} from '../api/sesion'
import { Boton, Panel, Tabla, Tag, Vacio, type Columna } from '../ui/primitivos'

/**
 * Quién entra al escritorio y con qué permisos.
 *
 * Las tablets de planta NO se administran acá: entran sin contraseña, que es lo que
 * tiene que pasar con un operario de guantes a las seis de la mañana. Los PIN por sector
 * son otra cosa y van a vivir en su propia pantalla.
 *
 * NADIE SE BORRA, se da de baja. Si una persona ya cargó producción, su nombre tiene que
 * seguir apareciendo donde figura; un usuario borrado deja registros firmados por nadie.
 * Es la misma regla que ya se usa con los operarios y con los maestros.
 */
export function Usuarios() {
  const { yo, sesion } = useSesion()
  const { data, isPending, isError, error } = useUsuarios()
  const [creando, setCreando] = useState(false)

  return (
    <>
      <header className="mb-5">
        <h1 className="text-[23px] font-semibold">Usuarios</h1>
        <p className="text-[14px] text-tinta-2">
          Quién puede entrar al escritorio y qué parte ve cada uno.
        </p>
      </header>

      <div className="flex flex-col gap-5">
        <Panel
          titulo="Gente con acceso"
          acciones={
            <Boton variante="primario" onClick={() => setCreando((v) => !v)}>
              {creando ? 'Cancelar' : 'Agregar usuario'}
            </Boton>
          }
        >
          {creando && <Alta roles={yo.roles} alTerminar={() => setCreando(false)} />}

          {isPending && <Vacio>Cargando…</Vacio>}
          {isError && <Vacio>{error.message}</Vacio>}
          {data && <Lista usuarios={data} yoSoy={sesion?.usuario ?? null} roles={yo.roles} />}
        </Panel>

        <Panel titulo="Qué ve cada rol" nota="Los roles se definen en el código del sistema, no acá.">
          <ul className="flex flex-col gap-3">
            {yo.roles.map((r) => (
              <li key={r.clave} className="text-[13.5px]">
                <div className="font-semibold">
                  {r.nombre}{' '}
                  {!r.escribe && <Tag>sólo lectura</Tag>}
                </div>
                <div className="text-tinta-2">{r.descripcion}</div>
                <div className="mt-0.5 text-[12.5px] text-tinta-suave">
                  Pantallas: {r.pantallas.join(' · ')}
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        {/* Lo que hay que saber ANTES de que haga falta, no después. */}
        <Panel titulo="Si alguien se olvida la contraseña">
          <p className="text-[13.5px] text-tinta-2">
            Desde esta pantalla le podés poner una nueva con el botón{' '}
            <strong className="font-semibold">Clave</strong>, y la próxima vez que entre el
            sistema le va a pedir que ponga una suya.
          </p>
          <p className="mt-2.5 text-[13.5px] text-tinta-2">
            Si el que se la olvidó es el único administrador, no hay nadie adentro que pueda
            ayudarlo. Eso se arregla en la consola del servidor de la planta, con{' '}
            <code className="rounded bg-plano px-1.5 py-0.5 text-[12.5px]">
              npm run usuarios -- clave alexis
            </code>
            .
          </p>
        </Panel>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- la lista

function Lista({
  usuarios,
  yoSoy,
  roles,
}: {
  usuarios: Usuario[]
  yoSoy: string | null
  roles: { clave: string; nombre: string }[]
}) {
  const editar = useEditarUsuario()
  const activar = useActivarUsuario()
  const clave = useClaveDeOtro()
  const [cambiandoClave, setCambiandoClave] = useState<Usuario | null>(null)

  const error = editar.error ?? activar.error ?? clave.error

  const columnas: Columna<Usuario>[] = [
    {
      titulo: 'Usuario',
      celda: (u) => (
        <span className={u.activo ? '' : 'text-tinta-suave'}>
          <span className="font-semibold">{u.nombre}</span>
          <span className="text-tinta-suave"> · {u.usuario}</span>
          {u.usuario === yoSoy && <Tag>sos vos</Tag>}
        </span>
      ),
    },
    {
      titulo: 'Rol',
      celda: (u) => (
        <select
          value={u.rol}
          disabled={editar.isPending}
          onChange={(e) => editar.mutate({ id: u.id, nombre: u.nombre, rol: e.target.value })}
          className="rounded-md border border-eje bg-superficie px-2 py-1 text-[13px]"
        >
          {roles.map((r) => (
            <option key={r.clave} value={r.clave}>
              {r.nombre}
            </option>
          ))}
        </select>
      ),
    },
    {
      titulo: 'Estado',
      celda: (u) =>
        !u.activo ? (
          <span className="text-tinta-suave">dado de baja</span>
        ) : u.debe_cambiar ? (
          <span className="text-atencion">tiene que cambiar la clave</span>
        ) : u.ultimo_acceso ? (
          <span className="text-tinta-2">entró {fecha(u.ultimo_acceso)}</span>
        ) : (
          <span className="text-tinta-suave">nunca entró</span>
        ),
    },
    {
      titulo: '',
      celda: (u) => (
        <div className="flex justify-end gap-2">
          <Boton onClick={() => setCambiandoClave(u)}>Clave</Boton>
          <Boton
            deshabilitado={activar.isPending}
            onClick={() => activar.mutate({ id: u.id, activo: !u.activo })}
          >
            {u.activo ? 'Dar de baja' : 'Reactivar'}
          </Boton>
        </div>
      ),
    },
  ]

  return (
    <>
      <Tabla
        columnas={columnas}
        filas={usuarios}
        claveDe={(u) => u.id}
        sinDatos="No hay usuarios cargados."
      />
      {/* Un cambio de rol o una baja pueden rebotar: el servidor no deja que el sistema
          se quede sin ningún administrador. El mensaje explica por qué. */}
      {error && <p className="mt-3 text-[13px] text-alerta">{error.message}</p>}

      {cambiandoClave && (
        <ClaveNueva
          usuario={cambiandoClave}
          alGuardar={(nueva) =>
            clave.mutate(
              { id: cambiandoClave.id, clave: nueva },
              { onSuccess: () => setCambiandoClave(null) },
            )
          }
          alCerrar={() => setCambiandoClave(null)}
          trabajando={clave.isPending}
        />
      )}
    </>
  )
}

// ---------------------------------------------------------------- alta

function Alta({
  roles,
  alTerminar,
}: {
  roles: { clave: string; nombre: string }[]
  alTerminar: () => void
}) {
  const crear = useCrearUsuario()
  const [usuario, setUsuario] = useState('')
  const [nombre, setNombre] = useState('')
  const [rol, setRol] = useState(roles[0]?.clave ?? '')
  const [clave, setClave] = useState('')

  return (
    <form
      className="mb-5 flex flex-wrap items-end gap-3 rounded-lg border border-borde bg-plano p-4"
      onSubmit={(e) => {
        e.preventDefault()
        crear.mutate({ usuario, nombre, rol, clave }, { onSuccess: alTerminar })
      }}
    >
      <Campo etiqueta="Usuario" nota="minúsculas, sin espacios">
        <input
          value={usuario}
          onChange={(e) => setUsuario(e.target.value.toLowerCase())}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          required
          className="w-36 rounded-md border border-eje bg-superficie px-2.5 py-1.5 text-[13.5px]"
        />
      </Campo>
      <Campo etiqueta="Nombre y apellido">
        <input
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          required
          className="w-52 rounded-md border border-eje bg-superficie px-2.5 py-1.5 text-[13.5px]"
        />
      </Campo>
      <Campo etiqueta="Rol">
        <select
          value={rol}
          onChange={(e) => setRol(e.target.value)}
          className="rounded-md border border-eje bg-superficie px-2.5 py-1.5 text-[13.5px]"
        >
          {roles.map((r) => (
            <option key={r.clave} value={r.clave}>
              {r.nombre}
            </option>
          ))}
        </select>
      </Campo>
      <Campo etiqueta="Contraseña" nota="se la va a tener que cambiar al entrar">
        <input
          type="text"
          value={clave}
          onChange={(e) => setClave(e.target.value)}
          minLength={8}
          required
          className="w-44 rounded-md border border-eje bg-superficie px-2.5 py-1.5 text-[13.5px]"
        />
      </Campo>
      <button
        type="submit"
        disabled={crear.isPending}
        className="cursor-pointer rounded-md border border-serie-1 bg-serie-1 px-3 py-1.5 text-[13px] font-semibold text-white disabled:opacity-40"
      >
        Crear
      </button>
      {crear.isError && (
        <p className="w-full text-[13px] text-alerta">{crear.error.message}</p>
      )}
    </form>
  )
}

/**
 * La contraseña del alta se ve mientras se escribe, a propósito.
 *
 * No es un descuido: la está eligiendo el administrador PARA OTRA PERSONA y se la tiene
 * que dictar. Con los puntitos, se la dicta mal, la otra persona no puede entrar, y
 * terminan los dos probando. Dura lo que dura el primer ingreso: al entrar, el sistema
 * obliga a cambiarla por una que sólo sepa su dueño.
 */
function ClaveNueva({
  usuario,
  alGuardar,
  alCerrar,
  trabajando,
}: {
  usuario: Usuario
  alGuardar: (clave: string) => void
  alCerrar: () => void
  trabajando: boolean
}) {
  const [clave, setClave] = useState('')
  return (
    <form
      className="mt-4 flex flex-wrap items-end gap-3 rounded-lg border border-borde bg-plano p-4"
      onSubmit={(e) => {
        e.preventDefault()
        alGuardar(clave)
      }}
    >
      <Campo
        etiqueta={`Contraseña nueva para ${usuario.nombre}`}
        nota="decísela, y al entrar se la va a cambiar"
      >
        <input
          type="text"
          value={clave}
          onChange={(e) => setClave(e.target.value)}
          minLength={8}
          required
          autoFocus
          className="w-56 rounded-md border border-eje bg-superficie px-2.5 py-1.5 text-[13.5px]"
        />
      </Campo>
      <button
        type="submit"
        disabled={trabajando}
        className="cursor-pointer rounded-md border border-serie-1 bg-serie-1 px-3 py-1.5 text-[13px] font-semibold text-white disabled:opacity-40"
      >
        Guardar
      </button>
      <Boton onClick={alCerrar}>Cancelar</Boton>
      <p className="w-full text-[12.5px] text-tinta-suave">
        Al guardarla, si estaba trabajando en el sistema se le cierra la sesión.
      </p>
    </form>
  )
}

// ---------------------------------------------------------------- sueltos

function Campo({
  etiqueta,
  nota,
  children,
}: {
  etiqueta: string
  nota?: string
  children: React.ReactNode
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12.5px] font-semibold text-tinta-2">{etiqueta}</span>
      {children}
      {nota && <span className="text-[12px] text-tinta-suave">{nota}</span>}
    </label>
  )
}

/** Fecha corta y legible. El dato viene como ISO de las dos bases. */
const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
