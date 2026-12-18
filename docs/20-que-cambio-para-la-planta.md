# Qué cambió en la planta — actualización del 18 de diciembre

Esto es para Alexis y para quien use las tablets. No hace falta saber nada de
programación para leerlo.

Cubre lo que entró entre el **14 y el 18 de diciembre**. Si algo de esto ya lo venían
viendo, es porque entró en una actualización anterior de esos mismos días.

> **Hay dos actualizaciones el 18.** La de la mañana ya está instalada. La de la tarde
> trae lo que Alexis pidió por audio al mediodía, y **hay que instalarla igual que la
> otra**: doble clic en `3-ACTUALIZAR.cmd`. Lo que entra con esa segunda está marcado
> abajo como *(nuevo el 18 a la tarde)*.

---

## Primero: tres cosas que hay que hacer a mano

El sistema ya está actualizado y andando, pero **hay una parte nueva que no funciona
hasta que alguien cargue unos datos**. No es una falla: el sistema prefiere decir "me
falta este dato" antes que mostrar un número inventado.

### 1. Cargar las recetas (lo más importante)

Hay una pantalla nueva que dice **cuánta leche queda en el tanque**. Para calcularlo, el
sistema necesita saber cuánta leche se lleva cada cosa que se produce. Eso se carga una
sola vez, en el escritorio, en **Maestros**:

| Dónde | Qué número va |
|---|---|
| **Quesos** | Litros de leche que lleva **una tina** de ese queso |
| **Productos (yogur)** | Litros de leche por **unidad** de yogur |
| **Productos (leche)** | Litros de leche **cruda** por cada litro envasado |

**La receta del queso es por TINA, no por pieza.** De una misma tina salen 117, 120 o
124 piezas según cómo quede la masa, pero la leche que entró es la misma. Si se cargara
por pieza, la tina que mejor rindió descontaría más leche, que es justo al revés de lo
que pasó.

> ### ⚠️ Cuidado con el número de la leche envasada
>
> Este es el que más fácil se carga mal, y conviene leerlo dos veces.
>
> En planta se habla de **rendimiento**: "de la entera sacamos un 95%". El número que va
> en el sistema **no es 0,95**. Es al revés: cuántos litros de leche cruda hacen falta
> para llenar un litro de sachet. Si el rendimiento es del 95%, el número que va es
> **1,053**.
>
> Siempre va a ser **1 o más**, nunca menos: de un litro de leche cruda no puede salir
> más de un litro envasado. El sistema no acepta un número menor a 1, justamente para
> atajar este error.
>
> La diferencia no es la misma en todos los productos. En la **descremada**, lo que falta
> ni siquiera se perdió: se fue como crema.

**Falta un dato que sólo puede dar la planta:** los números reales de **Entera**,
**Descremada** y **Largavida**. Los que hay cargados en la máquina de desarrollo son
inventados, para probar. Hay que preguntarle a producción cuántos litros de cruda lleva
cada litro envasado de cada una.

**Mientras una receta falte, esa producción no descuenta**, y el sistema lo dice en tres
lugares: en la pared, en la pantalla de leche cruda y en Maestros. Un queso sin receta
aparece en la lista de los que faltan. Eso es a propósito: un remanente al que le falta
la receta del cremoso es un número que todavía no sirve, y eso tiene que verse donde se
lo lee.

### 2. Medir el tanque una vez

En el escritorio, **Leche cruda → "Medir el tanque"**.

**Hasta que esto pase no hay remanente.** La pared va a mostrar una raya gris y la
pantalla va a decir "falta medir el tanque", en lugar de un número. Es a propósito: el
saldo necesita un punto de apoyo y el sistema no se lo inventa.

Conviene hacerlo **un lunes temprano, antes del primer camión**, que es cuando el tanque
está más quieto.

Después conviene **volver a medir cada tanto** —una vez por semana está bien—. La
diferencia entre lo que el sistema calculó y lo que se midió de verdad es el único dato
que distingue una pérdida real de una receta mal cargada.

### 3. La tablet compartida del yogur

Esa tablet tiene que abrir en esta dirección, con el `&sala=yogures` del final:

```
http://192.168.100.254:3000/planta.html?sectores=yogures,lecheria&sala=yogures
```

Es lo que hace que cuente **sólo los pallets armados en la sala del yogur**. Sin eso
vuelve a mostrar también los de la sala de leche, y el cartón del yogurtero dice 10
pallets cuando él hizo 1.

**Si esa tablet está instalada como aplicación** (con ícono propio, sin barra de
direcciones), hay que desinstalarla y volver a instalarla: la dirección de arranque se
congela al instalar y no se actualiza sola.

---

## Lo nuevo que van a ver

### Cuánta leche queda en el tanque

Es el cambio grande. Lo pidió Alexis así: *"el lunes cuando arranca la semana, ellos
quieren conocer cuál es el remanente de leche que tienen, para tomar medidas"*.

Hasta ahora la pared mostraba cuánta leche **entró hoy**, que un lunes a las siete de la
mañana no sirve para decidir nada. Ahora hay un saldo, que **arrastra de un día al
otro**: la leche del sábado sigue en el tanque el lunes.

Descuentan los tres lugares por donde la leche sale del tanque: **quesería** por receta,
los **pallets de lechería** por su receta, y el **yogur** por receta.

### Se puede cargar lo que se olvidaron de anotar ayer

En los **seis sectores** (antes sólo lo podía recepción). Lo pidió Alexis: *"se
olvidaron de anotar la última tina y me la anotaron hoy. Tendrían que poder volver a
marcar el día anterior"*.

Hay un botón de día en el encabezado. Mientras el día elegido **no es hoy**, el botón se
pinta de aviso, el día aparece arriba y la lista de abajo muestra **ese** día.

Dos detalles que conviene saber:

- **Vuelve sola a hoy** en cada reinicio, junto con el nombre del operario y por la misma
  razón: son tablets compartidas. Una tablet que quedó en "jueves" y nadie lo nota cuesta
  un día entero mal fechado.
- **La hora de un registro atrasado no se pide**: se guarda el mediodía. Nadie se acuerda
  el lunes de que la tina del viernes salió 15:40, y pedir esa hora sería pedir un número
  inventado que después se lee como medido. Por eso el cartón verde, cuando el día no es
  hoy, muestra **el día** y no la hora.

El sistema guarda aparte **cuándo se cargó de verdad**, así que siempre se puede
distinguir lo que se anotó en el momento de lo que se anotó tres días después.

### La acidez se puede teclear en la planilla

El puesto que copia el ticket usa la pantalla de **planilla**, y ahí no había casilla
para la acidez: se veía si venía de la otra pantalla, pero no se podía escribir.

Ahora hay una tercera casilla al lado de litros y temperatura, con el mismo teclado. Es
**opcional**: lo que traba el guardado siguen siendo los litros.

**Cambió la cadena del Enter.** Antes era litros → temperatura → guardar. Ahora recorre
las tres y recién al final guarda. Pasar de largo la acidez cuesta un Enter de más, y es
a propósito: obligar a pasar por la casilla es lo que hace que el que sí midió no se la
olvide. Si la casilla ya tiene valor, la saltea.

Cada casilla dice su unidad —"°C temperatura", "°D acidez"— porque con dos casillas de
grados al lado, "grados" a secas no distingue una de la otra. Y **el aviso de acidez alta
sale mientras se carga**, no al guardar: ahí todavía se puede mirar el ticket y corregir.

### La tablet de yogures y lechería ya está en la lista

Antes había que saberse la dirección de memoria. Ahora aparece como una tarjeta más en
la pantalla de inicio.

### Lo que sobra al final de la producción, en yogures

*(nuevo el 18 a la tarde)*

Esto es lo que Alexis pidió: *"a veces me sale una caja con 10 litros, 20 litros... agarro
un cajón y lo meto todo en un cajón, entonces yo tendría que poder cargar esos 20 litros
solos"*.

Lo que sobra al final no son **cajas de menos**: es **una caja con menos adentro**. Hasta
ahora, en yogures el botón de corregir sólo dejaba decir cuántas cajas entraron, así que
ese sobrante no había manera de cargarlo.

Ahora el teclado de corrección pregunta **las dos cosas**. Para cargar una sola caja con
20 sachets:

1. En el cartón verde, tocar **"No fue un pallet completo"**.
2. Teclear **1** (la caja).
3. Tocar **"Cambiar unidades por caja"**.
4. Teclear **20**.
5. **LISTO**, y elegir por qué salió menos.

Se hace **de una sola vez**: lo que se teclea en la primera pregunta no se pierde al pasar
a la segunda. Lechería ya tenía este botón, pero también obligaba a hacerlo en dos vueltas;
ahora las dos pantallas funcionan igual.

Un detalle que cambió junto con esto: un pallet con todas sus cajas pero con **menos
unidades adentro de cada una** también cuenta como pallet corto, así que también pregunta
el motivo. Antes sólo preguntaba cuando faltaban cajas.

### Se puede anular una carga de yogur más tarde

*(nuevo el 18 a la tarde)*

Hasta ahora, una carga de yogur mal hecha sólo se podía deshacer **dentro de los 60
segundos**, desde la misma tablet. Pasado eso no había arreglo por ningún lado. Lechería
sí tenía dónde hacerlo; el yogur no.

En el escritorio hay una entrada nueva de menú: **Consulta de yogures**. Muestra las
cargas del día —con cuál salió corta y por qué— y tiene un botón **Anular** en cada una.
Las anuladas no desaparecen: quedan tachadas, para que se vea qué pasó.

**Ojo con una cosa:** esto todavía **no es** el "usuario administrador con clave" que
pidió Alexis. Por ahora la pantalla la puede usar cualquiera que entre al escritorio,
igual que la de lechería. Lo de la clave es un trabajo aparte y falta decidir si va a
corregir desde la computadora de la oficina o parado frente a la tablet en la planta.

### Se puede borrar lo que se cargó mal en Maestros

*(nuevo el 18 a la tarde)*

Si alguien crea un sabor, un cliente o un operario con el nombre mal escrito, hasta ahora
lo único que se podía hacer era darlo de baja: quedaba para siempre en la lista, en gris,
al lado de los buenos.

Ahora, **si nunca se usó**, aparece un botón **Borrar** y desaparece de verdad. Si ya
tiene producción cargada, ese botón **no aparece**: ahí sigue siendo dar de baja, que lo
saca de las tablets sin tocar el historial. Eso es a propósito — borrar algo que ya tiene
producción encima rompería los registros de meses anteriores.

---

## Lo que se arregló

**El botón "No fue un pallet completo" no se podía tocar.** Alexis lo reportó: *"la
opción de no fue pallet completo me la tapa, con la parte que dice 4 pallets, tantos
litros"*. El cartón verde no entraba en el alto de la tablet y el panel de totales se
pintaba encima: se veía, pero el toque se lo comía el panel. Ahora el botón va en la
misma fila que DESHACER y SEGUIR, y mientras está el cartón no se ven los paneles de
abajo. Vale para los seis sectores.

**El tablero de la pared contaba mal el yogur.** Decía "Yogures · bins" y contaba todo
junto: un día con 4 pallets, 1 bin y 12 cajas de potes mostraba "6". Ahora muestra la
forma que más se produjo —casi siempre pallets—, lo dice en el rótulo, y lo demás va en
una línea chica abajo. Lo mismo en los informes.

**Del "No fue un pallet completo" de yogures no se podía volver.** *(arreglado el 18 a la
tarde.)* El que entraba a corregir y se arrepentía —porque el pallet al final estaba
completo, o porque tocó el botón sin querer— no tenía cómo volver al cartón de DESHACER.
Lo único que parecía una salida era **Cambiar**, que no deshace nada: volvía al principio
y **dejaba el pallet cargado como completo**. Ahora hay un botón **"Volver sin cambiar"**,
y mientras se está corrigiendo el botón **Cambiar** no aparece, para que nadie salga por
donde no es. Lechería ya tenía el botón de volver, pero también le sacamos el **Cambiar**
por lo mismo.

**En lechería, el historial no decía de cuánto era el pallet.** *(arreglado el 18 a la
tarde.)* Decía "12 × 12" y había que acordarse de que el formato eran 70 bultos para
entender que faltó casi todo. Ahora dice **"12 de 70 bultos"**, igual que el de yogures.

**El Excel salía en una sola columna y el PDF recortaba las entregas.**

**El botón LISTO de recepción nacía apagado** y no se podía terminar de cargar.

**Un solo pallet sin receta decía "1 pallets ya cargados no descontaron".**

---

## Lo que no hay que hacer

**No hace falta tocar nada en las tablets** más allá de la dirección de la tablet
compartida del yogur. Las demás toman los cambios solas al abrir la pantalla.

**Si algo sale mal**, el código anterior quedó guardado en la carpeta de backups del
servidor, y la base se respalda sola antes de cada actualización.

---

## Lo que viene

Está construido pero **todavía apagado**: un espejo de los datos en el hosting, para
poder mirar informes **desde afuera de la fábrica**, sin entrar a la red de la planta.
No se enciende solo y no cambia nada de lo que hay hoy. Falta probar que el servidor de
la planta pueda salir a internet por donde hace falta — eso lo contesta el
`4-PROBAR-CONEXION.cmd` del paquete, que no instala ni cambia nada.
