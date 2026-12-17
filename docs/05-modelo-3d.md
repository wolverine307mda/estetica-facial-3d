# 5 · El modelo 3D

> Aquí se habla de la cabeza de **porcelana**. La del paciente parte de otro modelo: está en [06-cara-del-paciente.md](06-cara-del-paciente.md).

`public/figuras/cabeza-v1.bin` es la escultura **«Female Head Sculpt»** de **Aconear**
([Sketchfab](https://sketchfab.com/3d-models/female-head-sculpt-ae24c33594a046519014fdc78758a8ec)), con licencia
**[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)**. Es una escultura blanca y calva, no la cara de una persona real.

## Qué se le cambió

Partiendo del glTF original (45 mallas sin soldar, 1,36 millones de triángulos):

1. Se quitaron la esfera y los dos planos extra de la escena (globos y pestañas sueltos).
2. Se unieron y soldaron las 45 mallas en una sola, con las transformaciones horneadas.
3. Se reorientó al **marco canónico**: Y arriba, la cara mirando a +Z, el plano de simetría en X = 0, 2 unidades de alto y el origen en el centro de la caja.
4. Se hizo **simétrica**: se corta por el plano medio, se simplifica una mitad sin tocar el corte y se refleja.
5. Se simplificó a **125 000 triángulos** con meshoptimizer y se recalcularon normales suaves.
6. Material blanco liso, sin texturas: el aspecto de porcelana lo pone el material de `escena.ts`.

El resultado es un glTF binario **sin comprimir** (2,2 MB) con la extensión `.bin`. Por qué así: [04-integrar-en-tu-app.md](04-integrar-en-tu-app.md#5-el-modelo-y-la-política-de-seguridad).

La atribución aparece también dentro de la aplicación (al pie del panel) y en [`public/figuras/creditos.json`](../public/figuras/creditos.json).

## Usar otra cabeza

1. **Elige un modelo** con licencia que permita redistribuirlo (CC0 o CC BY) y que sea una sola malla cerrada, o que se pueda soldar en una.
2. **Llévalo al marco canónico** de arriba. Con [gltf-transform](https://gltf-transform.dev) o Blender: escala para 2 unidades de alto, centra y gira para que mire a +Z.
3. **Hazlo simétrico** si no lo es. Las zonas se calculan sobre un lado y se reflejan (`Math.abs(x)`).
4. **Simplifícalo** a unos 100 000–150 000 triángulos (`gltf-transform simplify`) y guarda en `.glb` sin compresión.
5. **Vuelve a medir los puntos de referencia** de `zonas-malla.ts` (`PUNTOS`, líneas del pelo, esqueletos, `ANCLA`, `ENFOQUE`, `TERCIOS`, `QUINTOS`) sobre la nueva malla y ajusta `zonas-malla.spec.ts`.
6. Cambia `MODELO` en `escena.ts` (con una versión nueva en el nombre) y añade su atribución.
7. **Vuelve a casar la cabeza del paciente** con la nueva: mide dónde caen en ella los puntos de MediaPipe (`herramientas/anclas-cabeza.ts`) y rehaz `busto-v1.bin` ([docs/06-cara-del-paciente.md](06-cara-del-paciente.md#rehacer-la-cabeza-base)).
