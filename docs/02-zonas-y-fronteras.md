# 2 · Zonas y fronteras

## Las 21 zonas

`zonas-ids.ts` las ordena de arriba abajo, el mismo orden que siguen la lista y el recorrido guiado:

`cuero-cabelludo` · `frente` · `sienes` · `entrecejo` · `cejas` · `parpados` · `patas-gallo` · `ojeras` · `nariz` · `pomulos` · `mejillas` · `surcos` · `orejas` · `peribucal` · `labios` · `marioneta` · `menton` · `maseteros` · `mandibula` · `papada` · `cuello`

Las zonas simétricas (pómulos, sienes…) son **una sola zona** que incluye los dos lados.

## A qué zona pertenece cada punto

`zonaDe(x, y, z, nx, ny, nz)` (`zonas-malla.ts`) es una regla analítica que no depende de three ni de Angular. Trabaja en el **marco canónico** del modelo:

- Y apunta hacia arriba.
- La cara mira hacia +Z.
- El plano de simetría es X = 0.
- La cabeza mide 2 unidades de alto (1 unidad ≈ 18 cm).

Esto es lo que hace, en este orden:

1. **Descarta** la tapa del cuello, los globos oculares y la nuca: para esos puntos devuelve `null`.
2. **Reconoce las partes de forma clara:** orejas, nariz y labios, con volúmenes definidos sobre puntos de referencia sacados de la malla (`PUNTOS`).
3. **Separa el cuero cabelludo** según la línea del pelo, que depende del ángulo alrededor de la cabeza. **Separa la papada y el cuello** por debajo de la mandíbula.
4. **Reparte el resto por cercanía a unos «esqueletos»:** cada zona tiene una polilínea con su grosor, en coordenadas «desenrolladas» (el ángulo por el radio, y la altura). El punto pertenece a la zona cuyo esqueleto le queda más cerca.

Al cargar el modelo, esta regla se aplica a cada vértice (125 000 triángulos, unos pocos milisegundos).

## Por qué el borde no sale en escalera

Si a cada vértice se le asigna su zona y se pinta por vértices, el borde sigue los triángulos y sale dentado. Para evitarlo, `fronteras.ts` hace lo siguiente:

1. **Busca las aristas frontera:** las de la malla que unen dos vértices de zonas distintas.
2. **Busca dónde cambia de zona cada arista:** con **bisección** (12 pasos) y la misma regla `zonaDe`, encuentra la fracción `t` donde la zona cambia de verdad.
3. **Construye un campo con signo:** `campo()` da a cada vértice +1 dentro y −1 fuera. En los vértices junto a la frontera, ese valor es la distancia real hasta el punto de cruce. La GPU interpola el campo dentro de cada triángulo y el valor 0 cae justo en la frontera exacta.
4. **Pinta el borde en el sombreador:** el tinte usa `smoothstep(-e, e, d)`, con `e = fwidth(d)`, así el borde mide siempre un píxel, se mire de lejos o de cerca.
5. **Traza el contorno:** `contorno()` saca, para cada triángulo partido, un segmento entre sus dos puntos de cruce. El contorno queda separado `0,0025` de la piel en la dirección de la normal, para que no parpadee.

El mismo campo sirve para varias cosas: la zona elegida, la que está bajo el puntero, el peso de una búsqueda y las zonas del plan, cada una con su color.

## Si cambias el modelo

Los puntos de referencia (`PUNTOS`), los esqueletos, `ANCLA` (dónde va la etiqueta de cada zona) y `ENFOQUE` (desde dónde la mira la cámara) están medidos sobre **este** modelo. Con otra cabeza hay que:

- ponerla en el mismo marco canónico (ver [05-modelo-3d.md](05-modelo-3d.md));
- revisar esos puntos y pasar `npm test`: `zonas-malla.spec.ts` comprueba que unos cuantos puntos conocidos caen en su zona.
