import { NavLink, Outlet } from 'react-router'
import { salir, useSesion } from '../api/sesion'

/**
 * Todo el escritorio ya está en el SPA. Las tablets y el tablero LED siguen siendo
 * páginas HTML aparte y se enlazan como externas: son código offline-first que funciona
 * y que no puede fallar a las 6 de la mañana en lechería.
 *
 * Las rutas internas van SIN el /app. El router ya tiene basename="/app" y lo antepone
 * solo; escribirlo también acá generaba /app/app/reportes, que no existe, y el comodín
 * mandaba todo a Despacho. Se veía como "el menú no funciona" y en realidad los enlaces
 * apuntaban a una ruta inventada.
 *
 * CADA ENLACE LLEVA LA SECCIÓN QUE PIDE. Son las mismas de server/permisos.js, que es
 * quien decide de verdad; esto sólo evita ofrecer una pantalla que al abrirse va a decir
 * que no corresponde. Las dos listas tienen que coincidir, y por eso los nombres son
 * idénticos: una diferencia se ve enseguida comparándolas.
 */
const SECCIONES = [
  {
    titulo: 'Escritorio',
    items: [
      { a: '/nuevo-pedido', texto: 'Nuevo pedido', pide: 'pedidos' },
      { a: '/despacho', texto: 'Despacho', pide: 'pedidos' },
      { a: '/reportes', texto: 'Reportes', pide: 'queseria' },
      { a: '/leche-cruda', texto: 'Leche cruda', pide: 'leche-cruda' },
      { a: '/envases', texto: 'Envases', pide: 'maestros' },
      { a: '/maduracion-dias', texto: 'Días de maduración', pide: 'maestros' },
      { a: '/consulta', texto: 'Consulta de lechería', pide: 'lecheria' },
      { a: '/consulta-yogur', texto: 'Consulta de yogures', pide: 'yogures' },
      { a: '/pantallas', texto: 'Pantallas de planta', pide: 'pantallas' },
      { a: '/maestros', texto: 'Datos maestros', pide: 'maestros' },
      { a: '/usuarios', texto: 'Usuarios', pide: 'usuarios' },
    ],
  },
  {
    // PIDEN PERMISO AUNQUE NO LO NECESITEN PARA ABRIRSE.
    //
    // El tablero cuelga de una pared y las tablets entran sin contraseña, así que
    // esconder estos dos enlaces no esconde nada: quien sepa la dirección entra igual.
    // Por un rato los dejé visibles para todos con ese argumento, y el argumento estaba
    // mal: no es una pregunta de seguridad.
    //
    // El menú dice CUÁL ES TU TRABAJO. A quien entra a mirar informes, las pantallas de
    // los operarios no le sirven para nada, y ofrecérselas es mandarlo a un lugar donde
    // no tiene nada que hacer. Van con el mismo permiso que la pantalla que configura
    // esas pantallas, que es quien sí tiene motivo para abrirlas.
    titulo: 'Planta',
    items: [
      { a: '/tablero.html', texto: 'Ver el tablero', pide: 'pantallas', externo: true },
      { a: '/', texto: 'Tablets', pide: 'pantallas', externo: true },
    ],
  },
] as const

export function Layout() {
  const { puede, sesion, sinUsuarios } = useSesion()

  return (
    <div className="flex min-h-full">
      {/* sticky + h-screen: la barra se queda quieta mientras el informe de al lado se
          desplaza. Sin esto, "Salir" y el nombre del usuario —que van abajo de todo con
          mt-auto— terminaban al pie de una pantalla de dos metros de alto, o sea nunca
          a la vista justo cuando hacen falta. overflow-y-auto por si algún día el menú
          es más largo que la pantalla. */}
      <nav className="no-imprimir sticky top-0 flex h-screen w-56 shrink-0 flex-col overflow-y-auto border-r border-borde bg-superficie px-3 py-5">
        <div className="mb-6 px-2">
          <div className="text-[15px] font-semibold">Lácteos Belgrano</div>
          <div className="text-[12px] text-tinta-suave">Escritorio</div>
        </div>

        {SECCIONES.map((s) => {
          const visibles = s.items.filter((i) => !('pide' in i) || puede(i.pide))
          // Un título con nada debajo es peor que no estar: parece que algo falló.
          if (!visibles.length) return null
          return (
            <div key={s.titulo} className="mb-5">
              <div className="mb-1.5 px-2 text-[11px] font-semibold tracking-wide text-tinta-suave uppercase">
                {s.titulo}
              </div>
              <ul className="flex flex-col gap-0.5">
                {visibles.map((i) => (
                  <li key={i.a}>
                    {'externo' in i && i.externo ? (
                      <a
                        href={i.a}
                        className="block rounded-md px-2 py-1.5 text-[13.5px] text-tinta-2 hover:bg-plano"
                      >
                        {i.texto}
                      </a>
                    ) : (
                      <NavLink
                        to={i.a}
                        className={({ isActive }) =>
                          `block rounded-md px-2 py-1.5 text-[13.5px] ${
                            isActive ? 'bg-serie-1/10 font-semibold text-serie-1' : 'text-tinta-2 hover:bg-plano'
                          }`
                        }
                      >
                        {i.texto}
                      </NavLink>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )
        })}

        {/* Quién sos, abajo de todo. mt-auto lo pega al pie de la barra sin importar
            cuántas pantallas tenga el rol: con dos enlaces quedaría colgando al medio. */}
        {sesion && (
          <div className="mt-auto border-t border-borde px-2 pt-3">
            <div className="truncate text-[13px] font-semibold">{sesion.nombre}</div>
            <div className="mb-2 text-[11.5px] text-tinta-suave">
              {sesion.usuario}
              {!sesion.escribe && ' · sólo lectura'}
            </div>
            <button
              onClick={salir}
              className="rounded-md px-2 py-1 text-[13px] text-tinta-2 hover:bg-plano"
            >
              Salir
            </button>
          </div>
        )}
      </nav>

      <main className="min-w-0 flex-1 px-7 py-6 pb-20">
        <div className="mx-auto max-w-300">
          {/* El sistema está instalado pero todavía no lo cerró nadie. Se avisa en TODAS
              las pantallas y no sólo en una: es un estado que no debería durar, y el que
              está mirando informes puede no pasar nunca por la pantalla de usuarios. */}
          {sinUsuarios && (
            <div className="mb-5 rounded-xl border border-atencion/40 bg-atencion/10 px-4 py-3 text-[13.5px]">
              <strong className="font-semibold">Todavía no hay usuarios cargados.</strong>{' '}
              Cualquiera que llegue a este servidor entra al escritorio sin contraseña. Para
              cerrarlo, creá el administrador desde la consola del servidor de la planta:{' '}
              <code className="rounded bg-plano px-1.5 py-0.5">
                npm run usuarios -- crear alexis "Alexis" admin
              </code>
            </div>
          )}
          <Outlet />
        </div>
      </main>
    </div>
  )
}
