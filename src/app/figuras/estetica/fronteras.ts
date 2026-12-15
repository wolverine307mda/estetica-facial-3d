// Fronteras exactas entre zonas. Cada vértice tiene una zona, pero la frontera de verdad pasa por dentro de los triángulos: en cada lado
// que une dos zonas distintas se busca (con la regla de zonas-malla.ts, por bisección) el punto donde cambia, y por esos puntos van
// el contorno y el borde del tinte. Antes la línea iba por los puntos medios y salía en dientes de sierra con la forma de la malla.

/** Los lados que separan dos zonas y, en cada uno, dónde cambia (t de 0 en el vértice menor a 1 en el mayor). */
export interface Fronteras {
  a: Uint32Array;
  b: Uint32Array;
  t: Float32Array;
  /** clave del lado (menor · n + mayor) → su posición en a, b y t */
  donde: Map<number, number>;
  n: number;
}

/**
 * `cruce(a, b)` dice en qué fracción del lado de a a b cambia la zona (a < b siempre). Solo se llama una vez por lado de frontera.
 */
export function fronteras(
  indices: ArrayLike<number>,
  etiquetas: ArrayLike<number>,
  n: number,
  cruce: (a: number, b: number) => number,
): Fronteras {
  const donde = new Map<number, number>();
  const as: number[] = [];
  const bs: number[] = [];
  const ts: number[] = [];
  for (let t = 0; t < indices.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const p = indices[t + k];
      const q = indices[t + ((k + 1) % 3)];
      if (etiquetas[p] === etiquetas[q]) continue;
      const a = Math.min(p, q);
      const b = Math.max(p, q);
      const clave = a * n + b;
      if (donde.has(clave)) continue;
      donde.set(clave, as.length);
      as.push(a);
      bs.push(b);
      ts.push(cruce(a, b));
    }
  return { a: Uint32Array.from(as), b: Uint32Array.from(bs), t: Float32Array.from(ts), donde, n };
}

/**
 * Un campo con signo para un conjunto de zonas: positivo dentro, negativo fuera, y en los vértices junto a la frontera, la distancia
 * a ella. Interpolado dentro de cada triángulo (en la GPU), cruza el 0 justo por los puntos de la frontera.
 */
export function campo(
  f: Fronteras,
  etiquetas: ArrayLike<number>,
  dentro: (etiqueta: number) => boolean,
  pos: ArrayLike<number>,
): Float32Array {
  const n = etiquetas.length;
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = dentro(etiquetas[i]) ? 1 : -1;
  for (let k = 0; k < f.a.length; k++) {
    const a = f.a[k];
    const b = f.b[k];
    const da = dentro(etiquetas[a]);
    if (da === dentro(etiquetas[b])) continue;
    const largo = Math.hypot(pos[b * 3] - pos[a * 3], pos[b * 3 + 1] - pos[a * 3 + 1], pos[b * 3 + 2] - pos[a * 3 + 2]);
    const hastaA = f.t[k] * largo;
    const hastaB = (1 - f.t[k]) * largo;
    d[a] = Math.sign(d[a]) * Math.min(Math.abs(d[a]), hastaA);
    d[b] = Math.sign(d[b]) * Math.min(Math.abs(d[b]), hastaB);
  }
  return d;
}

/**
 * El contorno de un conjunto de zonas: en cada triángulo que queda partido, un segmento entre los dos puntos de frontera de sus lados.
 * Segmentos sueltos (x, y, z de cada extremo), separados `separacion` de la piel por la normal para que no parpadeen.
 */
export function contorno(
  f: Fronteras,
  indices: ArrayLike<number>,
  etiquetas: ArrayLike<number>,
  dentro: (etiqueta: number) => boolean,
  pos: ArrayLike<number>,
  nor: ArrayLike<number>,
  separacion = 0,
): Float32Array {
  const fuera: number[] = [];
  const punto = (p: number, q: number): void => {
    const a = Math.min(p, q);
    const b = Math.max(p, q);
    const k = f.donde.get(a * f.n + b);
    const t = k === undefined ? 0.5 : f.t[k];
    for (let c = 0; c < 3; c++) {
      const nn = nor[a * 3 + c] + (nor[b * 3 + c] - nor[a * 3 + c]) * t;
      fuera.push(pos[a * 3 + c] + (pos[b * 3 + c] - pos[a * 3 + c]) * t + nn * separacion);
    }
  };
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t];
    const b = indices[t + 1];
    const c = indices[t + 2];
    const sa = dentro(etiquetas[a]);
    const sb = dentro(etiquetas[b]);
    const sc = dentro(etiquetas[c]);
    if (sa === sb && sb === sc) continue;
    // el vértice que queda solo a un lado: la línea corta sus dos lados
    if (sa !== sb && sa !== sc) {
      punto(a, b);
      punto(a, c);
    } else if (sb !== sa && sb !== sc) {
      punto(b, a);
      punto(b, c);
    } else {
      punto(c, a);
      punto(c, b);
    }
  }
  return Float32Array.from(fuera);
}

/** Bisección en [0, 1]: la última t que aún es de `igual`. `es(t)` dice si el punto t sigue en la zona de partida. */
export function biseccion(es: (t: number) => boolean, pasos = 12): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < pasos; i++) {
    const m = (lo + hi) / 2;
    if (es(m)) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
