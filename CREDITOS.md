# Créditos

## Modelo 3D

- **Obra:** «Female Head Sculpt»
- **Autor:** [Aconear](https://sketchfab.com/Aconear)
- **Origen:** https://sketchfab.com/3d-models/female-head-sculpt-ae24c33594a046519014fdc78758a8ec
- **Licencia:** [Creative Commons Atribución 4.0 Internacional (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)
- **Archivo:** `public/figuras/cabeza-v1.bin` (glTF binario)
- **Cambios:**
  - se quitaron la esfera y los planos extra;
  - las mallas se unieron y soldaron;
  - se reorientó (Y arriba, cara a +Z, simetría en X = 0, 2 unidades de alto);
  - se hizo simétrico;
  - se simplificó a 125 000 triángulos con normales suaves;
  - se le puso material blanco liso y se guardó sin compresión.

  El detalle está en [docs/05-modelo-3d.md](docs/05-modelo-3d.md).

El modelo **no** está bajo la licencia MIT del código: se redistribuye bajo CC BY 4.0. Si lo usas, mantén esta atribución.

## Bibliotecas

- [three.js](https://threejs.org) (MIT): la escena 3D, `GLTFLoader` y `OrbitControls`.
- [Angular](https://angular.dev) (MIT).
- [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) (Apache 2.0): `@mediapipe/tasks-vision`, el detector de puntos de la cara. Su motor (`vision_wasm_internal.*`) se sirve con la aplicación desde `node_modules`.
- **Modelo «Face Landmarker»** de Google ([página del modelo, con su ficha y sus condiciones](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker)): no está en este repositorio; se descarga de `storage.googleapis.com` la primera vez que se usa la cara del paciente.
