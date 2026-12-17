# 1 · Arquitectura

Todo ocurre en el navegador. Hay tres piezas, y cada una no sabe nada de las demás más allá de su interfaz:

```
┌──────────────────────── Estetica (estetica.ts/.html) ─────────────────────────┐
│  señales: modo, zona elegida, búsqueda, luz, giro…       PlanEstado (plan)    │
│        │  effect()                                         │                  │
│        ▼                                                   ▼                  │
│  EscenaCara  ◄──── marcar · enfocar · luz · girar · herramienta · plan        │
│  (escena.ts)  ────► alPasar · alTocar · alPunto · alTrazo · alBorrar          │
│        │                                                                      │
│        └── fotos() ──► informe.ts ──► pdf.ts ──► Blob «application/pdf»       │
└───────────────────────────────────────────────────────────────────────────────┘
```

## La pantalla (`estetica.ts`)

Es un componente *standalone* de Angular, con `OnPush` y señales. Guarda el estado de la interfaz: el modo (`zonas`, `tratamientos`, `proporciones` o `plan`), la zona elegida, la que está bajo el puntero, la búsqueda, la luz y si la cabeza gira sola. Unos `effect()` pasan ese estado a la escena.

> En esos efectos las señales se leen **antes** de llamar a `this.escena?.…`. Si se escribe `this.escena?.luz(this.luz())`, mientras la escena carga la llamada se corta en el `?.`, la señal no se llega a leer y el efecto ya no vuelve a saltar.

La escena (con three.js) se carga con `import()` dentro de `afterNextRender`. Así three solo baja cuando hace falta y nunca se ejecuta en el servidor si la app usa SSR.

## La escena (`escena.ts`)

`montarCara(THREE, OrbitControls, canvas, opciones)` devuelve un `EscenaCara`. No depende de Angular. Por dentro hace esto:

- **Carga el modelo** (`figuras/cabeza-v1.bin`, un glTF binario) y, para cada vértice, calcula su zona con `zonaDe` (`zonas-malla.ts`). Luego busca las fronteras exactas (`fronteras.ts`).
- **Tiñe con un sombreador:** a `MeshPhysicalMaterial` se le añade código con `onBeforeCompile`. Cada vértice lleva atributos con un campo con signo (dentro o fuera de la zona elegida, de la que está bajo el puntero y de las del plan). El fragmento tiñe con `smoothstep(fwidth)`, así el borde sale nítido a cualquier distancia.
- **Mueve la cámara** con `OrbitControls` (con inercia y sin desplazamiento lateral). Al elegir una zona, la cámara «vuela» hasta ella con una curva suave. Con «reducir movimiento» salta directamente.
- **Responde a toques y trazos:** un rayo desde el puntero da el punto, la normal y la zona. Un toque corto elige zona o pone un punto. Con la herramienta «línea», arrastrar sobre la piel traza (la órbita se aparta mientras dura el trazo).
- **Pinta el plan:** bolitas en los pinchazos, tubos finos (`TubeGeometry` sobre una `CatmullRomCurve3`) en las líneas y las zonas teñidas con el color de su producto, con su contorno.
- **Hace las fotos para el PDF:** tres cámaras fijas (frente y los dos lados) con luz clínica. Encima se dibujan las etiquetas numeradas, que se empujan entre sí para no pisarse. Después todo vuelve a como estaba antes de que se vea un solo fotograma.

- **Enseña la cabeza del paciente** (`busto/vista.ts`) en vez de la porcelana. Las dos son «superficies» (`busto/superficie.ts`): mallas en las que cada vértice sabe qué sitio tiene en la porcelana. Zonas, fronteras y marcas se calculan siempre con ese sitio, así que valen para cualquier cara.

## La cabeza del paciente (`cara/` y `busto/`)

`cara/captura.ts` es el diálogo: cámara, vídeo o fotos. `busto/hacer.ts` recibe las imágenes elegidas, las prepara en la pantalla (MediaPipe necesita el DOM) y encarga la reconstrucción a un *worker* (`busto/obrero.ts`). El resultado, un `Busto` (`busto/tipos.ts`), se guarda en IndexedDB (`busto/guardado.ts`) y se pasa a la escena. Los pasos están en [06-cara-del-paciente.md](06-cara-del-paciente.md#cómo-funciona).

## El plan (`plan*.ts`)

- `plan.ts` es lógica pura: productos, el tipo `Plan`, los totales, los viales y el guardado en `localStorage`.
- `plan-estado.ts` (`PlanEstado`) envuelve el plan en señales, con deshacer. Lo comparten la pantalla y el panel.
- `plan-panel.ts` tiene dos componentes: `PlanPanel` (el panel de la derecha) y `PlanBarra` (la barra flotante sobre la cara).

El PDF lo monta `informe.ts`, y `pdf.ts` escribe los bytes. Se explica en [03-plan-y-pdf.md](03-plan-y-pdf.md).

## Pruebas

`npm test` lanza Vitest con el constructor `@angular/build:unit-test`. Hay pruebas de:

- el reparto de zonas (`zonas-malla.spec.ts`), con puntos conocidos de la cara;
- las fronteras (`fronteras.spec.ts`);
- el catálogo (que toda zona tenga tratamientos y que toda ficha usada exista);
- la búsqueda;
- el plan y el PDF (`plan.spec.ts`): totales, viales, espejo, WinAnsi, tabla `xref` correcta y paso a una segunda página;
- la cabeza del paciente (`busto/busto.spec.ts`) y la elección de imágenes (`cara/coleccion.spec.ts`);
- `color-css`.
