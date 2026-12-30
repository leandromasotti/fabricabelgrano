import { db } from './db.js'

// Marcas. es_propia sale de "marca Obenac, que es nuestra" [A2 00:47] - falta mapear el resto.
// La grafia de Obenac quedo confirmada por el cliente el 2026-09-22 (se escribe con B, no
// con V como se habia transcrito del audio). Cierra la pregunta A1.
const marcas = [
  { nombre: 'Lácteos Belgrano', es_propia: 1, orden: 1 },
  { nombre: 'Central Lechera', es_propia: 0, orden: 2 },
  { nombre: 'Obenac', es_propia: 1, orden: 3 },
]

// Confirmados contra el catalogo oficial de lacteosbelgrano.com.ar (2026-09-11).
// Los yogures: solo vainilla y frutilla (confirmado por el cliente 2026-09-14).
const productos = [
  { nombre: 'Entera', familia: 'leche', orden: 1 },
  { nombre: 'Largavida', familia: 'leche', orden: 2 },
  { nombre: 'Descremada', familia: 'leche', orden: 3 },
  { nombre: 'Vainilla', familia: 'yogur', orden: 1 },
  { nombre: 'Frutilla', familia: 'yogur', orden: 2 },
]

// Formatos en que se arma un pallet de leche, confirmados por el cliente el 2026-09-16.
//
// El sachet es de 1 litro en todos, asi que los litros salen de multiplicar bultos por
// unidades. Casi todos los cajones son por 18; los clientes que piden por 20 se
// resuelven corrigiendo el pallet desde la tablet, no con un formato aparte.
//
// La caja va primera porque es a donde la fabrica esta yendo: "estamos intentando pasar
// de cajones, todo a cajas". Los cajones se dan de baja desde /app/maestros cuando dejen
// de usarse, sin tocar codigo.
//
// Las dos "Palangana" que habia antes eran suposiciones nuestras de cuando no conociamos
// las equivalencias. Ya no se siembran: las reales son Palangana 30 y Bandejon.
// Opciones de las tablets de planta.
//
// El historial arranca APAGADO: en una tablet amurada, la lista de lo que cargaron otros
// compite con el botón que hay que tocar, y la pantalla existe para registrar, no para
// consultar. Para consultar está /app/consulta, en una computadora.
const opcionesTablet = [
  {
    orden: 1,
    clave: 'historial',
    nombre: 'Historial del día en las tablets',
    descripcion: 'La lista de lo ya registrado hoy, abajo de la pantalla de cada sector',
  },
  {
    // Tambien APAGADA. Lo que el operario de lecheria arma y cuenta son pallets; los
    // litros son una cuenta derivada del formato y no algo que el mida. Ver la
    // migracion 019, que es la que la lleva a la planta: ahi el seed no corre.
    //
    // Esta es la primera opcion que NO aplica a los ocho sectores. Recepcion muestra
    // litros y no los apaga: ahi son lo que entra y se mide, no una cuenta.
    orden: 2,
    clave: 'litros_lecheria',
    nombre: 'Litros en el total de lechería',
    descripcion: 'La cifra de litros al lado de los pallets, abajo de la pantalla de lechería',
  },
]

// Secciones del tablero LED.
//
// Arrancan TODAS visibles porque es lo que el tablero mostraba hasta hoy, y un seed no
// puede cambiarle la pantalla a nadie por sorpresa. Se apagan las que sobren desde
// /app/tablero-led, que es donde vive la decision.
const seccionesTablero = [
  { orden: 1, clave: 'recepcion', nombre: 'Leche cruda recibida',  descripcion: 'Litros que entraron hoy, entregas y temperatura máxima' },
  { orden: 2, clave: 'tanque',    nombre: 'Leche en el tanque',    descripcion: 'Remanente de leche cruda y lo que se consumió hoy' },
  { orden: 3, clave: 'lecheria',  nombre: 'Pallets de lechería',   descripcion: 'Pallets del día por marca y tipo de leche' },
  { orden: 4, clave: 'yogur',     nombre: 'Yogures',               descripcion: 'Pallets, bins y potes del día y a cuántos sachets equivalen' },
  { orden: 5, clave: 'queso',     nombre: 'Circuito del queso',    descripcion: 'Producido, esperando sal, en saladero, para envasar y envasado' },
  { orden: 6, clave: 'pedidos',   nombre: 'Pedidos',               descripcion: 'Pendientes, en armado y listos para facturar' },
  { orden: 7, clave: 'alertas',   nombre: 'Atención',              descripcion: 'Tinas demoradas y quesos desnudos hace mucho' },
]

// Formatos actualizados por el cliente el 2026-09-22.
//
// OJO con el orden si aparece una base vieja: este seed inserta por nombre, así que sobre
// una base que todavía tenga "Cajón lácteo" / "Cajón Sancor" / "Cajón La Serenísima"
// agregaría los nuevos SIN sacar los viejos, y quedarían los cinco activos. Primero
// `node migraciones/002-cajones-y-obenac.js --confirmar`, después el seed. Las bases de
// Docker y Supabase ya están migradas; esto aplica a cualquier otra que aparezca.
//
// Salieron "Cajón Sancor" y "Cajón La Serenísima": eran el mismo cajón de 40 × 18 con el
// nombre del cliente que se lo llevaba, y lo que distingue a un cajon de otro no es el
// cliente sino cuantas unidades entran. Quedan los dos que importan, x 18 y x 20.
//
// El x 20 va marcado como provisorio porque los 40 bultos por pallet son deduccion, no
// dato: Alexis dijo que el cajon x 20 existe "porque en un solo pallet meten mas litros",
// lo que implica el mismo pallet de 40 cajones con mas unidades en cada uno (800 L en vez
// de 720). Se confirma desde /app/envases destildando "provisorio", sin tocar codigo.
//
// OJO: hoy `provisorio` se ve SOLO en /app/envases, como el tag "a confirmar". La tablet
// muestra "800 litros" sin ninguna marca, asi que el operario no tiene forma de saber que
// ese numero es estimado. Existe una clase .aviso-provisorio en styles.css que nadie usa,
// justamente para esto. Mientras no se muestre, el flag sirve al encargado y no al
// operario — que es la mitad del valor que deberia tener.
//
// Los del yogur salen del audio del 2026-11-06 y del detalle del 10/11:
//
//   "Entran 70 cajas de yogurt por pallet. De 15 unidades cada caja en la marca Lácteos
//    Belgrano que es de 1 kg la presentación, y de 16 unidades en la marca Central
//    Lechera que son de 900 gramos."
//
// Por eso llevan `marca`: no es un formato con dos variantes, son dos formatos. Un pallet
// de Belgrano da 70 × 15 × 1 = 1.050 kg y uno de Central Lechera 70 × 16 × 0,9 = 1.008 kg.
// El numero sale de multiplicar, no de una constante: el dia que cambie la caja es una
// fila editada desde /app/envases y no una linea de codigo.
//
// El BIN sigue existiendo ("por el momento sigue apareciendo pero cada vez menos.
// Tendria que estar igual la opcion") y entra como un envase mas, de un solo bulto de
// ~500 sachets. Va PROVISORIO a proposito: los 500 siempre fueron "aproximadamente 500",
// y eso es exactamente lo que `provisorio` significa. Es tambien la diferencia de fondo
// entre las dos formas — un bin se estima a ojo, las cajas de un pallet se cuentan.
const envases = [
  { nombre: 'Caja 12 × 1 L',       bultos: 70, unidades: 12,  litros: 1,   provisorio: 0, orden: 1 },
  { nombre: 'Cajón lácteo x 18',   bultos: 40, unidades: 18,  litros: 1,   provisorio: 0, orden: 2 },
  { nombre: 'Cajón lácteo x 20',   bultos: 40, unidades: 20,  litros: 1,   provisorio: 1, orden: 3 },
  { nombre: 'Palangana 30',        bultos: 30, unidades: 18,  litros: 1,   provisorio: 0, orden: 4 },
  { nombre: 'Bandejón de colores', bultos: 30, unidades: 18,  litros: 1,   provisorio: 0, orden: 5 },

  { nombre: 'Pallet 70 cajas × 15', familia: 'yogur', unidad: 'kg', marca: 'Lácteos Belgrano',
    bultos: 70, unidades: 15,  litros: 1,   provisorio: 0, orden: 11 },
  { nombre: 'Pallet 70 cajas × 16', familia: 'yogur', unidad: 'kg', marca: 'Central Lechera',
    bultos: 70, unidades: 16,  litros: 0.9, provisorio: 0, orden: 12 },
  { nombre: 'Bin 500',              familia: 'yogur', unidad: 'kg',
    bultos: 1,  unidades: 500, litros: 1,   provisorio: 1, orden: 13 },
]

// Que familia hace cada marca. El yogur va en dos marcas: Obenac NO hace yogur
// (confirmado por el cliente 2026-09-14).
const marcasFamilias = [
  { marca: 'Lácteos Belgrano', familias: ['leche', 'yogur'] },
  { marca: 'Central Lechera', familias: ['leche', 'yogur'] },
  { marca: 'Obenac', familias: ['leche'] },
]

// Por que puede quedar observada una entrega de leche cruda.
//
// PUNTO DE PARTIDA, NO DATO DE LA FABRICA: solo "cortada" salio del cliente ("puede
// entrar una leche del tambo y que este cortada", 25/9); el resto son los problemas
// habituales de la leche cruda. Se editan desde /app/maestros sin tocar codigo.
//
// Va como catalogo y no como texto libre porque es lo que permite contar: tres operarios
// escribiendo "cortada", "Cortada" y "venia cortada" son tres cosas distintas para una
// consulta, y la pregunta que importa es "que tambo nos manda leche cortada seguido".
const motivosRecepcion = [
  'Cortada',
  'Con olor',
  'Temperatura alta',
  'Aguada',
  'Con sedimento',
  'Remito no coincide',
]

// Unidades por caja de yogur. El cliente lo dio como "aproximadamente 500" y decidio
// dejarlo fijo. Queda configurable y marcado como provisorio: si al contarlas resulta
// que varian, conviene que el operario cargue la cantidad real — igual que el rinde de
// la tina, que tampoco se asume.
// kilos_por_unidad = 1 (confirmado 2026-09-15). Los dos numeros se editan desde
// /envases.html sin tocar codigo.
const yogurCaja = { unidades_por_bin: 500, kilos_por_unidad: 1 }

// La gente de la fabrica, por sector y en el orden en que aparece en la tablet.
//
// Hasta el 2026-11-16 esto eran placeholders ("Operario 1", "Quesero 2") con un cartel
// que decia "reemplazar por las listas reales antes de instalar en planta". El cartel no
// alcanzo: la base de la planta se creo con los placeholders adentro, porque las listas
// reales se habian cargado a mano desde /app/maestros y vivian SOLO en la base de
// Supabase. Estan aca ahora para que la proxima base que se cree nazca con la gente de
// verdad; la que ya existe la corrige migraciones/010-maestros-reales.js.
//
// Son nombres de pila porque asi los cargo la fabrica: el operario se busca a si mismo en
// una lista de seis, no en un padron. Que VALENTIN aparezca en cinco sectores no es un
// error — son filas distintas, con UNIQUE (nombre, sector).
//
// RECEPCION SIGUE EN PLACEHOLDER. En Supabase ese sector tambien tenia nombres de
// prueba, asi que no hay lista real que copiar. Se deja en pie y no vacio: un sector sin
// ningun operario no puede registrar nada. Se carga con:
//   npm run operarios -- recepcion "Nombre" "Otro"
const operarios = [
  { nombre: 'POCO', sector: 'lecheria', orden: 1 },
  { nombre: 'JULIAN', sector: 'lecheria', orden: 2 },
  { nombre: 'EMILIO', sector: 'lecheria', orden: 3 },
  { nombre: 'FRANCO', sector: 'lecheria', orden: 4 },
  { nombre: 'JAVIER', sector: 'lecheria', orden: 5 },
  { nombre: 'GASTON', sector: 'lecheria', orden: 6 },

  { nombre: 'JULIAN', sector: 'yogures', orden: 1 },
  { nombre: 'GASTON', sector: 'yogures', orden: 2 },
  { nombre: 'FRANCO', sector: 'yogures', orden: 3 },
  { nombre: 'AGUSTIN', sector: 'yogures', orden: 4 },

  { nombre: 'CRISTIAN', sector: 'queseria', orden: 1 },
  { nombre: 'PABLO', sector: 'queseria', orden: 2 },
  { nombre: 'VALENTIN', sector: 'queseria', orden: 3 },
  { nombre: 'JUAN PABLO', sector: 'queseria', orden: 4 },
  { nombre: 'SEBASTIAN', sector: 'queseria', orden: 5 },
  { nombre: 'EDUARDO', sector: 'queseria', orden: 6 },

  { nombre: 'SEBASTIAN', sector: 'saladero', orden: 1 },
  { nombre: 'VALENTIN', sector: 'saladero', orden: 2 },
  { nombre: 'JUAN PABLO', sector: 'saladero', orden: 3 },
  { nombre: 'CRISTIAN', sector: 'saladero', orden: 4 },
  { nombre: 'PABLO', sector: 'saladero', orden: 5 },
  { nombre: 'EDUARDO', sector: 'saladero', orden: 6 },

  { nombre: 'EDUARDO', sector: 'maduracion', orden: 1 },
  { nombre: 'VALENTIN', sector: 'maduracion', orden: 2 },
  { nombre: 'SEBASTIAN', sector: 'maduracion', orden: 3 },
  { nombre: 'AGUSTIN', sector: 'maduracion', orden: 4 },
  { nombre: 'JUAN PABLO', sector: 'maduracion', orden: 5 },
  { nombre: 'CRISTIAN', sector: 'maduracion', orden: 6 },
  { nombre: 'PABLO', sector: 'maduracion', orden: 7 },

  { nombre: 'ALEJANDRO', sector: 'envasado', orden: 1 },
  { nombre: 'VALENTIN', sector: 'envasado', orden: 2 },

  { nombre: 'AGUSTIN', sector: 'pedidos', orden: 1 },
  { nombre: 'VALENTIN', sector: 'pedidos', orden: 2 },

  // PLACEHOLDER, ver arriba: no hay lista real de recepcion en ningun lado.
  { nombre: 'Recepción 1', sector: 'recepcion', orden: 1 },
  { nombre: 'Recepción 2', sector: 'recepcion', orden: 2 },
]

// Catalogo oficial de lacteosbelgrano.com.ar (2026-09-11), con los circuitos que dio el
// cliente el 2026-09-22 y las correcciones del 24/9. Detalle en docs/12-circuitos-del-queso.md.
//
// Las DOS columnas de circuito son independientes y hay que leerlas juntas:
//
//   pasa_por_sal = 0             -> no va al saladero: disponible apenas se produce
//   madura_antes_de_envasar = 1  -> va a camara DESNUDO: disponible al salir de camara
//
// Ojo con `madura` vs `madura_antes_de_envasar`: el cremoso y el tybo maduran, pero
// DESPUES de envasarse, asi que su maduracion no bloquea el envasado. Confundir las dos
// cosas es lo que tenia al cremoso fuera de la lista de envasado para siempre.
//
// activo = 0 en tres: Cheddar y Ricota no se estan produciendo, y "Mar del Plata" es el
// MISMO queso que el Pategras (confirmado 2026-09-24). Se dan de baja, no se borran: el
// Cheddar tiene 9 tinas registradas y el Mar del Plata 7.
//
// se_envasa: el sardo NO se envasa, confirmado en el audio 4.
const tiposQueso = [
  // masa: se envasan en el momento de elaboracion, sin pasar por sal
  { nombre: 'Mozzarella barra',    familia: 'blando',   se_envasa: 1, sal: 0, madura_antes: 0, orden: 1 },
  { nombre: 'Mozzarella cilindro', familia: 'blando',   se_envasa: 1, sal: 0, madura_antes: 0, orden: 2 },
  { nombre: 'Cremoso procesado',   familia: 'blando',   se_envasa: 1, sal: 0, madura_antes: 0, orden: 3 },
  // tampoco pasa por sal, aunque no sea de masa: el nombre lo dice
  { nombre: 'Por Salut sin sal',   familia: 'blando',   se_envasa: 1, sal: 0, madura_antes: 0, orden: 4 },
  // se salan y de ahi esperan envasado
  { nombre: 'Cremoso',             familia: 'blando',   se_envasa: 1, sal: 1, madura_antes: 0, orden: 5 },
  { nombre: 'Cremoso Extra',       familia: 'blando',   se_envasa: 1, sal: 1, madura_antes: 0, orden: 6 },
  { nombre: 'Por Salut',           familia: 'blando',   se_envasa: 1, sal: 1, madura_antes: 0, orden: 7 },
  { nombre: 'Tybo',                familia: 'semiduro', se_envasa: 1, sal: 1, madura_antes: 0, orden: 8 },
  { nombre: 'Provoleta',           familia: 'duro',     se_envasa: 1, sal: 1, madura_antes: 0, orden: 9 },
  // van a camara de maduracion SIN envasar antes
  { nombre: 'Pategrás',            familia: 'semiduro', se_envasa: 1, sal: 1, madura_antes: 1, orden: 10 },
  { nombre: 'Fontina',             familia: 'semiduro', se_envasa: 1, sal: 1, madura_antes: 1, orden: 11 },
  { nombre: 'Gouda',               familia: 'semiduro', se_envasa: 1, sal: 1, madura_antes: 1, orden: 12 },
  { nombre: 'Sardo',               familia: 'duro',     se_envasa: 0, sal: 1, madura_antes: 1, orden: 13 },
  { nombre: 'Reggianito',          familia: 'duro',     se_envasa: 1, sal: 1, madura_antes: 1, orden: 14 },
  { nombre: 'Parmesano',           familia: 'duro',     se_envasa: 1, sal: 1, madura_antes: 1, orden: 15 },
  { nombre: 'Provolone',           familia: 'duro',     se_envasa: 1, sal: 1, madura_antes: 1, orden: 16 },
  // de baja: no se estan produciendo, o son duplicados
  { nombre: 'Cheddar en barra',    familia: 'semiduro', se_envasa: 1, sal: 1, madura_antes: 1, orden: 17, activo: 0 },
  { nombre: 'Mar del Plata',       familia: 'semiduro', se_envasa: 1, sal: 1, madura_antes: 1, orden: 18, activo: 0 },
  // La ricota se hace del SUERO: no pasa por tina, saladero ni maduracion. Hoy no se
  // produce, asi que queda de baja y su circuito real sigue sin definir (pregunta C7).
  { nombre: 'Ricota',              familia: 'semiduro', se_envasa: 1, sal: 0, madura_antes: 0, orden: 19, activo: 0 },
]

// ---------------------------------------------------------------------------
// DIAS DE MADURACION - VALORES DE REFERENCIA, NO CONFIRMADOS POR LA FABRICA
// ---------------------------------------------------------------------------
// Son puntos de partida tipicos para cada tipo de queso, cargados para que el sistema
// arranque mostrando algo. NO salen de ningun audio ni de la fabrica.
//
// Quedan marcados con dias_provisorios = 1 y la pantalla lo dice: mientras ese flag
// este en 1, los dias se muestran como "de referencia". En cuanto el maestro quesero
// dicte los reales, se corrigen desde /maduracion-dias.html y el flag pasa a 0.
//
// min = antes de esto no se vende | optimo = el punto | max = se esta pasando
const maduracion = {
  // Blandos: no maduran, salen de sal y se envasan.
  'Cremoso':             { madura: 0 },
  'Cremoso Extra':       { madura: 0 },
  'Mozzarella barra':    { madura: 0 },
  'Mozzarella cilindro': { madura: 0 },
  'Por Salut':           { madura: 0 },
  'Por Salut sin sal':   { madura: 0 },
  'Ricota':              { madura: 0 },   // es fresca, no madura pese a figurar entre los semiduros
  'Cremoso procesado':   { madura: 0 },
  // El tybo es un queso BARRA y funciona como el cremoso: sale de sal y espera envasado,
  // no pasa por camara (confirmado por el cliente 2026-09-24). Estaba en 1 con dias de
  // referencia de semiduro, que lo hacian aparecer en la tablet de maduracion.
  'Tybo':                { madura: 0 },
  // Semiduros
  'Pategrás':            { madura: 1, min: 30,  opt: 45,  max: 75 },
  'Fontina':             { madura: 1, min: 30,  opt: 45,  max: 70 },
  'Gouda':               { madura: 1, min: 30,  opt: 60,  max: 90 },
  'Cheddar en barra':    { madura: 1, min: 60,  opt: 90,  max: 180 },
  'Mar del Plata':       { madura: 1, min: 30,  opt: 45,  max: 70 },
  // Duros
  'Sardo':               { madura: 1, min: 90,  opt: 150, max: 270 },
  'Reggianito':          { madura: 1, min: 150, opt: 180, max: 300 },
  'Parmesano':           { madura: 1, min: 180, opt: 240, max: 365 },
  'Provolone':           { madura: 1, min: 60,  opt: 120, max: 240 },
  'Provoleta':           { madura: 1, min: 20,  opt: 30,  max: 60 },
}

const insertMarca = db.prepare(
  'INSERT INTO marcas (nombre, es_propia, orden) VALUES (@nombre, @es_propia, @orden)'
)
const insertProducto = db.prepare(
  'INSERT INTO productos (nombre, familia, orden) VALUES (@nombre, @familia, @orden)'
)
const insertOperario = db.prepare(
  'INSERT INTO operarios (nombre, sector, orden) VALUES (@nombre, @sector, @orden)'
)
// Los tambos que entregan, con el numero que la fabrica les da en la planilla.
//
// Hasta el 2026-11-16 esto eran seis numeros sueltos sacados de la planilla del 05.09.26,
// SIN nombre: en la pantalla de recepcion el operario veia "5" y tenia que saber de
// memoria que ese era LA LUISA. Los nombres los habia cargado la fabrica a mano y vivian
// solo en Supabase. Misma historia que los operarios, misma correccion.
//
// MENENDEZ va como ocasional: entrega de vez en cuando y aparece en "Otros tambos", no en
// la planilla diaria (ver migraciones/007-tambos-ocasionales.js).
//
// OJO: el 11 y el 12 se llaman los dos "CERR H". Asi estaban cargados. Dos renglones con
// el mismo texto es una eleccion a ciegas para el operario, pero inventarles un nombre
// seria peor que copiar lo que la fabrica escribio: se distinguen desde /app/maestros.
const tambos = [
  { numero: 2,  nombre: 'SUSANA',     orden: 1,  ocasional: 0 },
  { numero: 4,  nombre: 'MURUAGA',    orden: 2,  ocasional: 0 },
  { numero: 5,  nombre: 'LA LUISA',   orden: 3,  ocasional: 0 },
  { numero: 9,  nombre: 'MENENDEZ',   orden: 4,  ocasional: 1 },
  { numero: 10, nombre: 'TUMMER',     orden: 5,  ocasional: 0 },
  { numero: 7,  nombre: 'ALCHIDAI',   orden: 6,  ocasional: 0 },
  { numero: 1,  nombre: 'FINNEGAN',   orden: 7,  ocasional: 0 },
  { numero: 8,  nombre: 'CESA',       orden: 8,  ocasional: 0 },
  { numero: 11, nombre: 'CERR H',     orden: 9,  ocasional: 0 },
  { numero: 12, nombre: 'CERR H',     orden: 10, ocasional: 0 },
  { numero: 6,  nombre: 'CERRILLO B', orden: 11, ocasional: 0 },
  { numero: 14, nombre: 'GROSSI',     orden: 12, ocasional: 0 },
  { numero: 13, nombre: 'JULIVER',    orden: 13, ocasional: 0 },
  { numero: 15, nombre: 'KIRO',       orden: 14, ocasional: 0 },
  { numero: 3,  nombre: 'WEIS FASON', orden: 15, ocasional: 0 },
  { numero: 20, nombre: 'YATASTO',    orden: 16, ocasional: 0 },
]

// PLACEHOLDER - la lista real de clientes la tiene el encargado.
const clientes = [
  { nombre: 'Cliente 1', orden: 1 },
  { nombre: 'Cliente 2', orden: 2 },
  { nombre: 'Cliente 3', orden: 3 },
  { nombre: 'Cliente 4', orden: 4 },
  { nombre: 'Cliente 5', orden: 5 },
]

// `ocasional` la agrega la migracion 007, igual que `familia`/`unidad`/`marca_id` en
// envases las agrega la 009: el seed corre DESPUES de las migraciones, nunca antes.
const insertTambo = db.prepare(
  'INSERT INTO tambos (numero, nombre, orden, ocasional) VALUES (@numero, @nombre, @orden, @ocasional)'
)
const insertOpcionTablet = db.prepare(
  'INSERT INTO opciones_tablet (clave, nombre, descripcion, activo, orden) VALUES (@clave, @nombre, @descripcion, false, @orden)'
)
const insertSeccion = db.prepare(
  'INSERT INTO tablero_secciones (clave, nombre, descripcion, visible, orden) VALUES (@clave, @nombre, @descripcion, true, @orden)'
)
const insertEnvase = db.prepare(`
  INSERT INTO envases
    (nombre, bultos_por_pallet, unidades_por_bulto, litros_por_unidad, provisorio, orden,
     familia, unidad, marca_id)
  VALUES
    (@nombre, @bultos, @unidades, @litros, @provisorio, @orden,
     @familia, @unidad, @marca_id)
`)
const insertMarcaFamilia = db.prepare(
  'INSERT OR IGNORE INTO marcas_familias (marca_id, familia) VALUES (?, ?)'
)
const insertCliente = db.prepare(
  'INSERT INTO clientes (nombre, orden) VALUES (@nombre, @orden)'
)
const insertTipoQueso = db.prepare(
  `INSERT INTO tipos_queso (nombre, familia, se_envasa, pasa_por_sal, madura_antes_de_envasar, activo, orden)
   VALUES (@nombre, @familia, @se_envasa, @sal, @madura_antes, @activo, @orden)`
)

async function cargar() {
  if ((await db.prepare('SELECT COUNT(*) n FROM marcas').get()).n === 0) {
    for (const m of marcas) await insertMarca.run(m)
    console.log(`  marcas:    ${marcas.length}`)
  }
  const existeProducto = db.prepare('SELECT 1 FROM productos WHERE nombre = ? AND familia = ?')
  const nuevosProductos = []
  for (const p of productos) if (!(await existeProducto.get(p.nombre, p.familia))) nuevosProductos.push(p)
  for (const p of nuevosProductos) await insertProducto.run(p)
  if (nuevosProductos.length) console.log(`  productos: +${nuevosProductos.length}`)
  // Idempotente por nombre+sector: agregar un operario nuevo no obliga a borrar la base.
  const existeOperario = db.prepare('SELECT 1 FROM operarios WHERE nombre = ? AND sector = ?')
  const nuevos = []
  for (const o of operarios) if (!(await existeOperario.get(o.nombre, o.sector))) nuevos.push(o)
  for (const o of nuevos) await insertOperario.run(o)
  if (nuevos.length) console.log(`  operarios: +${nuevos.length}`)
  // Idempotente por nombre: agregar un queso nuevo al catálogo no obliga a borrar la
  // base ni pisa los que ya están cargados.
  const existeQueso = db.prepare('SELECT 1 FROM tipos_queso WHERE nombre = ?')
  const nuevosQuesos = []
  for (const q of tiposQueso) if (!(await existeQueso.get(q.nombre))) nuevosQuesos.push(q)
  // `activo` viene sólo en los que van de baja, así que el resto se completa acá en vez
  // de repetir `activo: 1` en dieciséis líneas.
  for (const q of nuevosQuesos) await insertTipoQueso.run({ activo: 1, ...q })
  if (nuevosQuesos.length) console.log(`  quesos:    +${nuevosQuesos.length}`)
  if ((await db.prepare('SELECT COUNT(*) n FROM clientes').get()).n === 0) {
    for (const c of clientes) await insertCliente.run(c)
    console.log(`  clientes:  ${clientes.length}  <-- PLACEHOLDER, reemplazar`)
  }

  // Idempotente por nombre, como los quesos: si el encargado agregó un motivo propio o
  // dio de baja alguno de estos, un seed posterior no se lo pisa.
  const existeMotivo = db.prepare('SELECT 1 FROM motivos_recepcion WHERE nombre = ?')
  const insertMotivo = db.prepare(
    'INSERT INTO motivos_recepcion (nombre, activo, orden) VALUES (@nombre, true, @orden)'
  )
  const nuevosMotivos = []
  for (const [i, nombre] of motivosRecepcion.entries()) {
    if (!(await existeMotivo.get(nombre))) nuevosMotivos.push({ nombre, orden: i + 1 })
  }
  for (const m of nuevosMotivos) await insertMotivo.run(m)
  if (nuevosMotivos.length) console.log(`  motivos:   +${nuevosMotivos.length}  <-- punto de partida, revisar`)

  const existeTambo = db.prepare('SELECT 1 FROM tambos WHERE numero = ?')
  const nuevosTambos = []
  for (const x of tambos) if (!(await existeTambo.get(x.numero))) nuevosTambos.push(x)
  for (const x of nuevosTambos) await insertTambo.run(x)
  if (nuevosTambos.length) console.log(`  tambos:    +${nuevosTambos.length}`)

  // Idempotente por nombre, igual que los quesos.
  const existeEnvase = db.prepare('SELECT 1 FROM envases WHERE nombre = ?')
  const nuevosEnvases = []
  for (const e of envases) if (!(await existeEnvase.get(e.nombre))) nuevosEnvases.push(e)
  // La marca del formato viaja por NOMBRE y se resuelve acá: el id no se conoce al
  // escribir la lista, y clavarlo a mano es el tipo de numero que se rompe en silencio
  // cuando la base se recrea.
  const buscarMarca = db.prepare('SELECT id FROM marcas WHERE nombre = ?')
  for (const e of nuevosEnvases) {
    const m = e.marca ? await buscarMarca.get(e.marca) : null
    if (e.marca && !m) throw new Error(`el envase "${e.nombre}" apunta a una marca inexistente: ${e.marca}`)
    await insertEnvase.run({
      ...e,
      familia: e.familia ?? 'leche',
      unidad: e.unidad ?? 'L',
      marca_id: m?.id ?? null,
    })
  }
  if (nuevosEnvases.length) console.log(`  envases:   +${nuevosEnvases.length}`)

  // Idempotente por clave: agregar una seccion nueva al tablero no pisa lo que el
  // encargado ya decidio mostrar u ocultar.
  const existeSeccion = db.prepare('SELECT 1 FROM tablero_secciones WHERE clave = ?')
  const nuevasSecciones = []
  for (const s of seccionesTablero) if (!(await existeSeccion.get(s.clave))) nuevasSecciones.push(s)
  for (const s of nuevasSecciones) await insertSeccion.run(s)
  if (nuevasSecciones.length) console.log(`  tablero:   +${nuevasSecciones.length} secciones`)

  const existeOpcion = db.prepare('SELECT 1 FROM opciones_tablet WHERE clave = ?')
  const nuevasOpciones = []
  for (const o of opcionesTablet) if (!(await existeOpcion.get(o.clave))) nuevasOpciones.push(o)
  for (const o of nuevasOpciones) await insertOpcionTablet.run(o)
  if (nuevasOpciones.length) console.log(`  tablets:   +${nuevasOpciones.length} opciones`)

  // Que familia hace cada marca. INSERT OR IGNORE: no pisa lo que ya este.
  const marcaPorNombre = db.prepare('SELECT id FROM marcas WHERE nombre = ?')
  let relaciones = 0
  for (const { marca, familias } of marcasFamilias) {
    const m = await marcaPorNombre.get(marca)
    if (!m) continue
    for (const f of familias) relaciones += (await insertMarcaFamilia.run(m.id, f)).changes
  }
  if (relaciones) console.log(`  marcas×familias: +${relaciones}`)

  // Datos de la caja de yogur, solo mientras sigan marcados como provisorios.
  const ponerYogur = db.prepare(`
    UPDATE productos
       SET unidades_por_bin = @unidades_por_bin, kilos_por_unidad = @kilos_por_unidad
     WHERE familia = 'yogur' AND datos_provisorios = 1
  `)
  const tocadosYogur = (await ponerYogur.run(yogurCaja)).changes
  if (tocadosYogur) {
    console.log(`  yogur:     ${tocadosYogur} productos con ${yogurCaja.unidades_por_bin} u/caja (APROXIMADO)`)
  }

  // Los pallets viejos no tenian envase: se les asigna el unico formato que existia.
  const sinEnvase = (await db.prepare('SELECT COUNT(*) n FROM registros_pallet WHERE envase_id IS NULL').get()).n
  if (sinEnvase) {
    const caja = await db.prepare("SELECT id FROM envases WHERE nombre = 'Caja 12 × 1 L'").get()
    if (caja) {
      await db.prepare('UPDATE registros_pallet SET envase_id = ? WHERE envase_id IS NULL').run(caja.id)
      console.log(`  ${sinEnvase} pallets viejos asignados al formato en caja`)
    }
  }

  // Los dias de maduracion se aplican siempre, pero SOLO sobre los quesos que todavia
  // tienen sus valores marcados como provisorios: si el quesero ya los corrigio, un
  // seed posterior no puede pisarselos.
  const ponerDias = db.prepare(`
    UPDATE tipos_queso
       SET madura = @madura, dias_minimos = @min, dias_optimos = @opt, dias_maximos = @max
     WHERE nombre = @nombre AND dias_provisorios = 1
  `)
  let tocados = 0
  for (const [nombre, m] of Object.entries(maduracion)) {
    tocados += (await ponerDias.run({
      nombre,
      madura: m.madura,
      min: m.min ?? null,
      opt: m.opt ?? null,
      max: m.max ?? null,
    })).changes
  }
  if (tocados) console.log(`  maduración: ${tocados} quesos con días DE REFERENCIA (a confirmar)`)
}

await cargar()
console.log('Seed listo.')
