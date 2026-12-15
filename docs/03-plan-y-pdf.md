# 3 · Plan de tratamiento y PDF

## Cómo se usa

1. Pasa al modo **Plan**: la cara se pone de frente y deja de girar.
2. Elige el **producto** y la **herramienta**. Las herramientas están en la barra flotante sobre la cara y en el panel:

   | Herramienta | Qué hace |
   |---|---|
   | **Punto** | Un pinchazo donde se toca |
   | **Línea** | Se arrastra sobre la piel: retroinyección, hilo o vector. Si se empieza a arrastrar fuera de la cara, la cabeza gira |
   | **Zona** | Marca la zona anatómica entera; si se vuelve a tocar, se quita |
   | **Borrar** | Quita la marca más cercana al toque |
   | **Mover** | Gira y acerca la cara sin marcar nada |

3. **Espejo** (activado de serie): cada marca se repite en el otro lado de la cara. En la línea media (entrecejo, centro del labio) no se duplica.
4. **Ajusta las cantidades:** la de cada marca se cambia en la lista. La de las marcas nuevas, en «Cada marca nueva».
5. Rellena paciente, profesional, fecha y notas, y pulsa **Descargar PDF**.

Para deshacer: el botón o **Ctrl+Z** (hasta 60 pasos). «Empezar otro plan» deja la hoja en blanco, pero conserva el profesional y los tamaños de envase.

## Productos (`plan.ts`)

| Producto | Unidad | De partida (punto · línea · zona) | Envase para contar |
|---|---|---|---|
| Toxina botulínica | U | 4 · 4 · 10 | vial de 100 U |
| Ácido hialurónico | ml | 0,1 · 0,2 · 1 | jeringa de 1 ml |
| Hidroxiapatita cálcica | ml | 0,2 · 0,3 · 1,5 | jeringa de 1,5 ml |
| Ácido poliláctico | ml | 0,2 · 0,5 · 2 | vial reconstituido de 8 ml |
| Polinucleótidos | ml | 0,05 · 0,1 · 1 | jeringa de 2 ml |
| Mesoterapia / skinbooster | ml | 0,05 · 0,1 · 1 | vial de 2 ml |
| Plasma rico en plaquetas | ml | 0,1 · 0,2 · 2 | — |
| Ácido desoxicólico | ml | 0,2 · 0,2 · 2 | vial de 2 ml |
| Hilos tensores | hilos | 1 · 1 · 4 | — |
| Láser · Radiofrecuencia / microagujas · Peeling · Nota | sin cantidad | — | — |

**Las cantidades de partida son ejemplos para no empezar de cero.** Se cambian en cada marca y quien vaya a usarlo debe revisarlas. El tamaño de envase de cada producto se puede cambiar en el bloque «Total».

Para añadir un producto, basta con añadir una entrada a `PRODUCTOS`, con su color, unidad, dosis, envase y paso del campo numérico. Nada más depende de la lista.

## Cómo se cuenta

- **Marca en espejo:** cuenta **dos veces** (un punto en cada lado). Por eso en la lista y en el PDF pone «4 U por lado».
- **Zona:** su cantidad es **el total de la zona**, aunque la zona incluya los dos lados.
- **Envases:** `Math.ceil(total / tamaño)`. Un vial empezado es un vial que se abre: 1,05 ml de ácido hialurónico son 2 jeringas.

## El formato del plan

El plan se guarda en `localStorage` (clave `estetica-facial-plan-v1`) con este formato:

```ts
interface Plan {
  datos: { paciente: string; profesional: string; fecha: string /* AAAA-MM-DD */; notas: string };
  marcas: MarcaPlan[];
  envases: Record<string, number>; // tamaño de envase propio por producto, si no es el de serie
}

interface MarcaPlan {
  id: string;
  tipo: 'punto' | 'linea' | 'zona';
  producto: string;          // id de PRODUCTOS
  cantidad: number | null;   // por punto o línea (por lado si va en espejo); en las zonas, el total
  zona: ZonaId | null;       // en las líneas, la zona que más pisa
  puntos: number[];          // x, y, z seguidos, en el marco de la cabeza (vacío en las zonas)
  normales: number[];        // la normal de la piel en cada punto
  espejo: boolean;
  nota?: string;
}
```

Las coordenadas están en el **marco de la cabeza**, no en el de la pantalla. Por eso un plan guardado se vuelve a ver igual sea cual sea la cámara, y el espejo consiste solo en cambiar el signo de x.

`leerPlan()` descarta todo lo que no entiende: un JSON roto o productos que ya no existen. Un ejemplo completo está en [`ejemplos/plan-ejemplo.json`](../ejemplos/plan-ejemplo.json).

**Privacidad:** el plan lleva el nombre del paciente y **no sale del navegador**. Ni la demo ni el componente lo envían a ningún sitio.

## El PDF

`informe(plan, fotos, nombreZona)` (`informe.ts`) devuelve los bytes de un A4 con:

1. Título, fecha, paciente y profesional.
2. La cara **de frente** (grande) y **de los dos lados**, con las marcas numeradas en el color de su producto.
3. **Productos:** cuántos puntos, líneas y zonas lleva cada uno, el total y los envases.
4. **Detalle:** una fila por marca, con número, producto, zona, tipo («Punto, bilateral») y cantidad. Si una marca lleva nota, va debajo de su fila.
5. Notas, aviso y sitio para la firma del profesional y la del paciente.
6. Un pie en cada página con «Página x de n».

Si todo cabe en una hoja **reduciendo un poco las fotos**, las reduce. Si no, la tabla continúa en otra página y repite la cabecera.

Las fotos las hace `EscenaCara.fotos()`: un JPEG de 900 × 900 por vista, con fondo claro y luz clínica. Las etiquetas que se pisarían (marcas muy juntas) se empujan entre sí hasta que caben.

### El escritor de PDF (`pdf.ts`)

Está escrito a mano para no añadir una dependencia de cientos de kB y para no necesitar nada que una política de seguridad (CSP) estricta pueda bloquear. Usa:

- **Texto:** las fuentes estándar `Helvetica` y `Helvetica-Bold`, que todo lector de PDF trae, con codificación **WinAnsi**. Así salen bien las tildes, la ñ, «·», «—» y «€». Lo que no existe en WinAnsi se cambia por lo más parecido (CO₂ → CO2). El texto se mide con la tabla de anchos de Helvetica (AFM), para poder partir párrafos y alinear a la derecha.
- **Imágenes:** los JPEG se meten tal cual con `/DCTDecode`, sin recomprimir.
- **Formas:** rectángulos (con esquinas redondeadas), líneas y círculos (con curvas de Bézier).
- **Coordenadas:** en puntos, desde arriba a la izquierda, como en pantalla. Por dentro se invierten.
- **Estructura:** la tabla `xref` se calcula con los desplazamientos reales. Las pruebas comprueban que cada entrada apunta a su objeto.

Para usarlo en otra cosa:

```ts
const pdf = new Pdf();
pdf.texto(40, 60, 'Hola, ñandú', { tam: 18, negrita: true });
pdf.rect(40, 80, 200, 60, { relleno: '#f1efeb', radio: 8 });
pdf.imagen(jpegBytes, 900, 900, 40, 160, 200, 200);
pdf.pagina();
const bytes = pdf.bytes({ titulo: 'Prueba' });
```
