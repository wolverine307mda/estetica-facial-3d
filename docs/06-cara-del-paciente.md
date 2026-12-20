# La cabeza del paciente

Con un vídeo girando la cabeza, varias fotos o una sola, la aplicación hace **otra cabeza, la del paciente**: cara, pelo, barba, cejas, ojos, orejas y cuello. Las zonas, el plan, el espejo y el PDF funcionan igual sobre ella. Todo se calcula en el navegador.

![La cabeza de ejemplo, hecha con cuatro vistas](capturas/cara-del-paciente.jpg)

No es un escáner ni una medida clínica: sirve para explicar y planificar.

## Cómo se usa

Botón **«Cara del paciente»** (icono de escaneo) en la barra de la escena:

- **Usar la cámara:** solo guarda fotos con la cara bien puesta y quieta medio segundo. El óvalo y los puntos se ponen **en verde** cuando está bien y **en rojo** cuando no, con lo que falta («Acércate un poco», «Centra la cara en el óvalo», «Falta luz en la cara», «Más despacio», «Abre los ojos y mira a la cámara»…) y una flecha hacia dónde girar (`cara/colocacion.ts`). Cada foto avisa con un destello, una vibración donde la hay y «Foto n de 10» con su miniatura. El paciente gira **despacio** de un lado a otro; un arco de 9 casillas (de −67° a 67°, 15° cada una) se va llenando. Al final pide **subir la barbilla**, para ver la papada.
- **Subir fotos o vídeo:** un vídeo o varias fotos, una de frente y una o dos de cada lado. Con una sola foto de frente también sale, pero los lados y la profundidad son aproximados, y la ficha lo dice.
- **Probar con una cabeza de ejemplo:** cuatro vistas de un escaneo de libre uso (`public/figuras/ejemplo/`), sin cámara ni fotos de nadie.

De todo lo capturado se usan como mucho 6 imágenes: la de frente, la de la barbilla arriba y las de los lados más repartidas. Tarda alrededor de un minuto. El ojo de la barra alterna entre la cabeza del paciente y la de porcelana; desde el diálogo se puede borrar.

- **Ojos cerrados:** un botón junta los párpados de la propia cara, con sus pestañas y sin mover las cejas (`busto/cerrar.ts`). Sirve cuando en las fotos salen entornados o la mirada no queda bien. Se recuerda para cada cara. Si los ojos ya están cerrados en las fotos (como en la cabeza de ejemplo), lo dice y no hace nada.
- **En el móvil** la cabeza ocupa toda la pantalla entre la cabecera y los modos; la información y las zonas salen con «Ver información y zonas».
- **Más detalle en un PC con memoria de sobra** (Chrome o Edge con 8 GB o más): la piel se hace a 4096 × 4096 y las fotos se leen más grandes (`busto/calidad.ts`). En el móvil se queda en 2048, porque el navegador del iPhone no da para más.

## Consentimiento y privacidad

Antes de usar la cámara o las fotos hay que marcar que **el paciente ha dado su consentimiento**. La cara de un paciente en una consulta es un dato de salud: en la Unión Europea, de categoría especial. Tal como viene este repositorio:

- las imágenes no salen del navegador;
- las fotos no se guardan; la cabeza terminada, sí, en el IndexedDB de ese navegador, hasta que se borra desde el diálogo o se hace otra;
- `src/index.html` lleva una política de seguridad (`connect-src`) que solo deja pedir los archivos de la web y los modelos de MediaPipe.

Si lo adaptas para guardar cabezas en un servidor, las obligaciones son tuyas: informar, limitar cuánto se guardan y protegerlas.

## Cómo funciona

El orden está en `busto/reconstruir.ts`, que corre en su propio hilo (`obrero.ts`); `hacer.ts` lo prepara todo.

| Paso | Archivos | Qué hace |
|---|---|---|
| 1. Detectar | `cara/detector.ts` · `coleccion.ts` | [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) da 468 puntos por imagen, el giro y la apertura de los ojos. De un vídeo se queda la mejor imagen de cada ángulo: nítida, quieta y con los ojos abiertos. |
| 2. Recortar | `busto/mascara.ts` · `mapas.ts` | [Selfie Multiclass](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter) separa pelo, piel, ropa y fondo. Un filtro guiado pega sus bordes a los de la foto. |
| 3. Encajar | `forma.ts` · `encajar.ts` · `registro.ts` · `silueta.ts` | Se parte de [GNM Head](https://huggingface.co/google/gnm-v3), un modelo estadístico hecho con cabezas reales (`public/figuras/busto-v1.bin`). Se buscan a la vez su forma, la focal y la cámara de cada foto, en perspectiva, para que casen los puntos y los contornos. |
| 4. Orejas y nariz | `orejas.ts` | MediaPipe no marca las orejas y deja la base de la nariz unos milímetros baja. Se dibuja la de la malla y se busca dónde casan sus bordes con los de la foto. |
| 5. Moldear | `moldear.ts` · `parpados.ts` · `cuadrar.ts` | Cada punto se mueve por su cuenta para seguir el contorno, los párpados y los labios. Donde no hay medidas, la cabeza se queda como estaba. |
| 6. Pelo | `pelo.ts` · `peinado.ts` · `melena.ts` · `mechones.ts` · `mechones-vista.ts` | La malla se infla hasta donde llega el pelo en las fotos y se plantan unos 50 000 pelos en la cabeza, la barba, las cejas y las pestañas, con el color y la dirección que se ven. El recogido se peina hacia su nudo y el largo cae en mechones por delante o por detrás de los hombros. Se mide en las fotos si la melena es lisa u ondulada, y cada mechón lleva su tono, puntas a capas y algún pelo suelto. Un rapado al uno no se toma por recogido (tiene que abultar más de unos 15 mm). Las cejas salen de la foto de frente, con su sitio y su color. |
| 7. Esculpir | `subdividir.ts` · `relieve.ts` · `cielo.ts` | Cuadruplica los puntos, añade el detalle fino y calcula la sombra de los huecos. |
| 8. Piel | `piel.ts` | Una imagen de 2048 × 2048 para toda la cabeza (4096 en un PC con memoria de sobra). A cada foto se le quita parte de su luz, se iguala el color con la de frente y cada píxel sale de la que mejor lo ve. Lo que ninguna enseña se rellena con el tono de alrededor y poros finos. |
| 9. Ojos | `ojos.ts` | Dos globos detrás de los párpados, con el color del iris y la mirada de la foto. |
| 10. Pintar | `vista.ts` · `superficie.ts` · `tinte.ts` · `revelado.ts` | Material de piel, brillo del pelo y el tinte de las zonas. |

Cada vértice sabe a qué punto de la cabeza de porcelana corresponde (`canon`), y las marcas del plan se guardan siempre sobre la porcelana. Por eso un plan vale con cualquier cara y quitarla no lo estropea.

## Qué precisión tiene

Medido con el escaneo de ejemplo, de forma conocida: cuatro vistas, sin servidor del relieve. Distancia media a la superficie de verdad, en milímetros, una vez alineadas las dos (de las fotos no sale la escala):

| Cara | Nariz | Labios | Mandíbula | Papada | Orejas | Cráneo | Cuello |
|---|---|---|---|---|---|---|---|
| 1,3 | 1,1 | 0,8 | 0,9 | 2,4 | 1,7 | 1,8 | 3,2 |

Es una sola cabeza, con luz pareja y sin pelo: con fotos de móvil el error es mayor. La ficha del diálogo dice cuánto se aparta el contorno de la cabeza del de tus fotos.

- **Lo mejor:** luz suave de frente, boca cerrada, ojos abiertos, sin gafas, orejas a la vista y la cabeza entera con el cuello dentro de la foto. Todas con la misma cámara y sin recortar.
- **Lo que no sale en las fotos** (la coronilla, la nuca) es aproximado.
- **El pelo largo** suelto solo está probado con fotos inventadas. Si el peinado no sale bien, elígelo a mano en el diálogo (corto, recogido o suelto) y vuelve a hacer la cabeza.
- **Con una sola foto** se parece menos: usa tres o más.
- **Las sombras duras** quedan en parte pintadas en la piel.
- **La cámara del navegador** pide HTTPS (o `localhost`).

## Un servidor del relieve (opcional)

Con una red que mida hacia dónde mira cada punto de la piel, la cabeza se parece bastante más: arrugas, aletas de la nariz, párpados. Pesa demasiado para un navegador, así que hace falta un servidor propio. Esta copia viene sin él. Pon su dirección en `relieve` (`entorno.ts`) y haz que conteste:

- **`GET`** → `{"listo": true}` si puede trabajar.
- **`POST`** con un PNG de 512 × 512 → 786 432 bytes con signo (`512 · 512 · 3`), por filas. Son las normales de cada píxel por 127: X a la derecha, Y arriba, Z hacia la cámara; el fondo, ceros. Cada byte viaja restado del mismo canal del píxel de su izquierda (el primero de cada fila va tal cual), para que se comprima mejor.

Está hecho para [DAViD](https://github.com/microsoft/DAViD), de Microsoft (MIT), en su versión base de normales. **Entonces las fotos sí salen del navegador:** abre `connect-src` en `src/index.html`, corrige el texto del diálogo (`privacidad`, también en `entorno.ts`) y díselo al paciente.

## Rehacer la cabeza base

`public/figuras/busto-v1.bin` se hace con:

```bash
node herramientas/correr.mjs hacer-busto.ts <gnm_head.npz> <head_dense_468.txt>
```

`gnm_head.npz` está en [huggingface.co/google/gnm-v3](https://huggingface.co/google/gnm-v3); `head_dense_468.txt` es la tabla de pundirmr que dice en qué punto de GNM cae cada punto de MediaPipe. Hay que repetirlo si cambias la cabeza de porcelana, porque ahí se calcula a qué punto de ella corresponde cada vértice. Dónde caen los puntos de MediaPipe en la porcelana está en `herramientas/anclas-cabeza.ts`; con otra cabeza hay que medirlos de nuevo.

## Pruebas

- `busto/busto.spec.ts`: la forma y las cámaras de una cara conocida salen con menos de 1 mm de error, las orejas y la nariz vuelven a su sitio, la piel no deja costuras, los párpados, el pelo y las cuentas.
- `cara/coleccion.spec.ts`: qué imágenes se guardan de un vídeo y cuáles se eligen.
- `cara/colocacion.spec.ts`: cuándo la cara está bien puesta (verde) y qué se le dice si no.
- `busto/medidas.spec.ts` · `busto/ojos-sinteticos.spec.ts`: lo que se mide de cada cabeza (ojo salido, asimetría, nariz y boca, huecos) y que los ojos no asoman en cabezas muy distintas a la media.
- `busto/calidad.spec.ts`: qué equipos hacen la piel a 4096.
