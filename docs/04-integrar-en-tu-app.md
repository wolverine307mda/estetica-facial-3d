# 4 · Integrarlo en tu aplicación

El componente se puede llevar tal cual a cualquier aplicación Angular moderna (componentes *standalone* y señales; está probado con Angular 22).

## 1. Copia los archivos

```
src/app/figuras/estetica/    → todo (menos los .spec.ts, si no quieres las pruebas)
src/app/figuras/comun.ts     → preferencia de giro e iconos
src/app/core/color-css.ts    → pasa variables CSS a #rrggbb para three.js
public/figuras/cabeza-v1.bin → la cabeza de porcelana (y creditos.json)
public/figuras/busto-v1.bin  → la cabeza de la que parte la del paciente (6 MB)
public/figuras/ejemplo/      → la cabeza de ejemplo (opcional)
```

Si cambias la estructura de carpetas, corrige los dos `import` relativos de `estetica.ts` (`../../core/color-css` y `../comun`).

## 2. Dependencias

```bash
npm install three @mediapipe/tasks-vision
npm install -D @types/three
```

El motor de MediaPipe se sirve con tu aplicación. En `angular.json`, dentro de `assets`:

```json
{ "glob": "vision_wasm_internal.*", "input": "node_modules/@mediapipe/tasks-vision/wasm", "output": "mediapipe" }
```

Sus dos modelos se bajan de Google la primera vez. Para servirlos tú, descárgalos y cambia `MODELO` en `cara/detector.ts` y `MODELO_RECORTE` en `busto/mascara.ts`.

## 3. La ruta

```ts
// app.routes.ts
{ path: 'estetica', loadComponent: () => import('./figuras/estetica/estetica').then((m) => m.Estetica) },
```

El componente trae un enlace «volver» a `/figuras`. Puedes cambiarlo en la primera línea de `estetica.html` o, como hace esta demo, ocultarlo con `app-estetica .volver { display: none }`.

## 4. Las variables CSS

El componente no trae colores propios: usa variables globales. Defínelas con los colores de tu aplicación. Puedes partir de [`src/styles.css`](../src/styles.css), que trae noche y día (`[data-mode='light']` en `<html>`).

| Variable | Para qué |
|---|---|
| `--brand` · `--on-brand` | Color de marca (tinte de la zona elegida, botones activos y acentos) y lo que se escribe encima |
| `--acento` · `--tono-titulo` | Texto destacado y títulos |
| `--fondo` · `--tarjeta` · `--tarjeta-2` | Fondo de página y superficies |
| `--texto` · `--soft` · `--warn` | Texto, texto secundario y avisos |
| `--vidrio` · `--vidrio-fuerte` · `--vidrio-flota` · `--vidrio-borde` | Paneles, botones flotantes y bordes |
| `--desenfoque-flota` · `--brillo` · `--sombra-interior` · `--elev-2` · `--elev-3` · `--sombra-flota` | Efecto cristal y sombras (pueden ser `none`) |
| `--radio-m` · `--radio-l` · `--radio-xl` | Redondeo de paneles y del escenario |
| `--dur-1` · `--dur-2` · `--dur-3` · `--ease-out` · `--ease-in-out` | Tiempos y curvas de las transiciones |
| `--tactil` · `--seguro-arriba` | Lo menos que mide lo que se pulsa (44 px) y el hueco de la barra de estado del móvil |
| `--font-text` · `--font-code` | Tipografías |
| `--step-small` · `--step-title` · `--step-head` | Tamaños de letra |

Además, el componente usa la clase global `.icon` para sus iconos de trazo (está en `src/styles.css`).

El alto del estudio 3D se controla con `--alto`, que el componente define en su `:host`. Para cambiarlo desde fuera:

```css
app-estetica { --alto: calc(100dvh - 120px) !important; }
```

## 5. El modelo y la política de seguridad

- El modelo se pide en `figuras/cabeza-v1.bin`, una ruta **relativa** a `<base href>`. Si lo sirves en otra ruta, cambia la constante `MODELO` en `escena.ts`.
- Es un glTF binario (`.glb`) con extensión `.bin`, porque hay servidores que no entregan `.glb` con el tipo correcto. Si el tuyo sí lo hace, puedes renombrarlo.
- Va **sin comprimir** (2,2 MB), para no depender de un descompresor. Si quieres, comprímelo con `gltf-transform` y carga el descompresor en `escena.ts`.
- El estudio y el PDF no necesitan nada especial de la CSP. La **cara del paciente**, sí:

  | Directiva | Para qué |
  |---|---|
  | `script-src 'self' 'wasm-unsafe-eval'` | El motor de MediaPipe es WebAssembly |
  | `worker-src 'self'` | La reconstrucción corre en su propio hilo (si no la pones, vale la de `script-src`) |
  | `img-src 'self' blob: data:` | La piel terminada y las miniaturas |
  | `media-src 'self' blob:` | Ver el vídeo que se sube |
  | `connect-src 'self' https://storage.googleapis.com/mediapipe-models/` | Los modelos, si no los sirves tú. MediaPipe intenta además mandar estadísticas de uso a Google: con esta línea no puede |

- La cámara pide HTTPS y, si mandas `Permissions-Policy`, `camera=(self)`.
- Si actualizas el modelo y usas un *service worker*, cambia la versión en el nombre del archivo (`-v2`) para que no se quede el viejo en caché.

## 6. Lo que guarda en el navegador

| Clave de `localStorage` | Qué |
|---|---|
| `estetica-facial-plan-v1` | El plan de tratamiento en curso, que incluye el nombre del paciente |
| `estetica-facial-giro` | Si la cabeza gira sola |
| `estetica-facial-llena` | En el móvil, si la cabeza ocupa toda la pantalla |
| `estetica-facial-pista` | Si ya se ha tocado la cabeza (deja de salir la pista) |
| `estetica-facial-ojos-cerrados` | Qué caras (por la hora en que se hicieron) se ven con los ojos cerrados |

La cabeza del paciente va a **IndexedDB** (base `estetica-facial`, almacén `busto`): solo la última, hasta que se borra desde el diálogo. No se guardan las fotos, pero es su cara.

Para guardarla en otro sitio (por usuario, en tu servidor), da tu propio `ENTORNO` (`entorno.ts`) en los `providers` de la ruta: dónde se lee y se guarda la cabeza, la clave del plan y el texto de privacidad del diálogo. `busto/embalar.ts` la deja en un solo archivo.

Con un servidor que las guarde, también se pueden ofrecer **las fotos con la cara**, para rehacerla con una versión nueva sin repetir la captura: pon en `fotos` lo que se le dice al paciente y la casilla aparece en el diálogo. Las sube `cara/fotos-cara.ts` (`POST /api/estetica/fotos`, un formulario con cada `foto`, `espejo` y `peinado`; contesta `{ fotos }`) y ese número llega a `guardar`. De serie `fotos` va vacío y no se ofrece. La captura pide `HttpClient` aunque no se use: la app tiene que dar `provideHttpClient()`.

Si tu aplicación tiene usuarios, quizá quieras limpiar el plan y la cabeza al cerrar sesión, o guardarlo en tu servidor **con las medidas que exijan los datos de salud**. El formato del plan está en [03-plan-y-pdf.md](03-plan-y-pdf.md).

## 7. Textos y contenido clínico

Todo está en español:

- el contenido clínico, en `zonas-catalogo.ts`;
- las palabras de la búsqueda y sus sinónimos, en `busqueda.ts`;
- los productos del plan, en `plan.ts`.

El catálogo es **información orientativa**: revísalo con un profesional sanitario antes de usarlo con pacientes, sobre todo los rangos de duración, los usos fuera de ficha técnica y las precauciones.
