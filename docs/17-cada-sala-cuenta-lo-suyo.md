# Cada sala cuenta sus propios pallets

> *"Y no me gusta que aparezca en la tablet compartida con yogurt los pallets que van
> haciendo en la otra tablet, que es la exclusiva de lechería."*
> — Alexis, 14/12/2026
>
> *"En la tablet de yogur deben verse sólo los pallets que se generaron ahí. Por ejemplo,
> si hay 10 pallets y 9 fueron de la sección de lechería y sólo uno en la sección de
> yogures, debería mostrar en cada lugar lo correspondiente."*

## El problema

En la sala del yogur **también se envasa leche** — *"también ahí se elabora leche en esas
máquinas"* (Alexis, 10/11). Por eso esa tablet se abre con los dos sectores
(`?sectores=yogures,lecheria`) y arma pallets de leche igual que la tablet de lechería.

Las dos escriben en la misma tabla, `registros_pallet`, y hasta ahora el registro **no
guardaba en qué sala se había armado**. Como el panel de totales no tenía cómo
distinguirlos, los mostraba todos.

El síntoma no es cosmético: **el panel deja de servir para lo que existe**. Reemplaza al
cartón que el operario tenía colgado para saber cómo viene su turno, y un operario que
armó 1 pallet veía 10.

**Por qué no alcanzaba con filtrar por otra cosa que ya estuviera.** El operario no sirve:
la gente rota de puesto y por eso están todos cargados en todos los sectores. La marca y
el producto tampoco: en las dos salas se envasa la misma leche.

## La solución

Una columna, `registros_pallet.sala`, y un parámetro en la URL del kiosco de la tablet.

```
/planta.html?sectores=yogures,lecheria&sala=yogures   ← la compartida
/lecheria.html                                        ← la exclusiva, sin tocar
```

La sala decide **dos cosas a la vez**, y tienen que ser la misma o el operario registraría
en un lado y vería el total de otro:

1. con qué sala se guarda cada pallet que se arma en esa tablet;
2. qué pallets cuenta su panel.

### Por defecto es lechería

Para que la tablet exclusiva no necesite que nadie le toque la URL. Sólo cambia la
compartida, que es la que ya se abre con una dirección especial de todos modos.

### Va en la URL y no en la configuración de la fábrica

Por lo mismo que `?sectores=`: **es una decisión de esa tablet, no de la planta**. Puede
haber una compartida y tres dedicadas al mismo tiempo, y una opción global no sabría
distinguirlas.

### El escritorio no cambia

Sin `?sala=` el endpoint devuelve la fábrica entera, que es lo que quieren los informes.
Y encima **ganan un dato que antes no existía**: cuántos litros salieron de cada sala.

### El filtro entra en las seis consultas, no sólo en el listado

Totales, litros, desglose por marca, desglose por producto, paginado y listado. Si los
totales contaran toda la fábrica mientras la lista muestra una sala, los números de la
misma pantalla se contradicen. El CSV baja lo mismo que se está viendo en pantalla.

## Las decisiones que se tomaron a propósito

**Una sala mal escrita no rechaza el pallet.** En el POST, una sala que el servidor no
reconoce se guarda con la de por defecto. Perder un registro real por un parámetro mal
tipeado en el kiosco sería mucho peor que un pallet atribuido a la sala equivocada, que
además se corrige después. Es la misma regla que ya aplicaba a los litros: *no registrar
producción real por no saber un dato sería mucho peor que un dato incompleto.*

**Pero se avisa a la vista.** Una sala mal escrita es más peligrosa que un sector mal
escrito justamente porque *no se nota*: la tablet sigue andando y cuenta mal. Por eso
`/planta.html` muestra el mismo aviso que ya usaba para los sectores desconocidos.

**En el GET, una sala inválida muestra todo.** Nunca una pantalla vacía ni un error en la
cara del encargado. Mismo criterio que el filtro de tambos.

**La columna no lleva `NOT NULL`, ni `CHECK`, ni enum.** El día que la fábrica abra una
tercera sala, una restricción en la base haría que la tablet nueva **falle al registrar**
hasta que alguien corra una migración. La lista válida la aplica el servidor, donde
equivocarse cuesta un reinicio y no un pallet perdido.

**Lo anterior al 14/12/2026 queda en `NULL` y no se rellena.** Sería tentador ponerle
`lecheria` a todo lo viejo, porque la enorme mayoría se armó ahí. Pero no todo —la tablet
compartida ya estaba en uso— y un valor inventado se lee después como un hecho. Mismo
criterio que la 012 con `registrado_en` y la 011 con la acidez.

> **La consecuencia práctica dura un día.** Los pallets sin sala no aparecen en el panel
> de ninguna de las dos tablets; los informes del escritorio, que no filtran, los siguen
> contando todos. Como el panel es **por día**, conviene aplicar la migración de noche: a
> la mañana siguiente cada tablet arranca contando lo suyo desde cero.

## Sin red funciona igual

La sala viaja en el **cuerpo** del POST, no en su URL, justamente para que siga ahí cuando
el pallet sale de la cola offline horas después. Un pallet cargado sin red en la sala del
yogur se sincroniza en la sala del yogur.

## Qué hay que hacer en la planta

1. Correr `node migraciones/013-sala-del-pallet.js --confirmar`.
2. Cambiar la URL del kiosco de **una sola tablet**, la compartida de yogures, para que
   termine en `&sala=yogures`.
3. Si esa tablet estaba instalada como app, desinstalarla y volver a instalarla: el
   `start_url` queda congelado en el momento de instalar.

## Lo que quedó afuera

**Yogur no se tocó.** `registros_yogur` no necesita sala: el yogur se hace en una sola
sala, así que no hay nada que separar.

**Los otros cinco sectores tampoco.** Quesería, saladero, maduración y envasado tienen una
tablet cada uno. El día que dos tablets compartan uno de esos sectores, el camino ya está
abierto y es el mismo.
