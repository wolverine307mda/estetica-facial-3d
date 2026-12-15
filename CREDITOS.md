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
