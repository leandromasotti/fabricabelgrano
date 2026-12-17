# Los informes en la web: un espejo de la planta en el hosting

**Fecha:** 2026-11-19 · **construido el 2026-12-16**
**Estado:** las cuatro piezas están escritas y probadas contra PostgreSQL 16.
**Falta** lo que no se puede hacer desde acá: que la planta pruebe la salida al puerto
(`4-PROBAR-CONEXION.cmd`), crear la base y el rol en el hosting, y el primer envío.
**Decidido:** la web es de **sólo lectura** · se actualiza **cada hora** · la copia horaria
manda una **ventana de 90 días** y una **copia completa de madrugada** cubre el resto.

> Dos cosas que este plan daba por ciertas no lo eran, y se descubrieron al construirlo.
> Están marcadas abajo con **CORRECCIÓN**. Las dos cambian código, no la idea.

---

## El problema

Desde el 16/11 la base de verdad vive en el servidor de la fábrica
([14-servidor-en-planta.md](14-servidor-en-planta.md)), en una red sin puerto abierto al
mundo. Eso es lo correcto —la planta no puede depender de internet para registrar— pero
deja a todo el que no esté adentro de la fábrica sin poder mirar un informe.

Hace falta un camino de los datos hacia afuera.

---

## La forma: un espejo empujado, en una sola dirección, a dos velocidades

```
  FÁBRICA                                    HOSTING (smarterasp)
  ┌──────────────────────┐                   ┌──────────────────────┐
  │ PostgreSQL 17        │   cada hora      │ PostgreSQL 18        │
  │ fabrica_belgrano     │ ────────────────> │ espejo               │
  │ (la verdad)          │   TLS, salida     │ (copia de lectura)   │
  └──────────────────────┘                   └──────────┬───────────┘
         ▲                                              │ rol SELECT
         │ tablets                                      ▼
    (red interna)                              sitio web: informes
```

**Se empuja, no se tira.** El servidor de planta tiene IP por DHCP y ningún puerto
publicado: nada desde internet puede alcanzarlo. Un `pull` obligaría a abrir la red de la
fábrica, que es exactamente lo que no queremos. Un `push` sólo necesita salida.

**No se manda "lo nuevo", pero tampoco todo cada vez.** Esta es la decisión que más
importa y la menos obvia. Arranca de un hecho del esquema:

> **Las filas cambian después de creadas.** `anulado`, `anulado_en`, y todo el ciclo de un
> pedido: `estado` se pisa en el lugar, y se van llenando `armado_en`, `armado_por` y
> `facturado_en` sobre la fila que ya existía. Un envío incremental de "lo que
> apareció desde la última vez" **no se entera de una anulación**, y la web muestra como
> producida una tina que en la fábrica se dio de baja. Es el peor error posible en un
> informe, porque nadie lo nota: el número se ve perfectamente razonable.

Pero copiar las tablas enteras cada hora tampoco va: está medido más abajo y a los tres
años tarda más de dos minutos **sin red de por medio**.

La salida es que las filas de producción **nunca se borran** —verificado: no hay un solo
`DELETE` sobre esas tablas en todo el servidor, la anulación es una bandera— y que lo que
cambia es casi siempre reciente. Entonces:

| Cada hora | Una vez por noche |
|---|---|
| **Ventana de 90 días**, con `upsert` por `client_id` | **Copia completa**, como red de seguridad |
| Más las tablas maestras enteras (~150 filas) | Agarra lo que la ventana no puede ver |
| Medido: **17 s** para 62.000 filas | Medido: **2 min** para 659.000 filas |
| Costo **constante**: no crece con los años | Crece, pero corre de madrugada y sin nadie mirando |

La ventana no es incremental: dentro de esos 90 días se reenvía **todo**, cambiado o no,
así que una anulación de ayer o de hace dos meses viaja igual.

El recorte no mira sólo `fecha_hora`. Mira también `registrado_en` —desde el 13/12 un
sector puede cargar algo de ayer, así que una fila puede ser vieja de fecha y nueva de
verdad— y `anulado_en`. **Eso último resultó mejor de lo que este plan esperaba: una
anulación sobre algo de hace un año SÍ viaja en la corrida horaria**, porque lo que la
mete en la ventana es cuándo se anuló, no cuándo pasó.

### Entonces, ¿qué se le escapa de verdad a la ventana?

Hace falta saberlo con precisión, porque es lo único que justifica la copia de la noche.
Lo que se le escapa es **todo UPDATE que no toque ninguna fecha**. Buscados uno por uno en
`server/index.js`, son estos:

| Qué pasa en la planta | Qué queda mal en el espejo |
|---|---|
| Se carga la equivalencia de un envase que faltaba | `UPDATE registros_pallet SET litros = ...` **sobre todo el histórico**: pallets de cualquier antigüedad pasan de `NULL` a tener litros |
| Se carga `kilos_por_unidad` de un yogur | `UPDATE registros_yogur SET kilos = unidades * ?`, también sobre todo el histórico |
| Se le pone una observación a una recepción vieja | `motivo_id` y `observacion` cambian sin tocar fecha |
| Se corrige cuántos bultos entraron en un pallet | `bultos`, `unidades_por_bulto`, `litros` |
| Se **desarma** un pedido ya listo | `armado_en` pasa a `NULL`, o sea que el cambio *borra* la señal que lo habría metido en la ventana |

Los dos primeros son los que más importan, porque tocan **miles de filas viejas de una
sola vez** y pasan justo cuando alguien completa un dato que faltaba — que es algo que va
a pasar seguido en los primeros meses.

El último es el más feo de todos: el espejo seguiría mostrando el pedido como `listo`, con
su hora de armado, cuando en la planta volvió a estar en armado. Nadie lo nota, porque se
ve perfectamente razonable.

Para los cinco está la copia completa de la noche.

Y nada de esto necesita tocar el esquema: sin disparadores, sin columna `actualizado_en`,
sin estado guardado entre corridas. La ventana se calcula con `fecha_hora` y el `upsert`
se apoya en el `client_id UNIQUE` que ya existe en todas las tablas de producción.

Los `id` son `GENERATED ALWAYS AS IDENTITY`, locales a cada base, y las claves foráneas
apuntan a ellos: por eso se copian con `OVERRIDING SYSTEM VALUE`, que deja el espejo
idéntico fila por fila, sin tablas de equivalencias entre un lado y el otro.

### De paso, arregla el backup

Hoy el respaldo de las 22:00 va a `D:\backups`, que **es el mismo disco físico** que `C:`
(DiskNumber 0). Si ese disco muere, se pierden la base y el backup juntos. El espejo es la
primera copia de estos datos que vive fuera de esa máquina.

No lo reemplaza —un espejo no tiene historia, sólo el estado actual— pero cubre el agujero
más grande mientras el backup siga en el mismo disco.

---

## Lo que ya existe y lo que no

`herramientas/mudar-base.mjs` resuelve las partes difíciles y **no sirve como espejo tal
cual está**. Conviene saber exactamente dónde está la línea:

| Ya resuelto ahí | Hay que agregarlo |
|---|---|
| Ordenar las tablas por dependencias de FK | Vaciar el destino **siempre**, no sólo cuando creó el esquema |
| `OVERRIDING SYSTEM VALUE` para conservar los `id` | Envolver todo en **una sola transacción** |
| `setval` para dejar las secuencias donde van | Leer el origen con un **snapshot consistente** |
| Chequear la versión del destino (≥ 12) | Registrar **de cuándo son los datos** |
| Comparar columnas de origen y destino | Salir con código ≠ 0 si algo falla |
| La convención de simulación y `--confirmar` | |

`mudar-base.mjs` es una herramienta de **mudanza de una sola vez**: vacía el destino sólo
si creó el esquema en esa misma corrida, porque sobre una base que ya existía quien decide
qué se borra es una persona. Esa decisión está bien para lo que fue escrito y es justo lo
contrario de lo que un espejo necesita.

**Lo de la columna izquierda no se copió: se mudó.** Está en `herramientas/pg-comun.mjs` y
lo usan las dos. El que no podía quedar duplicado era el orden topológico sobre las FK: es
la única parte con una idea adentro, y el día que alguien agregue una tabla, una de las dos
copias se entera y la otra falla a mitad de una carga con un error de FK que no explica
nada.

---

## Las cuatro piezas

### 1. `herramientas/espejo.mjs`

```
ESPEJO_URL=<url del hosting> node --env-file-if-exists=.env.local herramientas/espejo.mjs
ESPEJO_URL=<url del hosting> node --env-file-if-exists=.env.local herramientas/espejo.mjs --confirmar
ESPEJO_URL=<url del hosting> node --env-file-if-exists=.env.local herramientas/espejo.mjs --completo --confirmar
ESPEJO_URL=<url del hosting> node --env-file-if-exists=.env.local herramientas/espejo.mjs --dias=30 --confirmar
```

Origen: el `DATABASE_URL` que ya tiene el servidor. Destino: `ESPEJO_URL`. Sin
`--confirmar` cuenta filas de los dos lados y dice qué haría, igual que las migraciones.

Por defecto manda la **ventana**: las tablas maestras enteras más los últimos 90 días de
producción. Con `--completo` manda todo, que es lo que corre de madrugada y lo que hay que
usar la primera vez.

El orden importa y cada paso está por una razón:

1. **Comparar los esquemas.** Si no coinciden, parar y decir que hay que correr
   `mudar-base.mjs --solo-esquema` contra el hosting. Un espejo que arranca contra un
   esquema viejo falla a mitad de camino, que es el peor momento.
2. **Leer el origen en `REPEATABLE READ`.** Sin esto, la copia puede llevarse la cabecera
   de un pedido y no sus líneas, porque alguien lo cerró entre una consulta y la
   siguiente. Un pedido a medias en el informe es indistinguible de un error de datos.
3. **Escribir el destino en UNA transacción**, en orden de dependencias, y según el modo:
   - **ventana** — maestras con `TRUNCATE` + recarga (son ~150 filas y **sí** admiten
     borrados: `marcas_familias` se vacía al editar una marca y la migración 010 borró
     operarios); producción con `INSERT ... ON CONFLICT (client_id) DO UPDATE`.
   - **completo** — `TRUNCATE ... RESTART IDENTITY CASCADE` de todo y recarga entera.

   Después, los `setval`, el sello de estado y `COMMIT`.
4. **Ante cualquier error, `ROLLBACK`.** El espejo queda con la versión anterior entera.
   Una copia vieja es un problema; una copia a medias es un desastre.

**Por qué una transacción y no "vaciar y después llenar":** `TRUNCATE` toma un lock
exclusivo, así que quien esté leyendo un informe **no ve la base vacía** — espera unos
segundos y recibe la versión nueva. Sin transacción, hay una ventana real en la que la web
muestra que la fábrica no produjo nada.

**Por qué `upsert` y no `DELETE` del rango + recarga:** las claves foráneas. Borrar un
`pedido` se lleva puestas sus líneas y sus pesadas por `CASCADE`, y si el envío de esas
filas falla a mitad quedan huérfanas. El `upsert` no borra nunca nada.

### CORRECCIÓN 1: la clave del upsert es `id`, no `client_id`

Este documento decía "upsert por `client_id`". **No se puede: `pedido_lineas` y
`mediciones_tanque` no tienen `client_id`.** La primera es hija de `pedidos` y la segunda
se carga desde una sola pantalla, así que ninguna de las dos necesitó nunca idempotencia
de tablet, que es para lo que existe esa columna.

Se usa la **clave primaria**, leída del catálogo. Y no es un atajo: los `id` se copian
verbatim con `OVERRIDING SYSTEM VALUE`, son `GENERATED ALWAYS AS IDENTITY` —así que no se
reusan—, las filas de producción no se borran, y por lo tanto **un `id` identifica la
misma fila en la planta y en el espejo, para siempre**. De paso, salir del catálogo hace
que `marcas_familias`, que tiene clave compuesta y es *toda* clave, entre sin un caso
especial: ahí el upsert es `DO NOTHING`, porque no hay ninguna columna que pisar.

### CORRECCIÓN 2: las maestras NO se pueden vaciar con TRUNCATE

Este documento decía "maestras con `TRUNCATE` + recarga". **Eso borraría toda la
producción del espejo.** `TRUNCATE productos` sin `CASCADE` falla porque hay FK
apuntándole, y con `CASCADE` se lleva puestos `registros_pallet`, `pedido_lineas` y todo
lo que cuelgue. En modo ventana no hay ninguna versión de esa frase que sea segura.

Lo que hace el espejo es **upsert de todas las maestras, y después borrar del espejo las
filas que ya no están en el origen**, en orden inverso de FK —hijos antes que padres— para
que nada se borre mientras algo recién llegado todavía lo apunta. Son unas 150 filas: el
costo es irrelevante y la semántica queda igual a la del `TRUNCATE` que no se puede hacer.

Y hace falta de verdad: `marcas_familias` se vacía y se vuelve a llenar cada vez que se
edita una marca, y la migración 010 borró operarios. Sin ese borrado, una marca que dejó
de hacer yogur lo seguiría haciendo en el espejo para siempre.

### La ventana de los pedidos es por PEDIDO, no por fecha de cada tabla

`pedido_lineas` no tiene ninguna fecha, y un peso cargado hoy puede colgar de una línea de
un pedido de hace cuatro meses. Recortar cada tabla por su propia fecha dejaría líneas
huérfanas, o peor: las mandaría sin su pedido y la FK las rebotaría a mitad de la
transacción.

Entonces el recorte se decide **a nivel pedido** —creado, armado, facturado o anulado
dentro de la ventana, **o** con algún peso o cantidad reciente— y sus líneas, pesos y
cantidades viajan completos detrás de él. Un pedido entra entero o no entra.

### 2. La tabla `espejo_estado` (migración 016)

Una sola fila:

| Columna | Para qué |
|---|---|
| `datos_hasta` | el `now()` **del origen**, leído dentro del snapshot |
| `copiado_en` | cuándo terminó de escribirse la copia |
| `filas` | total copiado — si un día baja de golpe, algo pasó |
| `modo` | `ventana` o `completo` |
| `completo_en` | cuándo corrió la **última copia completa** |
| `origen` | qué máquina lo mandó |

`completo_en` existe porque es el único dato que delata la falla silenciosa de este
diseño: si la tarea de las 03:00 lleva una semana rota, las corridas horarias siguen
andando y nadie se entera de que las anulaciones viejas dejaron de llegar.

`datos_hasta` y no `copiado_en` es lo que el informe tiene que mostrar: lo que le importa
a quien lee es **hasta qué momento está completo el dato**, no cuánto tardó el envío.

### 3. El rol de sólo lectura en el hosting

```sql
CREATE ROLE belgrano_lectura LOGIN PASSWORD '...';
GRANT CONNECT ON DATABASE espejo TO belgrano_lectura;
GRANT USAGE  ON SCHEMA public TO belgrano_lectura;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO belgrano_lectura;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO belgrano_lectura;
```

El sitio web se conecta con **ese** rol. El espejo se conecta con el dueño.

**Esto no es una formalidad, es la trampa principal del diseño.** Si alguien entra a la
web y carga un pedido, a la hora siguiente el espejo lo borra sin avisar: trabajo perdido
y nadie entiende por qué. Esconder los botones no alcanza —una pantalla vieja en caché, un
link guardado, alguien con la URL— así que el `INSERT` tiene que **fallar de verdad** del
lado de la base.

Arriba de eso va una bandera `SOLO_LECTURA=1`, que no es la garantía sino la cortesía:
convierte un error de permisos de PostgreSQL en una frase que explica que esa copia es
para mirar y dónde se carga de verdad.

**Está construida, y con ella no hace falta escribir un segundo sitio.** Es
`server/solo-lectura.js`: un middleware que rechaza con 403 todo lo que no sea `GET`,
`HEAD` u `OPTIONS`. O sea que el informe de afuera es **este mismo sistema**, levantado
contra el espejo:

```
SOLO_LECTURA=1 DATABASE_URL=<url del espejo> node server/index.js
```

Es un solo middleware y no una marca en cada ruta porque son 51 endpoints y la regla es
una sola —lo que no es `GET`, escribe—. Una lista endpoint por endpoint es exactamente la
clase de cosa que queda incompleta el día que se agrega el 52, y el que falte sería el que
deja cargar sobre una base que se borra sola cada hora.

### 4. La tarea programada en la planta

Dos tareas, con el mismo molde que `FabricaBelgrano-backup`:

| Tarea | Cuándo | Modo |
|---|---|---|
| `FabricaBelgrano-espejo` | cada hora, 06:00 a 22:00 | ventana |
| `FabricaBelgrano-espejo-completo` | 03:00 | `--completo` |

La horaria sólo en horario de planta: de madrugada no hay nada nuevo que copiar, y la
completa de las 03:00 deja el espejo al día igual.

Las dos corren `instalar/espejo.ps1`, que es el envoltorio. Hace tres cosas que la tarea
programada no sabe hacer: encontrar `node.exe` (la tarea corre como SYSTEM, que tiene otro
PATH), dejar un log en `data/logs/espejo.log`, y **no pisarse con la otra tarea**.

Lo último es un candado de archivo y no un detalle: la copia completa de las 03:00 puede
tardar minutos, y `MultipleInstances IgnoreNew` cubre que una tarea no se solape consigo
misma pero no que la ventana de las 06:00 arranque encima de la completa. Las dos escriben
el mismo espejo adentro de una transacción; la segunda se quedaría esperando el lock sin
aportar nada, y encima dejaría el sello con un `datos_hasta` más viejo que el que ya había.

Un detalle que apareció probándolo: la salida de `node` va a un archivo aparte y recién al
final se pega al log. Con `>> log` directo, el log queda **tomado en exclusiva durante
toda la copia** —medido: minuto y medio— y entonces la tarea que se encuentra el candado
puesto no puede escribir que se salteó. Se perdía justo el renglón que hace falta para
entender por qué una corrida no está.

`planta.ps1` registra las dos tareas **sólo si hay un `ESPEJO_URL` en `.env.local`**. Si
no, serían dos tareas que fallan cada hora para siempre: el Programador de tareas se llena
de rojo, y lo rojo que siempre está rojo deja de significar algo.

`ESPEJO_URL` va al `.env.local` del servidor. No entra al repo (`.gitignore` lo cubre) ni
al paquete de la fábrica (el verificador de `armar-paquete.ps1` aborta si aparece).

---

## Cómo se pone en marcha, en orden

El orden importa: cada paso supone el anterior.

1. **Probar la salida.** `4-PROBAR-CONEXION.cmd` en el servidor de planta. Si el 6432
   está bloqueado, nada de lo que sigue sirve y hay que ir al plan B de abajo.
2. **Crear la base y el rol en el hosting**, con el SQL de la pieza 3.
3. **Armar el esquema del espejo**, una sola vez:
   `DESTINO=<url> node herramientas/mudar-base.mjs --solo-esquema --confirmar`
4. **El primer envío, completo, a mano y mirándolo:**
   `ESPEJO_URL=<url> node herramientas/espejo.mjs --completo --confirmar`
5. **Poner `ESPEJO_URL` en el `.env.local`** del servidor y volver a correr `planta.ps1`,
   que recién entonces registra las dos tareas.

El paso 4 no es una formalidad. **El espejo se niega a correr una ventana contra una base
que nunca recibió una copia completa**, porque una ventana de 90 días sobre una base vacía
no deja un informe incompleto: deja uno equivocado, que dice que la fábrica empezó a
producir hace tres meses.

---

## Qué se probó, y qué no

Probado el 16/12 contra PostgreSQL 16 en Docker, con dos bases —origen y espejo— armadas
con las mismas migraciones que la planta. Catorce afirmaciones, todas verdes:

- La ventana trae lo reciente y **no** trae lo viejo e intacto.
- Una **anulación de hace 200 días** llega igual (entra por `anulado_en`).
- Una recepción que **pasó hace 200 días pero se tecleó hoy** llega (entra por
  `registrado_en`).
- Un **movimiento de maduración de hoy sobre una tina de hace 200 días** llega, y su FK se
  resuelve contra la tina que ya estaba copiada. Es el caso real del queso.
- Un pedido viejo entra si lo armaron hoy **o si le cargaron una pesada hoy**, y no entra
  si nadie lo tocó.
- Los `id` son **los mismos** de los dos lados, y las secuencias quedan donde van.
- Una fila borrada de una maestra **se borra también en el espejo**.
- Los **dos puntos ciegos** se comportan como dice la tabla de más arriba: la ventana no
  los ve, la copia completa los corrige.
- Una falla a mitad de camino deja el espejo **exacto como estaba**, sello incluido.
- Un esquema desparejo se rechaza antes de mandar un solo byte.
- Las dos tareas a la vez: la segunda se saltea y **lo deja escrito en el log**.
- Los códigos de salida son distintos de cero cuando corresponde, que es lo único que mira
  el Programador de tareas.

**Lo que NO está probado y hay que mirar el primer día:** el espejo nunca corrió contra el
hosting de verdad. Falta la red, falta el certificado —un hosting compartido suele traer
uno autofirmado, y ahí la URL termina en `?sslmode=no-verify`—, y falta ver cuánto cambian
los tiempos con latencia de por medio. También falta ver el primer envío completo sobre
los datos reales de la planta.

Dos bugs aparecieron al probarlo, y los dos eran del tipo que no se encuentra leyendo:
un `OR` sin paréntesis que hacía que la paginación no avanzara nunca —un bucle infinito
que contra una base real no se distingue de "está tardando"— y `marcas_familias`, que al
ser *toda* clave primaria no tenía ninguna columna para pisar en el upsert.

---

## Lo que hacía falta averiguar antes de escribir código

**¿La fábrica puede salir al puerto 6432?** El PostgreSQL del hosting escucha ahí, no en
el 5432 ([13-base-en-el-hosting.md](13-base-en-el-hosting.md)). Muchas redes dejan salir
sólo 80 y 443.

Desde el servidor de planta, y ya no a mano: **`4-PROBAR-CONEXION.cmd`**, que está en el
paquete de instalación para que lo corra Alexis y deje un `CONEXION.txt`. Prueba que el
DNS resuelva, que el 6432 conteste, y el 443 contra un servidor web cualquiera como
control —para distinguir "este puerto está bloqueado" de "esta máquina no sale a
internet", que se arreglan distinto—.

Es lo único que puede tirar abajo este diseño, y se prueba en treinta segundos.

> Probado desde la máquina de desarrollo el 15/12: el 6432 del hosting **contesta** en
> 266 ms. Eso dice que el hosting está vivo y acepta conexiones de afuera; **no** dice
> nada sobre el firewall de la fábrica, que es la red que importa.

**Si está bloqueado**, el plan B es empujar por HTTPS: la planta manda las tablas
comprimidas por `POST` a un endpoint del sitio, que las aplica en la misma transacción.
Más código y un endpoint más que proteger, pero el 443 pasa siempre. Todo lo demás del
diseño queda igual.

---

## Lo que NO resuelve, dicho ahora

**No es sincronización en dos direcciones.** Nadie carga nada desde afuera. Si algún día
Andrés tiene que facturar desde su casa, esto no se amplía: se reemplaza por otra cosa, y
hay que resolver qué pasa cuando el mismo pedido se toca de los dos lados. Es un proyecto
bastante más grande.

**No es un backup con historia.** El espejo tiene el estado de ahora, no el de la semana
pasada. Si alguien borra algo por error en la planta, a la hora siguiente está borrado
también en el espejo.

**No sirve para ver la producción del minuto.** Con una copia por hora, el informe web
siempre va a estar hasta una hora atrás de lo que muestra el tablero de planta. Por eso el
sello de fecha no es decorativo: sin él, dos personas mirando pantallas distintas discuten
números que son los dos correctos.

---

## La medición, porque sin números esto se discute de oído

Hecha el 19/11/2026 contra un PostgreSQL 17 descartable, con **tres años de producción a
ritmo pleno**: 659.000 filas, 107 MB. Los volúmenes salen del dominio (16 recepciones,
30 pallets, 20 registros de yogur, 8 tinas, 16 movimientos por etapa y 10 pedidos de 5
líneas por día, con 500 pesadas pieza por pieza, que es de lejos la tabla que manda).

| | Filas | Tiempo |
|---|---|---|
| Copia completa, 3 años | 659.000 | **2 min 07 s** |
| Ventana de 90 días | 62.120 | **17,5 s** |

Las dos medidas son **en la misma máquina, sin red**. Contra el hosting hay que sumar
latencia: los `INSERT` van en lotes de 500, así que la ventana son unos 125 viajes de ida
y vuelta más el traslado de los datos. Con eso, la corrida horaria debería quedar en el
orden del minuto o dos, y la completa de la noche bastante más.

### Vuelto a medir el 16/12, ya con el espejo escrito

Contra un PostgreSQL 16 en Docker, con 672.761 filas generadas con los mismos volúmenes:

| | Filas mandadas | Tiempo |
|---|---|---|
| `--completo` | 672.761 | **96 a 112 s** |
| ventana de 90 días | 54.900 | **27 a 84 s** |
| ventana de 30 días | 18.060 | **13 s** |

El rango es ruido de esta máquina, no del diseño: la misma ventana, con los mismos datos,
dio 27 s corrida sola y 84 s corrida desde la tarea programada con el log de por medio.
Lo que importa es que se confirma el orden de magnitud del plan y, sobre todo, **la forma
de la curva**: la completa crece con los años y la ventana no. Al año diez la ventana
sigue costando lo mismo.

Y confirma el consejo de la última sección: si algún día molesta, pasar de 90 a 30 días es
cambiar un número —`-Dias 30` en la tarea— y cuesta la mitad.

El dato que decide no es ninguno de los dos tiempos, sino la forma de la curva: **la
copia completa crece con los años y la ventana no.** Al año diez la ventana sigue
costando 17 segundos.

El primer envío sí copia todo, y conviene correrlo a mano una vez en vez de dejar que
la primera tarea programada se lo encuentre de sorpresa.

## Si algún día la ventana tampoco alcanza

Los síntomas van a aparecer en este orden:

1. La corrida horaria pasa del par de minutos.
2. Alguien ve un informe trabado unos segundos mientras se escribe el espejo.
3. La copia completa de la noche no termina antes de que empiece la producción.

Lo primero que conviene tocar es **el tamaño de la ventana**, que es un número y no un
rediseño: 90 días es generoso a propósito, y 30 cubre lo mismo si la copia de la noche
sigue estando.

Después, para la copia completa: **cargar en un esquema nuevo y rotar**
(`ALTER SCHEMA ... RENAME`), que bloquea un instante en vez de todo el copiado.

Lo último de todo sería el incremental de verdad, con una columna `actualizado_en`
mantenida por disparadores en cada tabla. **No conviene agregarla hoy:** es complejidad
permanente en el esquema de producción para un problema que la ventana ya resuelve.
