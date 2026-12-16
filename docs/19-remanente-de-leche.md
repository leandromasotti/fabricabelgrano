# El remanente de leche en el tanque

> *"Cuando se está registrando un queso, agregar la posibilidad de descontar los litros
> de leche que se usaron. Sería como la receta, y cada producto va a tener sus litros de
> leche. Con eso, lo que nos está pidiendo Alexis es que en el tablero de control vayamos
> teniendo el remanente de leche que hay en la fábrica, y a medida que se van haciendo
> quesos se va descontando. El lunes cuando arranca la semana ellos quieren conocer cuál
> es el remanente que tienen, para tomar medidas."*
> — 14/12/2026

Un número en la pared: **cuántos litros de leche cruda quedan**. Suena simple y la cuenta
lo es. Lo que no es simple es que el número sea confiable, y de eso trata casi todo lo
que sigue.

---

## Las tres decisiones que definen el número

### 1. La receta es por TINA, no por pieza

En quesería cada registro es **una tina**. Lo que varía es cuántas piezas salen de ella
—el esquema lo dice desde el primer día:

> *"Variable por tina: 117 / 120 / 124 según la altura de la masa. El sistema no puede
> asumir un rendimiento fijo."*

Si la receta fuera por pieza, la tina que **rindió mejor** descontaría más leche. Es al
revés de lo que pasó: misma leche, más quesos.

```
ABM de quesos:  Cremoso · 5000 L por tina

Se registra:  1 tina de Cremoso, 122 piezas   →  descuenta 5000 L
Se registra:  1 tina de Cremoso, 117 piezas   →  descuenta 5000 L
```

### 2. El saldo arrastra de un día al otro

"Entró hoy menos consumido hoy" el lunes a las siete de la mañana da **cero**, que es
justo la hora a la que lo quieren mirar. La leche que llegó el sábado está en el tanque.

### 3. Hay que medir el tanque, y eso no es un parche

Un saldo que arrastra acumula todo lo que **no pasa por ninguna pantalla**: la crema que
se separa, las mermas, la leche que se vende cruda, lo que no se cargó. Ninguna de esas
cosas es un error del sistema y ninguna se puede deducir.

Sin un punto de apoyo, el número se despega de la realidad y en unas semanas nadie lo
mira más. Medir el tanque es cómo se lo vuelve a sincronizar: alguien mira la varilla,
carga el número, y la cuenta arranca de ahí.

**El historial de mediciones es el dato interesante.** La diferencia entre lo que decía
el sistema y lo que había de verdad es la única forma de distinguir una pérdida real de
una receta que falta cargar.

---

## Qué descuenta

| | De dónde sale | Hace falta cargar algo |
|---|---|---|
| **Quesería** | `tipos_queso.litros_leche_por_tina` × tinas | sí, la receta de cada queso |
| **Lechería** | `registros_pallet.litros` × `productos.litros_crudos_por_litro` | sí, el factor de cada leche |
| **Yogur** | `productos.litros_leche_por_unidad` × unidades | sí, la receta de cada yogur |

Son los tres lugares donde la leche sale del tanque para convertirse en algo. **Si
faltara uno, el remanente quedaría alto** —diría que hay leche que no hay— y sobre ese
número se deciden compras.

### Un litro de leche cruda no es un litro de sachet

Durante las primeras versiones, lechería descontaba **los litros del pallet y nada más**.
El razonamiento parecía sólido y está escrito en los comentarios de la época: *"la leche
envasada ya tiene sus litros, ponerle una receta los contaría dos veces"*.

Era falso, y lo levantó Leandro el 15/12/2026:

> *"Un litro de leche que entra en leche cruda no es el litro de leche que sale en
> sachet, hay una diferencia y eso se define por una fórmula, que quizás podría variar
> entre leche entera, pasteurizada y descremada."*

Los litros de un pallet son litros de **producto envasado** —`envases.litros_por_pallet`
es bultos × unidades × litros por unidad— y entre el tanque y el sachet se pierde: en las
cañerías, en el arranque y la parada de la línea, en el descarte de las primeras
unidades.

El error iba **siempre para el mismo lado**: el remanente quedaba alto. Y como es un
porcentaje, no se nota en un día. Se nota a fin de mes, cuando el tanque medido no
coincide con el calculado y no hay forma de saber cuál de los dos está mal.

**Por qué el factor va por litro envasado y no por unidad.** El sachet de un litro, el de
medio y la botella son tres formatos del mismo producto, y el operario los elige pallet
por pallet. Un factor por litro vale para los tres. Uno por unidad habría que cargarlo
para cada combinación de producto y envase, y volver a cargarlo el día que aparezca un
formato nuevo.

**Por qué va por producto y no por familia.** En la entera lo que falta se perdió. En la
descremada **no se perdió: se fue como crema**, así que su factor es bastante más alto
sin que el proceso sea peor. Largavida, si es UHT, tiene lo suyo.

> **Ojo para el día que se registre la crema como producto.** Esos litros de leche cruda
> ya se descontaron acá, dentro del factor de la descremada. Contarlos otra vez
> descontaría la misma leche dos veces. Hoy no pasa —los productos de leche son Entera,
> Descremada y Largavida— pero queda dicho antes de que el número no cierre.

**El piso de 1 no es un capricho.** De un litro de leche cruda no sale más de un litro
envasado, así que el `CHECK` arranca en 1 en vez de en "mayor que cero". Ese piso existe
para atajar el error más probable de todos: cargar **0,95 pensando en "95% de
rendimiento"**, que es como se habla en planta. El número que va en el campo es el
recíproco, 1,053. El ABM lo marca en rojo mientras se escribe y la base lo rechaza.

**De dónde salen los números.** Los tiene que decir planta, al menos para arrancar. Pero
se pueden *medir*: con el tanque medido unas semanas, la diferencia entre lo medido y lo
calculado **es** la pérdida de proceso. Conviene empezar con lo que diga planta y
corregirlo con eso.

---

## Lo que falta se dice, no se asume cero

Un queso sin receta descuenta **cero**, y mirando sólo el total eso no se distingue de
"este queso no lleva leche".

Por eso:

- la columna es **NULL**, no cero, y el servidor **rechaza el cero** al cargar la receta;
- también rechaza lo que *se convertiría* en cero al guardarse —la columna de la tina
  guarda dos decimales, la del yogur tres— porque `0,0001` es mayor que cero y
  quedaría guardado como `0,00`. Eso sería lo peor de los dos mundos: una **receta
  fantasma**, que no figura entre las que faltan y descuenta cero;
- el ABM muestra `falta: L por tina` en amarillo en los que no la tienen;
- la pantalla de leche cruda dice **"El remanente está incompleto"** y lista cuáles;
- **el tablero de pared también**, pegado al número:

```
QUEDA EN EL TANQUE
33.333
litros de leche cruda
medido el 14/12 · hoy se usaron 11.365 L
falta la receta de Cremoso Extra, Mozzarella barra, Mozzarella cilindro y 14 más:
esa producción no descuenta
```

Un remanente al que le falta la receta del cremoso es un número que todavía no sirve, y
eso tiene que verse **donde se lo lee**, no en una pantalla de configuración.

Las tres familias van en el mismo aviso. Al que mira la pared no le cambia nada si lo que
falta es la receta de un queso o el factor de la leche: lo que tiene que entender es que a
ese número le falta algo para ser cierto. En la pantalla de leche cruda sí se separan,
porque ahí lo que importa es **qué hay que ir a hacer** —y los pallets ya cargados que no
descontaron se cuentan aparte, porque ese número vuelve a su lugar solo en cuanto se
cargue el factor.

---

## El vacío significa algo distinto en cada campo

Son campos de números y el vacío se lee distinto en cada uno. No es un descuido:

| | vacío significa | mínimo | se guarda |
|---|---|---|---|
| **receta de queso o yogur** | "todavía no se sabe" | lo más chico que no redondee a cero | `NULL`, y aparece entre los que faltan |
| **factor de leche** | "todavía no se sabe" | **1**, por física | `NULL`, y sus pallets no descuentan |
| **medición de tanque** | nada — se rechaza | 0, que es un valor legítimo | el cero se acepta, pero escrito a propósito |

La medición es el punto de apoyo de toda la cuenta, y el cero es un valor legítimo (un
tanque vacío un lunes a la mañana). Por eso no puede aceptarse un formulario en blanco:
una vez guardado no hay forma de distinguir *"no puse nada"* de *"no hay leche"*.

El factor de la leche es el único con **piso y techo** en vez de sólo "mayor que cero", y
por eso rechaza el `0,95` del rendimiento dado vuelta. Las otras dos recetas no pueden
tener un piso así: media décima de litro por tina es raro, pero no imposible.

## La cuenta, entera

```
            última medición del tanque
          + leche cruda recibida desde entonces
          − quesería  (tinas × receta)
          − lechería  (litros envasados × factor de leche cruda)
          − yogur     (unidades × receta)
          ─────────────────────────────────────
          = queda en el tanque
```

El corte es por **`fecha_hora`** y no por cuándo se tecleó. La diferencia importa: si
alguien mide el tanque a las 10 y a las 11 carga una tina de ayer, esa leche **ya estaba
descontada** en lo que se midió. Contarla otra vez sería descontarla dos veces.

**Sin ninguna medición cargada no hay remanente, y el sistema no contesta un número.**
Las dos pantallas dicen *"falta medir el tanque"* y la pared muestra una raya.

Arrancar del principio de los tiempos con el tanque vacío era la otra opción, y da un
negativo enorme: la base trae meses de pallets y de tinas descontando contra una nada.
La primera vez que esto se instala, la pared diría `QUEDA EN EL TANQUE -196.038 litros`
—ese es el número real que dio la base de desarrollo— y una cifra así quema la confianza
en el remanente antes de que exista. Un cero sería igual de malo: cero es un dato, y
antes de medir no lo hay.

---

## Dónde está cada cosa

| Qué | Dónde |
|---|---|
| La cuenta y sus endpoints | [`server/leche.js`](../server/leche.js) |
| Cargar las recetas | `/app/maestros` → Quesos y Productos |
| Ver el saldo y medir el tanque | `/app/leche-cruda`, panel de arriba |
| El número en la pared | `/tablero.html`, al lado de "Entró hoy" |
| Apagar la sección del tablero | `/app/pantallas` |

---

## Los dos pasos que hay que hacer en planta

Después de actualizar, **el remanente todavía no sirve**. Faltan dos cosas que no son
software:

1. **Cargar las recetas** en `/app/maestros`. Son 16 quesos activos y los yogures. Cada
   queso sin receta es producción que no descuenta.
2. **Medir el tanque una vez**, en `/app/leche-cruda` → *Medir el tanque*. Conviene un
   lunes temprano, antes del primer camión.

Después alcanza con **volver a medir cada tanto** —una vez por semana es razonable— para
que la cuenta no se despegue.

---

## Lo que este número NO es

No es un inventario contable. Es una estimación que arranca de una medición y se corrige
con lo que el sistema sabe. Sirve para decidir *"¿compramos leche el lunes?"*; no sirve
para cuadrar con la balanza al litro.

La diferencia entre el saldo calculado y la medición siguiente es exactamente lo que el
sistema no ve. Mientras sea chica y estable, el número es bueno. Si crece, hay algo que
mirar: una receta mal cargada, producción que no se está registrando, o una pérdida.
