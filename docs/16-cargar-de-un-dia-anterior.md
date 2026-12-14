# Cargar algo de un día anterior

**Estado:** implementado el 2026-12-13, en los seis sectores. Falta decidir una cosa (ver
el final).

## El pedido

Audio de Alexis del 2026-12-08, transcripto en
[`../requerimientos/nuevos pedidos y feedback dic 26/transcripciones/085149ogg-large.md`](../requerimientos/nuevos%20pedidos%20y%20feedback%20dic%2026/transcripciones/085149ogg-large.md):

> El tema de los quesos, por ejemplo, a los chicos les pasó que se olvidaron de anotar la
> última tina y me la anotaron hoy, ¿viste? La de ayer, y me la anotaron hoy. (…) ¿Cómo
> es? Tendrían que poder volver a marcar, por ejemplo, el día anterior y cargar una tina
> nueva o algo que se hayan olvidado cargar. Obviamente que se guarda la fecha de
> modificación, pero tendrían que poder hacerlo.

Tres cosas de esa cita decidieron el alcance:

1. **"o algo que se hayan olvidado cargar"** — no es sólo la tina. El pedido es por
   cualquier registro olvidado, así que va en los **seis** sectores y no sólo en quesería.
2. **"obviamente que se guarda la fecha de modificación"** — no lo pide, lo da por
   sentado. De ahí sale `registrado_en`.
3. **"el día anterior"** — el día, no la hora. Nadie se acuerda el lunes de que la tina
   del viernes salió 15:40.

## Qué estaba pasando mientras tanto

Lo cargaban igual, con la fecha de hoy. Eso **no pierde el dato: lo mueve**. Ayer queda
corto, hoy queda largo, los dos días quedan mal para siempre y nada en la pantalla deja
rastro de que pasó. Es el mismo patrón que el saladero inventando movimientos para sacar
tinas de una lista (ver [12-circuitos-del-queso.md](12-circuitos-del-queso.md)): cuando la
pantalla no deja hacer lo correcto, la gente hace lo que puede y la base se ensucia en
silencio.

## Cómo quedó

### En la tablet

Un botón en el encabezado de los seis sectores, al lado de "Cambiar", que dice **Hoy**.
Tocándolo se abre un paso con hoy y los seis días anteriores, más un calendario para lo
que esté más atrás.

Cuando el día elegido **no** es hoy, el botón se pinta con los colores de aviso, el día
aparece en las migas y el título del historial pasa de "Hoy" a "sábado 12/12". Es el
mismo criterio que en recepción: una tablet que quedó con la fecha del sábado y nadie lo
nota mete toda la semana en el día equivocado, así que tiene que ser imposible no verlo.

**Vuelve sola a hoy en cada reinicio completo**, junto con el nombre del operario y por la
misma razón: son puestos compartidos amurados a la pared. Cargar dos cosas de ayer cuesta
dos toques más; no volver sola cuesta un día entero mal fechado. El DESHACER sí conserva
el día, porque ahí es la misma persona corrigiendo lo que acaba de cargar.

El código vive una sola vez en [`public/dia.js`](../public/dia.js), que además inyecta el
botón y el paso: seis copias en HTML serían seis lugares donde se desincronizan.

### La hora de un registro atrasado

Se guarda el **mediodía** del día elegido. Las 12 y no las 00 porque una medianoche se
corre de día con cualquier diferencia de huso o de reloj.

La hora real se pierde, a conciencia. Pedírsela a alguien que ya se olvidó de cargar el
registro es pedirle que invente un número que después se lee como medido. Por eso la
pantalla de confirmación, cuando el día no es hoy, **muestra el día y no la hora**: un
"12:00" grande en verde es exactamente lo que alguien lee como un dato.

### En el servidor

Los seis `POST` aceptan un campo `fecha` opcional, validado igual en todos
(`diaElegido` en [`server/index.js`](../server/index.js)):

* no futura, con 6 h de tolerancia por el reloj de la tablet;
* no más de **30 días** atrás.

El tope no es técnico: esto es para el olvido de ayer o del fin de semana. Lo más viejo se
corrige desde el escritorio, mirando el historial.

`fecha` **no** reusa `fecha_hora_cliente` aunque las dos muevan la misma columna. Ese
campo significa "esto se cargó sin red y la hora la puso la tablet", y por eso marca el
registro como `offline`. Una tina de ayer tipeada hoy con la tablet conectada no es
offline, y decir que sí sería mentir sobre de dónde salió el dato. Es la misma decisión
que ya se había tomado con `fecha_entrega` en recepción.

### `registrado_en`

Columna nueva en las seis tablas de sector (`registros_pallet`, `registros_yogur`,
`tinas`, `movimientos_saladero`, `movimientos_maduracion`, `movimientos_envasado`).
`recepciones` ya la tenía desde el primer día, por la leche del fin de semana.

Guarda **cuándo se tecleó**, que desde ahora no es lo mismo que cuándo pasó. Sin ella, una
tina de ayer cargada hoy sería un dato que alguien movió y nadie puede auditar; con ella
es un dato trazable.

Queda en **NULL para todo lo anterior al 13/12/2026**, y no se rellena copiando
`fecha_hora`. Sería cierto —hasta esta semana no había otra forma de cargar nada— pero un
valor copiado se lee después como un hecho registrado, y no lo es. NULL dice lo que
realmente sabemos. Mismo criterio con el que la acidez quedó vacía en las recepciones
viejas.

Migración: [`migraciones/012-cargar-de-un-dia-anterior.js`](../migraciones/012-cargar-de-un-dia-anterior.js).

### Dos cosas que había que cuidar

**Un movimiento no puede ser anterior a su tina.** Saladero, maduración y envasado cuelgan
de una tina; con fechas a mano, se podía registrar que un queso entró a la sal antes de
existir. Se rechaza con 409. La comparación es por **día de fábrica** y no por instante,
porque la hora de un registro atrasado es inventada: exigir que el movimiento sea
posterior al minuto exacto de la tina rechazaría una tina de las 14 con su entrada a la
sal cargada para ese mismo día, que es correcta.

**Los días de cámara se cuentan hasta la salida, no hasta hoy.** `dias_reales` se congela
al salir de la cámara. Si la salida del viernes se carga el lunes, el queso maduró lo que
maduró; contra la fecha de hoy parecería que maduró tres días de más. Se verificó con una
tina completa cargada toda atrasada: entró a cámara hace 18 días, salió hace 3,
`dias_reales = 15`.

## Lo que falta decidir

Audio de Leandro del 8/12, respondiendo a Alexis: la propuesta era **restringir a los
operarios a hoy** y dejar que sólo el administrador corrija días pasados.

Está implementado al revés: **cualquiera que esté frente a la tablet puede elegir el
día**, con el tope de 30 días. La razón es que el pedido original es de los operarios
("tendrían que poder volver a marcar el día anterior") y que hoy no existe un modelo de
permisos en las pantallas de planta — el DESHACER de 60 segundos se eligió en su momento
justamente para cubrir el error real sin tener que definir uno.

Si se decide limitarlo, el cambio es chico y está acotado a `public/dia.js`: dejar la
lista de días en "Hoy" salvo que la tablet esté marcada como de escritorio. **Conviene
hablarlo con Alexis antes de tocar nada.**

## Qué todavía no se ve en ningún lado

`registrado_en` se guarda pero **no lo muestra ninguna pantalla**. La pantalla de consulta
ya tiene la columna donde iría —la que marca `offline`— así que sumar una marca de
"cargado tarde" es barato. No se hizo en este cambio porque hacerlo sólo para lechería,
que es la única con pantalla de consulta, dejaría cinco sectores con el dato invisible.
