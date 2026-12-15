# La cara del paciente

Pone la **forma y la piel del paciente** sobre la cabeza 3D a partir de un vídeo girando la cabeza, de varias fotos o de una sola. Todo lo demás sigue igual: las zonas, el plan, el espejo y el PDF funcionan sobre su cara. Se hace en el navegador; las imágenes no salen del dispositivo.

No es un escáner: es una **cabeza genérica deformada** para que se parezca a la del paciente, con una precisión de 1–3 mm en la cara (en las pruebas con una cabeza inventada, la punta de la nariz salió a menos de 1 mm). El pelo, las orejas, el cuello y la nuca siguen siendo los del modelo.

## Cómo se usa

Botón **«Cara del paciente»** (icono de escaneo) en la barra de la escena:

- **Usar la cámara:** con la cabeza dentro del óvalo, el paciente gira **despacio** de un lado a otro. Un arco de 9 casillas (de −67° a 67°, 15° cada una) se va llenando y el texto dice hacia dónde girar. Cuando se llenan las de −52° a 52°, termina solo; con **«Terminar»** vale con la de frente y una a cada lado.
- **Subir fotos o vídeo:** un vídeo grabado con el móvil (se mira cada décima de segundo, hasta 90 fotogramas) o varias fotos de frente y de los dos lados. Con una sola foto de frente también funciona, pero la profundidad sale menos fiable.
- **Probar con una cabeza de ejemplo:** usa las 9 vistas de [`ejemplos/vistas-prueba/`](../ejemplos/vistas-prueba/), sin cámara ni fotos de nadie.

El ojo de la barra alterna entre la cara del paciente y la de porcelana; desde el diálogo se puede quitar.

Antes de usar la cámara o las fotos se pide marcar que **el paciente ha dado su consentimiento**. Las imágenes de una cara son datos de salud: la aplicación no las envía a ningún sitio y solo guarda la textura reducida (un atlas JPEG de 512 px por vista) en el `localStorage` de ese navegador, con la clave `estetica-facial-cara-v1`.

## Cómo funciona

| Paso | Archivo | Qué hace |
|---|---|---|
| 1. Detectar | `cara/detector.ts` | [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) da 478 puntos por imagen (se usan los 468 de la malla), con su profundidad relativa, y el giro y el cabeceo de la cabeza. La nitidez se mide con la varianza del laplaciano. |
| 2. Coleccionar | `cara/coleccion.ts` | Reparte los fotogramas por giro en 9 casillas y se queda con los 4 más nítidos de cada una; de un vídeo guarda la imagen solo del mejor por casilla. Descarta las cabezas muy inclinadas (más de 22°). |
| 3. Reconstruir | `cara/reconstruir.ts` · `algebra.ts` | Un pequeño ajuste de haces con cámara ortográfica escalada: alterna la pose de cada vista (semejanza de Horn) y la posición de cada punto (mínimos cuadrados), pesando por lo de frente que se ve cada punto. La profundidad de MediaPipe entra como dato suave. Las vistas que no encajan (más de 3 veces el error mediano) se descartan. |
| 4. Comparar | `cara/modelo.ts` · `anclas-cabeza.ts` | Los mismos 468 puntos, medidos en la cabeza genérica con el mismo método (`xCabeza`), se restan: el desplazamiento de cada punto es lo que cambia la cara del paciente respecto a la de porcelana. Se limita a 15 cm y solo cuentan los puntos fiables. |
| 5. Deformar | `cara/aplicar.ts` · `deformar.ts` | Los desplazamientos se alisan un poco entre vecinos y se reparten por toda la malla con funciones de base radial de Wendland (soporte de 0,14 unidades) más una parte afín. Unos 90 puntos fijos en la nuca y el cuello hacen que el resto de la cabeza no se mueva. |
| 6. Pintar | `cara/modelo.ts` (`componer`, `piel`) · `escena.ts` | Hasta 5 vistas (de frente, ±25° y ±50°) se recortan en un atlas. Cada vértice sabe dónde cae en cada vista y cuánto se ve de frente; el sombreador mezcla las vistas con esos pesos y funde el borde del óvalo de la cara con la porcelana. |

Las marcas del plan se guardan siempre sobre la cabeza **genérica**: en pantalla se mueven con la deformación y, al tocar, el punto se devuelve a la cabeza genérica con coordenadas baricéntricas. Por eso un plan sirve igual con o sin cara puesta, y quitar la cara no lo estropea.

## Qué sale bien y qué no

- **Lo mejor:** un vídeo girando la cabeza despacio de un lado a otro, con luz suave de frente, el pelo recogido, sin gafas y con la boca cerrada.
- **Una sola foto** da la forma de frente (anchuras, alturas, proporciones), pero la profundidad (nariz, pómulos, mentón) sale de lo que MediaPipe supone, no de la medida.
- **La piel** se ve de verdad solo en el óvalo de la cara; fuera se funde con la porcelana. Las sombras y los reflejos de la foto quedan pintados.
- **La cámara del navegador** pide HTTPS (o `localhost`). En el iPhone funciona en Safari.

## Volver a medir la cabeza genérica

`anclas-cabeza.ts` guarda dónde caen los puntos de MediaPipe sobre la cabeza de porcelana. Si cambias el modelo 3D:

1. `npm start` y abre `http://localhost:4200/#/anclar`.
2. **«Generar»:** renderiza la cabeza desde 15 ángulos, le pasa MediaPipe a cada render, la reconstruye con el mismo método y la hace simétrica. Descarga `anclas-cabeza.ts` y ponlo en `src/app/figuras/estetica/cara/`.
3. **«Generar vistas de prueba»** (opcional): vuelve a sacar las 9 vistas de ejemplo, con la cabeza pintada por zonas, la nariz un 35 % más grande y la mandíbula un 12 % más ancha, para comprobar que la reconstrucción encuentra esos cambios.

## Pruebas

- `reconstruir.spec.ts`: con una cara sintética vista desde varios ángulos, la reconstrucción baja el error a menos de un tercio que con una sola vista y descarta un fotograma malo.
- `deformar.spec.ts`: con centros muy juntos y con ruido (como los de los labios), la deformación no se dispara entre ellos ni detrás de la superficie.
