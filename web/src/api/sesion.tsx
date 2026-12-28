import { createContext, useContext, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { actualizar, enviar, traer } from './cliente'

/**
 * Quién está usando el escritorio, y qué le corresponde ver.
 *
 * Todo sale de UNA consulta a /api/yo que se hace al abrir. Las pantallas preguntan
 * `puede('reportes')` y no "¿sos administrador?": el día que haya un tercer rol, los
 * permisos cambian en el servidor y acá no hay nada que tocar.
 *
 * ESTO ESCONDE, NO PROTEGE. Quien quiera puede abrir la consola del navegador y poner
 * `escribe = true`; lo único que conseguiría es ver un botón que al apretarlo da 403,
 * porque la decisión de verdad la toma el servidor en server/permisos.js. Acá se
 * esconde lo que no corresponde para que la pantalla no ofrezca lo que no se puede, que
 * es un problema de que se entienda, no de seguridad.
 */
export type Sesion = {
  usuario: string
  nombre: string
  rol: string
  permisos: string[]
  escribe: boolean
  debe_cambiar: boolean
}

export type Rol = {
  clave: string
  nombre: string
  descripcion: string
  permisos: string[]
  /** Los permisos escritos para leer. Los arma el servidor, en permisos.js. */
  pantallas: string[]
  escribe: boolean
}

export type Yo = {
  sesion: Sesion | null
  sin_usuarios: boolean
  roles: Rol[]
}

const Contexto = createContext<Yo | null>(null)

export function ProveedorSesion({ valor, children }: { valor: Yo; children: ReactNode }) {
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}

export function useSesion() {
  const yo = useContext(Contexto)
  if (!yo) throw new Error('useSesion fuera del ProveedorSesion')

  // SIN NADIE CARGADO, TODO SE PUEDE.
  //
  // Es el reflejo exacto de lo que hace el servidor: mientras no exista ningún usuario
  // el sistema sigue abierto, como venía siendo. Si acá se escondiera todo, una
  // instalación recién hecha mostraría un menú vacío y parecería rota.
  const abierto = yo.sin_usuarios
  return {
    yo,
    sesion: yo.sesion,
    sinUsuarios: yo.sin_usuarios,
    puede: (seccion: string) => abierto || Boolean(yo.sesion?.permisos.includes(seccion)),
    escribe: abierto || Boolean(yo.sesion?.escribe),
  }
}

export const useYo = () =>
  useQuery({
    queryKey: ['yo'],
    queryFn: () => traer<Yo>('/api/yo'),
    // Quién sos no cambia mientras mirás una pantalla, y si cambiara —te dieron de baja—
    // el primer pedido que hagas devuelve 401 y el cliente te manda al login igual.
    staleTime: Infinity,
    retry: false,
  })

export async function salir() {
  await fetch('/api/salir', { method: 'POST' })
  // replace y no href: que el botón "atrás" del navegador no vuelva a una pantalla del
  // escritorio que ya no se puede cargar.
  location.replace('/entrar.html')
}

// ---------------------------------------------------------------- administrar


export type Usuario = {
  id: number
  usuario: string
  nombre: string
  rol: string
  rol_nombre: string
  activo: boolean
  debe_cambiar: boolean
  creado_en: string
  ultimo_acceso: string | null
}

export const useUsuarios = () =>
  useQuery({ queryKey: ['usuarios'], queryFn: () => traer<Usuario[]>('/api/usuarios') })

/**
 * Después de cada cambio se recarga la lista entera y no se parchea la fila.
 *
 * Son cinco o seis filas: la consulta de más no se siente. Y un cambio de rol o una baja
 * tienen efectos que no están en la respuesta —se cierran las sesiones de esa persona—,
 * así que la lista fresca es la que dice la verdad.
 */
function useCambio<T>(hacer: (v: T) => Promise<unknown>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: hacer,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['usuarios'] }),
  })
}

export const useCrearUsuario = () =>
  useCambio((u: { usuario: string; nombre: string; rol: string; clave: string }) =>
    enviar('/api/usuarios', u),
  )

export const useEditarUsuario = () =>
  useCambio((u: { id: number; nombre: string; rol: string }) =>
    actualizar(`/api/usuarios/${u.id}`, { nombre: u.nombre, rol: u.rol }),
  )

export const useClaveDeOtro = () =>
  useCambio((u: { id: number; clave: string }) =>
    enviar(`/api/usuarios/${u.id}/clave`, { clave: u.clave }),
  )

export const useActivarUsuario = () =>
  useCambio((u: { id: number; activo: boolean }) =>
    actualizar(`/api/usuarios/${u.id}/activo`, { activo: u.activo }),
  )
