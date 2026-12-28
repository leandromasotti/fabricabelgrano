import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { actualizar, enviar, traer } from './cliente'

/**
 * Los PIN que desbloquean las tablets de planta.
 *
 * El diseño entero está en docs/22-pines-de-sector.md. Lo que hay que tener presente al
 * tocar esta pantalla: el PIN NO ES UNA CONTRASEÑA. Se guarda en claro, viaja en claro
 * hasta la tablet y se verifica ahí, porque las tablets tienen que funcionar sin red.
 *
 * Por eso acá SÍ se muestra el PIN y en Usuarios no se muestra la contraseña: son dos
 * cosas distintas con dos reglas distintas, y confundirlas es el error que hay que
 * evitar. Alexis tiene que poder mirar el PIN de lechería tres semanas después para
 * dictárselo a alguien nuevo; eso con una contraseña sería un agujero y con un PIN es el
 * requisito.
 */
export type Pin = {
  sector: string
  nombre: string
  /** null = ese sector no tiene candado y su tablet entra como entró siempre. */
  pin: string | null
  /** Desde cuándo hay que volver a desbloquear. null si no hay candado. */
  desde: string | null
  cambiado_en: string | null
}

export const usePines = () =>
  useQuery({ queryKey: ['pines'], queryFn: () => traer<Pin[]>('/api/pines') })

function useCambio<T>(hacer: (v: T) => Promise<unknown>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: hacer,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pines'] }),
  })
}

/** Cambiar el PIN de un sector. `pin: ''` apaga el candado de ese sector. */
export const useGuardarPin = () =>
  useCambio((v: { sector: string; pin: string }) =>
    actualizar(`/api/pines/${v.sector}`, { pin: v.pin }),
  )

/** Trabar sin cambiar el PIN: el mismo PIN, pero hay que volver a escribirlo. */
export const useTrabarSector = () =>
  useCambio((sector: string) => enviar(`/api/pines/${sector}/trabar`))

export const useTrabarTodo = () => useCambio(() => enviar('/api/pines/trabar'))
