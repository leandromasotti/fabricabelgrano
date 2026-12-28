import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { Layout } from './ui/Layout'
import { ProveedorSesion, useSesion, useYo } from './api/sesion'
import { Consulta } from './pantallas/Consulta'
import { ConsultaYogur } from './pantallas/ConsultaYogur'
import { Despacho } from './pantallas/Despacho'
import { DiasMaduracion } from './pantallas/DiasMaduracion'
import { Envases } from './pantallas/Envases'
import { LecheCruda } from './pantallas/LecheCruda'
import { Maestros } from './pantallas/Maestros'
import { NuevoPedido } from './pantallas/NuevoPedido'
import { Reportes } from './pantallas/Reportes'
import { Pantallas } from './pantallas/Pantallas'
import { Usuarios } from './pantallas/Usuarios'
import type { ReactElement } from 'react'

const cliente = new QueryClient({
  defaultOptions: {
    queries: {
      // La fábrica trabaja de 8 a 16 y estos datos cambian por minuto, no por segundo.
      staleTime: 30_000,
      // Un 400 o un 404 no mejora reintentando: solo se reintenta lo que puede ser
      // un problema de red.
      retry: (intentos, e) =>
        e instanceof Error && 'estado' in e && typeof e.estado === 'number' && e.estado < 500
          ? false
          : intentos < 2,
      refetchOnWindowFocus: false,
    },
  },
})

/**
 * Las pantallas y lo que pide cada una. Es la MISMA lista que el menú de Layout.tsx y
 * que server/permisos.js, y las tres tienen que decir lo mismo.
 *
 * Esto no es seguridad: la decisión la toma el servidor y una pantalla que se abra sin
 * permiso se queda vacía igual, porque sus consultas devuelven 403. Lo que evita es que
 * alguien que escribió la dirección a mano, o que tiene un favorito de cuando su rol
 * era otro, se encuentre con una pantalla rota en vez de con una explicación.
 */
const PANTALLAS: { ruta: string; pide: string; elemento: ReactElement }[] = [
  { ruta: 'despacho', pide: 'pedidos', elemento: <Despacho /> },
  { ruta: 'nuevo-pedido', pide: 'pedidos', elemento: <NuevoPedido /> },
  { ruta: 'reportes', pide: 'queseria', elemento: <Reportes /> },
  { ruta: 'leche-cruda', pide: 'leche-cruda', elemento: <LecheCruda /> },
  { ruta: 'envases', pide: 'maestros', elemento: <Envases /> },
  { ruta: 'maduracion-dias', pide: 'maestros', elemento: <DiasMaduracion /> },
  { ruta: 'consulta', pide: 'lecheria', elemento: <Consulta /> },
  { ruta: 'consulta-yogur', pide: 'yogures', elemento: <ConsultaYogur /> },
  { ruta: 'pantallas', pide: 'pantallas', elemento: <Pantallas /> },
  { ruta: 'maestros', pide: 'maestros', elemento: <Maestros /> },
  { ruta: 'usuarios', pide: 'usuarios', elemento: <Usuarios /> },
]

function Guardia({ pide, children }: { pide: string; children: ReactElement }) {
  const { puede } = useSesion()
  if (puede(pide)) return children
  return (
    <div className="rounded-xl border border-borde bg-superficie px-5 py-6">
      <h1 className="mb-1 text-[19px] font-semibold">Esta pantalla no te corresponde</h1>
      <p className="text-[14px] text-tinta-2">
        Tu usuario no tiene acceso a esta parte del sistema. Si lo necesitás para trabajar,
        pedíselo a quien administra el sistema.
      </p>
    </div>
  )
}

/**
 * A DÓNDE CAE EL QUE ENTRA.
 *
 * Antes era siempre Despacho. Con roles eso no sirve: quien sólo mira informes no tiene
 * Despacho, y entrar a su propio sistema para encontrarse con "esto no te corresponde"
 * es una bienvenida pésima. Cae en la primera pantalla que SÍ puede ver, en el mismo
 * orden en que las muestra el menú.
 */
function Entrada() {
  const { puede } = useSesion()
  const primera = PANTALLAS.find((p) => puede(p.pide))
  if (primera) return <Navigate to={`/${primera.ruta}`} replace />
  // Un rol sin ninguna pantalla. Hoy no existe, pero existiría el día que se cree uno
  // nuevo y se olviden de darle algo: mejor una frase que una pantalla en blanco.
  return (
    <div className="rounded-xl border border-borde bg-superficie px-5 py-6 text-[14px]">
      Tu usuario no tiene ninguna pantalla asignada todavía. Avisale a quien administra el
      sistema.
    </div>
  )
}

export function App() {
  return (
    <QueryClientProvider client={cliente}>
      <Arranque />
    </QueryClientProvider>
  )
}

/**
 * Se pregunta QUIÉN SOS antes de dibujar nada.
 *
 * Tiene que ser antes y no en paralelo: si el menú se dibujara mientras llega la
 * respuesta, aparecerían por un instante todas las pantallas y después se irían las que
 * no corresponden. Ese parpadeo se lee como "lo tenía y me lo sacaron", y encima deja
 * hacer clic en algo que no va a abrir.
 */
function Arranque() {
  const { data, isPending, isError, error } = useYo()

  if (isPending) {
    return <div className="px-7 py-6 text-[14px] text-tinta-suave">Cargando…</div>
  }

  if (isError || !data) {
    // Si /api/yo falla con 401 el cliente ya mandó al login y esto no se llega a ver.
    // Lo que queda acá es el servidor caído o la red cortada.
    return (
      <div className="px-7 py-6">
        <h1 className="mb-1 text-[19px] font-semibold">No se pudo conectar con el servidor</h1>
        <p className="text-[14px] text-tinta-2">
          {error instanceof Error ? error.message : 'Probá recargar la página.'}
        </p>
      </div>
    )
  }

  return (
    <ProveedorSesion valor={data}>
      {/* basename /app: el SPA vive ahí y las pantallas viejas siguen en la raíz. */}
      <BrowserRouter basename="/app">
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Entrada />} />
            {PANTALLAS.map((p) => (
              <Route
                key={p.ruta}
                path={p.ruta}
                element={<Guardia pide={p.pide}>{p.elemento}</Guardia>}
              />
            ))}
            {/* La URL anterior sigue funcionando: ya se compartió y se anotó. */}
            <Route path="tablero-led" element={<Navigate to="/pantallas" replace />} />
            <Route path="*" element={<Entrada />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ProveedorSesion>
  )
}
