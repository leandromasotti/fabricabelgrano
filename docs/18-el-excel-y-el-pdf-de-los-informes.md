# El Excel salía en una sola columna y el PDF recortaba las entregas

> *"Tengo otro tema con el tema de reportes. En Excel me sale cualquier cosa, el de recibo
> de los tambos. Y en PDF, cuando imprimo, me recorta las entregas detalladas. Eso me
> caga, prefiero que me salgan todas las hojas cuando mando a imprimir."*
> — Alexis, 14/12/2026

Son **dos problemas distintos** del mismo reporte —*Leche cruda por tambo*, que es con lo
que se liquida a los tambos— y ninguno de los dos avisa cuando pasa. Esa es la parte
cara: el que liquida no ve un error, ve números.

---

## 1. El PDF recortaba las entregas

### Qué pasaba

El reporte imprimía **12 de 40 entregas**. Las otras 28 no salían en ninguna hoja.

Medido sobre el reporte real con 40 entregas cargadas, emulando `media: print`:

```
panel: 'Detalle de entregas'   filas: 40
alto del hueco: 460 px         alto de la tabla: 1498 px
=> se recortan ~28 de 40 filas
```

### Por qué

La tabla de detalle lleva un **tope de alto** en pantalla (`altoMax={460}`), que existe
por una buena razón: 148 entregas sueltas estiran la página a 7.600 px y los gráficos
—que son lo primero que se mira— quedan a diez pantallas de scroll. Adentro del tope, la
tabla scrollea sola.

En papel no hay scroll. El mismo tope que en pantalla esconde las filas de abajo, **en el
PDF las borra**: la hoja sale con el hueco de 460 px y lo que no entró no existe. El
navegador no avisa. La hoja sale prolija, con encabezado y todo, y nadie puede saber
—mirándola— que faltan 28 renglones.

### El arreglo

La tabla con tope ahora lleva una clase propia, `tabla-scroll`, y en `@media print` se le
suelta todo lo que es de pantalla:

| Regla | Para qué |
|---|---|
| `max-height: none` + `overflow: visible` | salen las 40 filas, no las que entran en 460 px |
| `thead { display: table-header-group }` | el encabezado se repite arriba de cada hoja |
| `thead { position: static }` | el encabezado "pegado" es un truco de scroll; en papel flota mal y puede taparle la primera fila a la hoja |
| `tr { page-break-inside: avoid }` | una entrega no se parte entre dos hojas |

La clase hace falta porque el tope viaja en un `style` en línea, que **no se puede pisar
por especificidad** desde la hoja de estilos: necesita un selector propio y `!important`.

De paso se arregló algo que todavía no había mordido: si la máquina está en **modo
oscuro**, los paneles salían como manchones negros. En `@media print` los tokens de color
se vuelven a declarar en claro.

### Qué da ahora

| | antes | ahora |
|---|---|---|
| entregas en el PDF | 12 de 40 | **40 de 40** |
| hojas | 1 | **3** |
| encabezado en la hoja 2 y 3 | no | **sí** |
| filas partidas al medio | — | **ninguna** |

Vale igual para *Producción por queso*, que tenía el mismo tope (`altoMax={520}`).

---

## 2. El Excel salía en una sola columna

### Qué pasaba

El CSV estaba bien escrito. El problema es que estaba bien escrito **para otra máquina**:

```
tambo,nombre,tipo,entregas,litros,temp_promedio,temp_maxima,...
15,"",habitual,2,14175,3.2,5.86775977439104,,,2026-09-15,2026-09-15
```

Excel **no parsea un CSV**: lo abre con la configuración regional de Windows. En
español eso significa tres cosas, y el archivo fallaba en las tres.

| Lo que tenía | Lo que espera Excel en español | Qué se veía |
|---|---|---|
| separador `,` | separador `;` | las 11 columnas entraban todas en la **A**: un renglón de texto por tambo |
| decimal `3.2` | decimal `3,2` | texto, no número. No se suma ni se promedia |
| sin BOM | BOM UTF-8 | el archivo se lee como ANSI: *Doña Inés* sale *DoÃ±a InÃ©s* |
| fin de línea `\n` | `\r\n` | se abre igual, pero el Bloc de notas lo muestra todo en un renglón |

Y aparte, un número sin redondear: `temp_maxima` salía `5.86775977439104`, porque el
promedio se redondeaba y el máximo no.

Ninguno de los cuatro da error. Excel abre el archivo, muestra cualquier cosa y sigue.

### El arreglo

Un **único helper** en `server/index.js` por el que pasan los cuatro CSV que se bajan de
la web: recibo de tambos, pallets, producción y remito del pedido.

```js
const bajarCsv = (res, nombre, filas) =>
  res.type('text/csv; charset=utf-8').attachment(nombre).send(armarCsv(filas))
```

Hace cuatro cosas: BOM al principio, `;` de separador, coma decimal y `\r\n` al final de
cada renglón. Entrecomilla sólo lo que lo necesita —un texto con `;`, con comillas, con
salto de línea o con un espacio al borde— y duplica las comillas de adentro.

**Por qué uno solo y no cuatro.** El que liquida abre los cuatro archivos en la misma
máquina y con la misma configuración: o entran bien los cuatro o no entra ninguno. Si
algún día hace falta un CSV "neutro" para otro programa, se agrega una variante en el
mismo lugar y no una excepción suelta en un endpoint.

**Los números pueden llegar como texto.** SQLite devuelve `3.2` como número; PostgreSQL
devuelve los `NUMERIC` como string `"3.2"`. El helper mira los dos casos. Una fecha
`2026-09-15` o una hora `2026-09-15T08:12:00` no matchean y pasan intactas, que es lo que
hay que hacer: Excel las reconoce sólo en ese formato.

**El espacio al borde se entrecomilla a propósito.** Excel se lo come al abrir, y un
nombre de tambo cargado con un espacio de más dejaría de coincidir con el de la planilla
de liquidación — justo el cruce para el que se baja el archivo.

### Qué da ahora

```
tambo;nombre;tipo;entregas;litros;temp_promedio;temp_maxima;acidez_promedio;...
14;;habitual;11;82202;6,3;12,3;16;17;2026-09-15;2026-12-14
TOTAL;;;53;276832;;;;;2026-09-01;2026-12-14
```

Probado bajando los cuatro archivos de verdad y mirándolos byte a byte: BOM, `;`, `\r\n`,
ningún decimal con punto, ningún número sin redondear y todas las filas con la misma
cantidad de columnas.

Probado también con el peor nombre que puede entrar por el ABM —`  Don "Pepe"; e hijos,
S.A.  `, con punto y coma, comillas y espacios al borde—: al volver a leer el archivo
vuelven las 11 columnas y el nombre vuelve idéntico, espacios incluidos.

---

## Lo que quedó sin tocar

El `MAX(temperatura)` del tablero de planta: ahí ya se formatea con un decimal al
dibujarlo, así que nunca se vio el número largo.
