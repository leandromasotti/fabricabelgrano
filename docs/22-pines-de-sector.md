# El PIN que desbloquea cada tablet

> "Cada tablet de cada área tenga un pin diferente. Entonces la idea es que al iniciar la
> mañana se ingrese un pin para desbloquear la tablet de yogures, la tablet de lechería,
> la tablet de quesería, la tablet de laboratorio. Cada una de esas tablets va a iniciar
> el día bloqueada. Ese pin va a estar definido desde la parte de administración y Alexis
> va a poder cambiar el pin periódicamente. Entonces cada sector va a conocer su pin y en
> base a eso va a poder acceder a desbloquear la tablet para evitar cargas que no son
> correctas."
> — Leandro, 28/12/2026

Esta es la **segunda etapa** del esquema de control. La primera —usuario y contraseña
para el escritorio— está en [21-usuarios-y-roles.md](21-usuarios-y-roles.md), y son dos
cosas distintas que conviene no confundir. La diferencia está más abajo, y es importante.

---

## Lo que hay que hacer en la planta, en orden

El paquete nuevo **no cambia nada solo**. Las nueve pantallas de planta siguen entrando
sin nada hasta que alguien cargue un PIN, sector por sector.

**1. Correr la migración**, en el servidor de la planta. El actualizador la toma sola; si
se corre a mano:

```
node migraciones/018-pines-de-sector.js --confirmar
```

**2. Entrar al escritorio como administrador** e ir a `Usuarios`. Abajo de todo está el
panel **PIN de las tablets**, con los ocho sectores.

**3. Cargar el PIN de los sectores que lo necesiten** —cuatro a ocho dígitos— y apretar
Guardar. Desde ese momento, esa tablet amanece trabada.

**4. Decirle a cada sector cuál es el suyo.** El sistema no lo avisa en ningún lado: el
PIN es de la gente, no de la máquina.

Los sectores que queden sin PIN siguen entrando como siempre. Eso permite encender el
candado de a poco, empezando por los cuatro que lo pidieron, y ver cómo cae.

---

## Qué pasa en la tablet

Al abrir la pantalla, si el sector tiene PIN y el desbloqueo anterior ya no vale, aparece
el teclado numérico con el nombre del sector arriba. Nada de lo de atrás se puede tocar.

Se vuelve a pedir el PIN cuando pasa **cualquiera** de estas tres cosas:

| Cuándo | Por qué |
|---|---|
| **Cambió el día** | es "la tablet inicia la mañana bloqueada" |
| **Alexis la trabó** | el botón *Trabar ahora*, o *Trabar todas ahora* |
| **Cambió el PIN** | la llave vieja no abre; hay que ir a decirle la nueva al sector |

Una vez desbloqueada, queda abierta el resto del día. La planta tiene **un solo turno**,
así que un desbloqueo por día es exactamente lo que se pidió.

**La cola sigue enviando con la pantalla trabada.** Lo que quedó sin mandar del día
anterior se sincroniza igual mientras el candado espera que alguien escriba el PIN. Los
registros de ayer no pueden quedar de rehenes.

### "Inicia el día bloqueada" no es "bloqueada al prender"

Las tablets están amuradas y siempre enchufadas: **no se reinician nunca**. No hay un
arranque donde colgar el bloqueo. Lo que hay es el cambio de fecha en la zona horaria de
la fábrica, que es lo que la planta llama "la mañana".

La tablet no usa su propio reloj para eso —se desconfiguran y nadie las mira— sino la
hora del servidor, que ya venía midiendo para otra cosa.

---

## Esto no es una contraseña, y hay que saberlo

El PIN **se guarda en claro, viaja en claro y se verifica en la tablet**. Cualquiera con
las herramientas del navegador abiertas lo puede leer.

No es un descuido: es la consecuencia de dos cosas que no se podían negociar.

**1. Las tablets tienen que funcionar sin red.** Todo el sistema está construido sobre
eso. Si el PIN se validara contra el servidor, la mañana que se cae el WiFi no se
desbloquearía ninguna tablet y la planta entera dejaría de registrar. El candado existe
para evitar cargas en el sector equivocado; dejar a la fábrica sin poder cargar nada
sería un remedio bastante peor que la enfermedad.

Verificar sin red significa que la tablet tiene que tener con qué verificar. Y cuatro
dígitos son diez mil combinaciones: se prueban todas en un parpadeo, con hash o sin él.
Hashearlo habría dado una sensación de seguridad sin la seguridad.

**2. Alexis tiene que poder volver a mirarlo.** El PIN se dicta —"el de lechería es
4821"— y se consulta tres semanas después, cuando entra alguien nuevo al sector. Con un
hash sería irrecuperable y la única salida sería cambiarlo cada vez que alguien pregunta.
Eso no es seguridad: termina en un PIN escrito en un papel pegado a la tablet, que es
peor que todo lo anterior.

### Entonces, ¿qué compra el PIN?

**Evita la carga en el sector equivocado por descuido.** Que el de saladero no cargue en
la tablet de lechería porque pasaba por ahí y estaba abierta. Y pone el sector como
responsable de su propia tablet, que era la otra mitad del pedido.

**No evita nada contra alguien que se lo proponga.** Es un badén, no una reja.

Para cerrar de verdad están los usuarios del escritorio: ésos sí tienen contraseña
hasheada, la verifica el servidor y nadie la puede volver a mirar.

| | Contraseña del escritorio | PIN de la tablet |
|---|---|---|
| Dónde se verifica | en el servidor | en la tablet |
| Cómo se guarda | hash de scrypt | en claro |
| ¿Se puede volver a ver? | no, nunca | sí, es el punto |
| Funciona sin red | no | sí |
| Qué es | una reja | un badén |

### Lo que el PIN no resuelve, y se sabía

Que alguien cargue a nombre de otro operario, o dos veces lo mismo, el PIN no lo toca. La
pantalla ya pide el operario en cada carga y la lista de operarios ya es por sector, así
que "quién lo hizo" ya quedaba registrado. Lo que el candado agrega es el sector.

> "No resuelve el problema, pero empieza a limitarlo." — Leandro, 28/12/2026

---

## Detalles que importan

**Cada tablet recibe sólo su PIN.** Viaja con `/api/catalogo?sector=X`, que es por
sector: la tablet de lechería nunca ve el de saladero.

**Una tablet sin conexión sigue aceptando el PIN anterior** hasta que recupera la red,
porque está mirando la copia del catálogo que tiene guardada. Es el precio de que
funcione sin red, y es el precio correcto.

**Recepción y su planilla comparten el candado.** Son dos pantallas del mismo puesto y de
la misma tablet, así que desbloquear una desbloquea la otra. Lo que la planta llama "la
tablet de laboratorio" es ésta: **no existe un sector `laboratorio`** en el sistema.

**El tablero de pared no tiene candado.** Nadie lo opera, sólo se mira.

**El PIN no protege ninguna API, a propósito.** Es tentador pedirlo también en
`POST /api/registros`, y está mal: la cola offline reenvía lo cargado horas después,
desde una tablet que para entonces volvió a trabarse. Exigir PIN en la API trabaría la
cola y se perdería el trabajo del día. **El candado tapa la pantalla, no el dato.**

**`pines_sector` no se espeja.** El PIN está en claro y es un dato de adentro de la
planta: el sitio de informes de afuera no tiene tablets y no tiene nada que hacer con él.

**Si algo sale mal un lunes a las 6 de la mañana**, se vacía el campo del PIN en el panel
y se aprieta *Quitar candado*. Ese sector vuelve a entrar sin nada y la planta carga.

---

## Dónde está cada cosa

| Archivo | Qué hace |
|---|---|
| `migraciones/018-pines-de-sector.js` | crea la tabla `pines_sector`, vacía |
| `server/pines.js` | la lista de sectores, los endpoints y el PIN que va al catálogo |
| `public/candado.js` | la pantalla trabada y la decisión de si hay que pedirlo |
| `web/src/api/pines.ts` | los pedidos del escritorio |
| `web/src/pantallas/Usuarios.tsx` | el panel **PIN de las tablets** |

Las nueve pantallas de planta llaman a `exigirPin(catalogo, sector)` entre cargar el
catálogo y dibujar nada. Son tres líneas iguales en las nueve.

---

## Qué falta

**Bloquear también por inactividad.** Hoy no hace falta: un solo turno y un desbloqueo
por día es lo que se pidió. Si algún día hay turno tarde, va a haber que decidir si el
candado vuelve entre turnos.

**Registrar quién desbloqueó.** Se evaluó y se descartó por ahora —"no hace falta saber
quién desbloqueó"—. Si alguna vez se quiere, el desbloqueo tendría que pedir también el
operario, y ahí sí quedaría un "Juan abrió lechería a las 6:12" que hoy no existe.
