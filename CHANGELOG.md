# Cambios

## 1.5.0 · 20-12-2026

- **Cámara guiada:** solo guarda fotos con la cara bien puesta y quieta. Óvalo y puntos en verde si está bien, en rojo si no, con lo que falta (acercarse, centrar, luz, más despacio, abrir los ojos) y una flecha hacia dónde girar. Cada foto avisa con un destello, una vibración y su miniatura. Lee la imagen la mitad de veces.
- **Ojos cerrados:** un botón junta los párpados de la propia cara, con sus pestañas. Se recuerda para cada cara.
- **Móvil:** la cabeza ocupa toda la pantalla entre la cabecera y los modos; la información, a un toque.
- **Melenas:** se mide si el pelo es liso u ondulado; mechones de tonos distintos, puntas a capas y algún pelo suelto, para que no parezca una peluca.
- **Cejas** sacadas de la foto de frente, con su sitio y su color. El pelo corto de punta sale levantado y con el color de las fotos, no de la piel mezclada.
- Un rapado al uno ya no sale con coleta.
- Los ojos se quedan siempre detrás de los párpados, también en caras muy distintas a la media.
- **Más detalle en un PC con memoria de sobra:** piel a 4096 × 4096 y fotos más grandes. El móvil sigue a 2048.
- `entorno.ts`: `fotos` permite ofrecer guardar las fotos con la cara en un servidor propio (de serie, no). La captura pide `HttpClient`: la app tiene que dar `provideHttpClient()`.
- Las cabezas ya hechas no cambian: hay que repetir la captura.

## 1.4.0 · 17-12-2026

- **Con cualquier cara:** los ojos pequeños o entornados ya no salen en blanco y no queda una marca sobre la nariz.
- **Pelo largo:** se mira si es corto, recogido o suelto; el largo cae en mechones por delante o por detrás de los hombros. Si no acierta, se elige a mano al capturar.
- Una sombra o el maquillaje ya no plantan barba.
- **Diseño** repasado en escritorio y móvil: contraste, tamaños y un solo botón por acción.
- `entorno.ts`: dónde se guarda la cabeza, la clave del plan y el servidor del relieve, en un solo sitio. Sustituye a `SERVIDOR` de `busto/red.ts`.
- Las cabezas ya hechas no cambian: hay que repetir la captura.

## 1.3.0 · 17-12-2026

- **La cabeza entera del paciente, no una máscara:** cara, pelo, barba, cejas, ojos, orejas y cuello. Se parte de un modelo hecho con cabezas reales (GNM Head, de Google), se encaja en todas las fotos a la vez y se moldea punto a punto.
- **Pelo de verdad:** unos 50 000 pelos sueltos en la cabeza, la barba, las cejas y las pestañas, con su brillo.
- **La piel** es una sola imagen para toda la cabeza, sin costuras y con parte de la luz de las fotos quitada, para poder iluminarla de otra forma.
- **Precisión:** 1,3 mm de media en la cara frente a un escaneo de forma conocida.
- La reconstrucción va en su propio hilo y se puede cancelar. Tarda alrededor de un minuto.
- Cabeza de ejemplo nueva: cuatro vistas de un escaneo de libre uso. Fuera la herramienta `#/anclar` y las vistas inventadas.
- Opcional: un servidor propio que mida el relieve de la piel (`busto/red.ts`).
- La web solo puede pedir archivos a su propio sitio y los modelos a Google: MediaPipe ya no manda estadísticas de uso.
- Hay que repetir la captura: las caras guardadas antes se borran.

## 1.2.0 · 16-12-2026

- **Nariz, mandíbula, papada y cuello medidos en las fotos:** la malla se ajusta al contorno de la persona en cada vista. En una cabeza inventada de forma conocida, el error medio baja de 2,9 a 1,3 mm en la nariz y de 6,9 a 2,1 en la papada.
- **La piel llega por debajo de la barbilla y al cuello**, hasta la ropa, y solo donde la foto la ve.
- La captura pide al final subir la barbilla.
- Las aletas de la nariz estaban mal ancladas y no se ensanchaban. Anclas regeneradas.
- Hay que repetir la captura: las caras guardadas antes se borran.

## 1.1.2 · 15-12-2026

- **La cabeza toma de verdad la forma de la cara.** La mandíbula y los lados no se movían: sus puntos estaban mal enganchados a la cabeza y se descartaban. Anclas regeneradas.
- El perfil de la nariz se mide en las fotos de lado, donde acaba la piel y empieza el fondo.
- Se descuenta la perspectiva de las fotos hechas de cerca y la deformación va en dos niveles, sin arrugas.
- Sin motas de porcelana alrededor de la nariz ni piel en el cuello; los avisos ya no se cortan en el móvil.
- Las caras guardadas con versiones anteriores se borran y hay que repetir la captura.

## 1.1.1 · 15-12-2026

- La cámara ya no se queda en negro sin avisar (visto en un iPhone con la web instalada): se enciende antes de cargar el detector, se reintenta una vez y, si no llega imagen, lo dice y ofrece grabar o subir un vídeo.
- Los vídeos subidos no dependen de que el navegador los cargue antes de reproducirlos (iOS).
- El diálogo de captura respeta la zona de la hora y la barra de abajo en el móvil.

## 1.1.0 · 15-12-2026

**Cara del paciente:** la cabeza toma la forma y la piel del paciente a partir de un vídeo girando la cabeza, de varias fotos o de una sola.

- Captura con la cámara que se va llenando por ángulos y dice hacia dónde girar; también se pueden subir fotos o un vídeo.
- Reconstrucción desde varias vistas con MediaPipe, deformación suave de la malla y piel mezclada de hasta 5 vistas.
- Las zonas, el plan, el espejo y el PDF funcionan sobre la cara del paciente; las marcas se guardan sobre la cabeza genérica.
- Cabeza de ejemplo (9 vistas inventadas) para probarlo sin cámara.
- Se pide el consentimiento del paciente y las imágenes no salen del navegador.

## 1.0.0 · 15-12-2026

Primera versión publicada:

- Cara 3D con 21 zonas anatómicas y borde exacto.
- Catálogo de 30 técnicas y 99 usos, con búsqueda por lo que preocupa.
- Modos «Tratamientos» y «Proporciones».
- Plan de tratamiento: puntos, líneas y zonas, con espejo, deshacer, totales y viales.
- Descarga del plan en PDF.
- Demo con modo día y noche, y un plan de ejemplo.
