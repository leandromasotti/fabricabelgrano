# Usuarios, contraseñas y roles

> "Vamos a implementar un mecanismo de usuario y contraseña para lo que es la parte del
> backend, la parte de reportes, la parte de control de parámetros de configuración y
> demás, con lo cual le vamos a generar a Alexis un usuario administrador y vamos a
> empezar de a poco a generar diferentes tipos de roles."
> — Leandro, 28/12/2026

Esta es la **primera etapa**: el escritorio pide usuario y contraseña, y hay dos roles.
La segunda etapa —un PIN por sector para desbloquear cada tablet a la mañana— es otra
cosa y todavía no está hecha.

---

## Lo que hay que hacer en la planta, en orden

El paquete nuevo **no cambia nada solo**. Después de instalarlo, el escritorio sigue
entrando sin contraseña y avisa, en todas las pantallas, que todavía no hay usuarios.

Eso es a propósito: una instalación que arrancara pidiendo una contraseña que todavía no
existe dejaría a la planta afuera de su propio sistema, sin forma de entrar a crearla.

**1. Crear el administrador**, desde la consola del servidor de la planta:

```
npm run usuarios -- crear alexis "Alexis" admin
```

Pide la contraseña por teclado y no la muestra mientras se escribe. Tampoco se pasa como
argumento, para que no quede en el historial de la consola ni en la lista de procesos.

**Desde ese momento el escritorio pide usuario y contraseña.** No hace falta reiniciar
nada: el servidor se entera solo en el pedido siguiente.

**2. La primera vez que Alexis entre**, el sistema le va a pedir que ponga una contraseña
suya. La que le pusiste vos la saben dos personas, y una contraseña que saben dos no
identifica a nadie.

**3. De ahí en más, los usuarios se manejan desde la pantalla** `Usuarios` del escritorio.

**Las tablets de planta no se tocan.** Siguen entrando directo a su pantalla, sin nada.

---

## Los roles

Son dos y viven en el código (`server/permisos.js`), no en la base. Sumar un rol no es
sumar una fila: es decidir qué pantallas ve, y esas pantallas son código. Un editor de
roles para dos roles sería una pantalla de configuración que no configura nada.

| Rol | Qué ve | Escribe |
|---|---|---|
| **Administrador** | Todo, incluidos los usuarios y las contraseñas | sí |
| **Reportes** | Consulta de lechería, Consulta de yogures, Leche cruda y los Reportes de producción | **no** |

### Por qué "Reportes" es de sólo lectura y no sólo un menú más corto

Porque **las tres pantallas que ese rol tiene que ver son justamente las que tienen botón
de Anular**: Consulta de lechería, Consulta de yogures y Leche cruda.

Si el permiso fuera nada más que "ve esta sección", el usuario de reportes aterrizaría en
la pantalla que le corresponde y desde ahí podría anular producción. Esconder el botón
tampoco alcanza: la dirección de anular sigue ahí y se llega escribiéndola.

Así que el rol lleva una marca aparte, `escribe`, y **el servidor rechaza todo lo que no
sea una consulta**, venga de donde venga. La pantalla esconde los botones además, por
prolijidad, no porque sea la defensa.

---

## Cómo está cerrado

### La API cierra por defecto

`server/permisos.js` tiene una lista de lo que se PERMITE sin sesión. Todo lo que no esté
en esa lista pide sesión, y lo que ni siquiera figura pide rol de administrador.

Es al revés de lo que hace `server/solo-lectura.js`, y es deliberado. Allá la lista
enumera lo prohibido: un endpoint nuevo que nadie agregó queda permitido, y el olvido
abre una puerta que no se nota. Acá el olvido **cierra** una puerta, se ve la primera vez
que alguien abre esa pantalla, y se arregla con una línea.

### Lo que queda abierto, y por qué

Las nueve pantallas de sector y el tablero de pared entran sin nada, con los endpoints
que necesitan. El operario con guantes a las seis de la mañana no tipea contraseñas, y
una tablet que pide login es una tablet que no se usa.

**El costo, dicho claro:** entre esos endpoints abiertos están los `GET` que devuelven la
producción del día. O sea que el dato de lechería o de yogures se puede leer sin sesión
si alguien conoce la dirección exacta de la API. Lo que esta etapa protege es el
**escritorio**: los informes, los maestros, la configuración y los pedidos. El día de los
PIN por sector esa lista se achica y esa puerta se cierra sola.

**Lo que sí está cubierto:** si el pedido **viene con una sesión**, el rol de esa sesión
manda igual, aunque la dirección figure como abierta. Sin eso, el usuario de reportes
tendría prohibido anular desde su pantalla y permitido hacerlo escribiéndole a la misma
dirección que usa la tablet de lechería.

**El menú esconde más de lo que el servidor bloquea, y está bien.** El bloque "Planta"
—los enlaces al tablero de pared y a las tablets— no aparece en el menú del rol de
reportes, aunque esas pantallas sigan abriéndose sin contraseña para cualquiera que sepa
la dirección. No es una contradicción: el menú no es una reja, es la respuesta a "¿cuál
es mi trabajo?". A quien entra a mirar informes, las pantallas de los operarios no le
sirven, y ofrecérselas es mandarlo a un lugar donde no tiene nada que hacer.

### El escritorio viejo en HTML también está cerrado

Antes del `/app` de React, el escritorio eran páginas sueltas: `/reportes.html`,
`/despacho.html`, `/consulta.html`, `/leche-cruda.html`, `/envases.html`,
`/maduracion-dias.html` y `/nuevo-pedido.html`. Siguen vivas y sirven los mismos datos.

Poner la contraseña sólo en `/app` las habría dejado como una puerta de atrás. Ahora cada
una pide el mismo permiso que su equivalente del escritorio nuevo. **No se borraron**:
borrar es irreversible y alguien puede tener un favorito guardado.

---

## Lo que esto NO es

**Esto viaja por HTTP.** La planta entra por `http://192.168.100.254:3000`. La contraseña
viaja en claro por la red de la fábrica y la cookie de sesión no puede llevar `Secure`:
si lo llevara, el navegador no la mandaría nunca y nadie podría entrar.

Es decir: **esto controla quién puede tocar qué entre la gente que ya está adentro de la
red de la fábrica. No protege contra alguien que esté escuchando esa red.** Es lo que se
pidió y para eso alcanza, pero no hay que creerle más de lo que es.

El día que haya certificado, `COOKIE_SEGURA=1` en el `.env.local` agrega el `Secure` y
esta sección queda vieja.

---

## Decisiones técnicas que conviene conocer

**Las contraseñas se guardan con `scrypt`, que ya viene en Node.** No se agregó bcrypt ni
argon2: las dos son dependencias nativas, se compilan para cada versión de Node, y en
este proyecto eso ya tumbó un despliegue entero (better-sqlite3 contra Node 26, el
10/11). Este sistema se instala con un `.cmd` en un servidor de fábrica al que nadie le
va a instalar un compilador de C++.

**La sesión vive en la base, no en un token firmado.** Un token firmado no necesita base
y es más rápido, pero vale hasta que vence y no se puede revocar. El punto entero de esto
es poder sacarle el acceso a alguien, así que la revocación es el requisito, no un extra.
Dar de baja a una persona, cambiarle la contraseña o cambiarle el rol le cierra las
sesiones **en el acto**.

**En la base se guarda el hash del token, no el token.** Por la misma razón que no se
guarda la contraseña: quien lea la tabla —un backup, el espejo del hosting, una consulta
de diagnóstico— no debería poder hacerse pasar por nadie.

**Se pide largo y nada más: 8 caracteres.** Nada de "una mayúscula, un número y un
símbolo". Eso en una fábrica produce `Belgrano1!` escrito en un papel abajo del teclado,
que es peor que una frase larga que la persona se acuerda.

**`usuarios` se espeja al hosting, `sesiones` no.** Así el sitio de informes de afuera usa
la misma lista de gente y los mismos roles, sin una segunda lista que mantener. Las
sesiones no: una sesión abierta en la planta no tiene por qué valer en otro sitio, y
copiar tokens vivos a un hosting cada hora es justo lo que no hay que hacer.

**`acceso.js` sigue como estaba y sigue apagado.** Era una contraseña única por HTTP
Basic, correcta para un prototipo detrás de HTTPS. No sirve para esto por dos razones:
no se puede cerrar sesión —el navegador reenvía la contraseña para siempre— y no
distingue personas, así que no hay a quién darle un rol.

---

## Si alguien se olvida la contraseña

Desde la pantalla `Usuarios`, con el botón **Clave**. La próxima vez que entre, el sistema
le va a pedir que ponga una suya.

**Si el que se la olvidó es el único administrador**, no hay nadie adentro que pueda
ayudarlo. Desde la consola del servidor de la planta:

```
npm run usuarios -- clave alexis
```

El sistema **no deja** quedarse sin administradores: no se puede dar de baja ni cambiarle
el rol al único que queda activo, ni desde la pantalla ni desde la consola.

### Todo lo que hace la herramienta de consola

```
npm run usuarios                                  los que hay
npm run usuarios -- crear alexis "Alexis" admin   alta
npm run usuarios -- clave alexis                  contraseña nueva
npm run usuarios -- rol juana reportes            cambiarle el rol
npm run usuarios -- baja juana                    dejarla afuera
npm run usuarios -- alta juana                    volver a dejarla entrar
```

Nadie se borra nunca: se da de baja. Si una persona ya cargó producción, su nombre tiene
que seguir apareciendo donde figura. Es la misma regla que ya usan los operarios y los
maestros.

---

## Qué falta

**La etapa 2: el PIN por sector.** Cada tablet arranca el día bloqueada y se desbloquea
con un PIN que conoce su sector, definido desde la administración y que Alexis puede
cambiar cada tanto. Eso es lo que cierra la puerta que esta etapa deja abierta a
propósito.

**Las pantallas que todavía no esconden sus botones de escritura.** Despacho, Datos
maestros, Envases, Días de maduración, Nuevo pedido y Pantallas de planta muestran sus
acciones sin mirar el permiso. Hoy no se nota, porque las únicas secciones donde viven
son de administrador y el administrador escribe. **El día que exista un rol de sólo
lectura que incluya alguna de esas secciones, hay que darles el mismo tratamiento** que a
Consulta de lechería, Consulta de yogures y Leche cruda. El servidor las rechaza igual,
así que sería un botón que da error, no un agujero.

**Reorganizar las pantallas que muestran de más.** Quedó pendiente de la charla del
28/12: hay pantallas que mezclan cosas de distintos sectores y habría que partirlas.
Hasta ahora lo que se resolvió es el acceso, no el recorte.
