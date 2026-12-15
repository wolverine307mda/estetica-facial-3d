# Estética facial 3D

Una cara en 3D para explicar y planificar tratamientos de estética facial, directamente en el navegador.
Hecha con **Angular** y **three.js**. No usa servidor: todo se calcula y se guarda en el dispositivo.

**Demo:** https://wolvem.dev/estetica-facial-3d/

![Plan de tratamiento dibujado sobre la cara, de frente](docs/capturas/plan-frente.jpg)

**Qué incluye:**

- **21 zonas anatómicas** con borde exacto, sin el «dentado» de los triángulos. Al tocar una, la cámara vuela hasta ella y el panel cuenta qué es, qué suele preocupar, qué anatomía hay debajo y qué tratamientos se usan, de menos a más invasivo.
- **Catálogo clínico:** 30 técnicas y 99 usos por zona, con precauciones, número de sesiones y duración. Se puede buscar por lo que preocupa («arrugas», «bótox», «ojeras»).
- **Modo «Tratamientos»:** pinta sobre la cara todas las zonas donde se usa cada técnica.
- **Modo «Proporciones»:** tercios y quintos faciales medidos en el propio modelo.
- **Modo «Plan»:** es la hoja de consulta que se dibuja a boli, pero en 3D. Se marcan pinchazos, líneas (retroinyección, hilos, vectores) y zonas enteras, cada uno con su producto y su dosis. Hay espejo al otro lado y deshacer. Se suman los totales y los **viales o jeringas** que hacen falta, y se descarga un **PDF** con la cara de frente y de los dos lados, las marcas numeradas, el detalle y sitio para firmar.
- **Cara del paciente:** con un vídeo girando la cabeza, varias fotos o una sola, la cabeza toma la **forma y la piel del paciente** (MediaPipe en el navegador; las imágenes no salen del dispositivo). Las zonas, el plan y el PDF siguen funcionando sobre su cara. Se puede probar con una cabeza de ejemplo.
- **Tres luces:** estudio, rasante (marca el relieve) y clínica. También hay recorrido guiado, mapa de fronteras, foto de la vista, modo día y noche, uso con teclado y respeto a «reducir movimiento».

| Zonas | Tratamientos | Proporciones |
|---|---|---|
| ![Zona de los labios elegida](docs/capturas/escritorio-zona.jpg) | ![Dónde se usa la toxina botulínica](docs/capturas/escritorio-tratamiento.jpg) | ![Tercios y quintos](docs/capturas/escritorio-proporciones.jpg) |

| Plan en el escritorio | Plan en el móvil (modo día) |
|---|---|
| ![Modo plan en el escritorio](docs/capturas/escritorio-plan.jpg) | <img src="docs/capturas/movil-plan-dia.jpg" alt="Modo plan en el móvil" width="260"> |

**PDF de ejemplo:** [`ejemplos/plan-ejemplo.pdf`](ejemplos/plan-ejemplo.pdf). Se genera a partir de [`ejemplos/plan-ejemplo.json`](ejemplos/plan-ejemplo.json), que en la demo se carga con el botón «Plan de ejemplo».

## Probarlo

Hace falta Node 22 o posterior.

```bash
npm install
npm start          # http://localhost:4200
npm test           # pruebas (Vitest)
npm run build      # versión de producción en dist/estetica-facial-3d/browser
```

Con `npm run build:pages`, la versión compilada funciona desde cualquier carpeta, por ejemplo GitHub Pages; el flujo `.github/workflows/pages.yml` la publica sola.

## Cómo está hecho

| Archivo | Qué hace |
|---|---|
| `src/app/figuras/estetica/estetica.ts` · `.html` · `.css` | La pantalla: lista de zonas, escena, panel y los cuatro modos |
| `escena.ts` | La escena three.js: carga del modelo, sombreador que tiñe zonas, cámara, luces, toques y trazos, marcas del plan y fotos para el PDF |
| `zonas-malla.ts` | Qué punto de la cabeza es de qué zona (`zonaDe`), anclas, enfoques de cámara, tercios y quintos |
| `fronteras.ts` | El borde exacto entre zonas: corta cada arista por bisección y da un campo con signo para el sombreador |
| `zonas-catalogo.ts` · `busqueda.ts` | El contenido clínico y la búsqueda por lo que preocupa |
| `plan.ts` · `plan-estado.ts` · `plan-panel.ts` | El plan de tratamiento: productos, marcas, totales, viales, deshacer y guardado |
| `informe.ts` · `pdf.ts` | El PDF: maquetación del informe y un escritor de PDF propio, sin librerías |
| `cara/` | La cara del paciente: detección con MediaPipe, reconstrucción desde varias vistas, deformación de la malla, atlas de piel y el diálogo de captura |

Más detalle en [`docs/`](docs/):

1. [Arquitectura](docs/01-arquitectura.md): cómo encajan la pantalla, la escena y el plan.
2. [Zonas y fronteras](docs/02-zonas-y-fronteras.md): cómo se reparte la malla en zonas y por qué el borde sale limpio.
3. [Plan de tratamiento y PDF](docs/03-plan-y-pdf.md): el formato del plan, cómo se cuentan los viales y cómo se escribe el PDF.
4. [Integrarlo en tu aplicación](docs/04-integrar-en-tu-app.md): qué copiar, qué variables CSS definir y qué cambiar.
5. [El modelo 3D](docs/05-modelo-3d.md): de dónde sale, cómo se preparó y cómo usar otro.
6. [La cara del paciente](docs/06-cara-del-paciente.md): cómo se captura, cómo se reconstruye y deforma la cabeza, y qué precisión esperar.

## Aviso

Es **información orientativa** y un **plan dibujado sobre un modelo genérico**: no es una fotografía del paciente ni sustituye la valoración de un profesional sanitario ni el consentimiento informado. Las dosis de partida del plan son ejemplos editables; quien lo use debe revisarlas. La «cara del paciente» es una cabeza genérica deformada para parecerse a la suya, no una medida clínica; usarla con la imagen de alguien requiere su consentimiento, y las imágenes se quedan en ese navegador. El catálogo usa nombres genéricos, sin marcas ni precios.

## Licencias

- **Detector de caras:** [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0). El modelo `face_landmarker.task` se descarga de Google la primera vez que se usa la cara del paciente; ver [CREDITOS.md](CREDITOS.md).

- **Código:** MIT, ver [LICENSE](LICENSE).
- **Modelo 3D:** «Female Head Sculpt», de [Aconear](https://sketchfab.com/Aconear), con licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Está simplificado y reorientado; los detalles están en [CREDITOS.md](CREDITOS.md). Si lo reutilizas, mantén la atribución.
