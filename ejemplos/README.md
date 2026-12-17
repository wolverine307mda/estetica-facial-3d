# Ejemplos

Un plan inventado: no corresponde a ninguna persona.

| Archivo | Qué es |
|---|---|
| `plan-ejemplo.json` | Un plan de tratamiento completo en el formato de `localStorage` (ver [docs/03-plan-y-pdf.md](../docs/03-plan-y-pdf.md)). Lleva 13 marcas: toxina en frente, entrecejo y patas de gallo; ácido hialurónico en labios y surcos; hidroxiapatita en el contorno mandibular; polinucleótidos en ojeras y mesoterapia en mejillas. |
| `plan-ejemplo.pdf` | El PDF que sale de ese plan con «Descargar PDF». |

Las cuatro vistas de la cabeza de ejemplo están en [`public/figuras/ejemplo/`](../public/figuras/ejemplo/): son de un escaneo de Lee Perry-Smith (ver [CREDITOS.md](../CREDITOS.md)).

Cómo cargar el plan:

- **En la demo:** botón **«Plan de ejemplo»** de la barra de arriba (usa la copia que hay en `public/ejemplos/`) y después pestaña **Plan**.
- **A mano:** desde la consola del navegador:

```js
localStorage.setItem('estetica-facial-plan-v1', JSON.stringify(await (await fetch('ejemplos/plan-ejemplo.json')).json()));
location.reload();
```

Las fotos de la cara que lleva el PDF están también sueltas en [`docs/capturas/`](../docs/capturas/) (`plan-frente.jpg`, `plan-lado-derecho.jpg`, `plan-lado-izquierdo.jpg`).
