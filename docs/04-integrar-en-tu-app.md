# 4 · Integrarlo en tu aplicación

El componente se puede llevar tal cual a cualquier aplicación Angular moderna (componentes *standalone* y señales; está probado con Angular 22).

## 1. Copia los archivos

```
src/app/figuras/estetica/    → todo (menos los .spec.ts, si no quieres las pruebas)
src/app/figuras/comun.ts     → preferencia de giro e iconos
src/app/core/color-css.ts    → pasa variables CSS a #rrggbb para three.js
public/figuras/cabeza-v1.bin → el modelo (y creditos.json)
```

Si cambias la estructura de carpetas, corrige los dos `import` relativos de `estetica.ts` (`../../core/color-css` y `../comun`).

## 2. Dependencias

```bash
npm install three
npm install -D @types/three
```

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
| `--brand` | Color de marca: tinte de la zona elegida, botones activos y acentos |
| `--acento` · `--tono-titulo` | Texto destacado y títulos |
| `--fondo` · `--tarjeta` · `--tarjeta-2` | Fondo de página y superficies |
| `--texto` · `--soft` · `--warn` | Texto, texto secundario y avisos |
| `--vidrio` · `--vidrio-fuerte` · `--vidrio-flota` · `--vidrio-borde` | Paneles, botones flotantes y bordes |
| `--desenfoque-flota` · `--brillo` · `--sombra-interior` · `--elev-2` · `--sombra-flota` | Efecto cristal y sombras (pueden ser `none`) |
| `--radio-l` · `--radio-xl` | Redondeo de paneles y del escenario |
| `--dur-1` · `--dur-2` · `--ease-out` | Tiempos y curva de las transiciones |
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
- Va **sin comprimir** (2,2 MB): el descompresor Draco o Meshopt necesita WebAssembly, y algunas CSP no lo permiten. Si tu CSP admite `'wasm-unsafe-eval'`, puedes comprimirlo con `gltf-transform` y cargar el descompresor en `escena.ts`.
- No se necesita nada más de la CSP: el PDF se genera sin librerías, sin `eval` y sin *workers*.
- Si actualizas el modelo y usas un *service worker*, cambia la versión en el nombre del archivo (`-v2`) para que no se quede el viejo en caché.

## 6. Lo que guarda en el navegador

| Clave de `localStorage` | Qué |
|---|---|
| `estetica-facial-plan-v1` | El plan de tratamiento en curso, que incluye el nombre del paciente |
| `estetica-facial-giro` | Si la cabeza gira sola |

Si tu aplicación tiene usuarios, quizá quieras limpiar el plan al cerrar sesión, o guardarlo en tu servidor **con las medidas que exijan los datos de salud**. El formato del plan está en [03-plan-y-pdf.md](03-plan-y-pdf.md).

## 7. Textos y contenido clínico

Todo está en español:

- el contenido clínico, en `zonas-catalogo.ts`;
- las palabras de la búsqueda y sus sinónimos, en `busqueda.ts`;
- los productos del plan, en `plan.ts`.

El catálogo es **información orientativa**: revísalo con un profesional sanitario antes de usarlo con pacientes, sobre todo los rangos de duración, los usos fuera de ficha técnica y las precauciones.
