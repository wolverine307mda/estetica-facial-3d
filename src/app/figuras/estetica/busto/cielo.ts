import type { Camara } from './camara';
import { pintar, seVen } from './raster';

// Cuánta luz de alrededor le llega a cada punto: se mira la cabeza desde muchas direcciones repartidas por igual y se cuenta desde cuántas se
// ve. Los huecos (cuencas, aletas de la nariz, detrás de las orejas, bajo la barbilla) salen oscuros, como en una cara de verdad.

/** direcciones repartidas por la esfera (espiral de Fibonacci) */
export function direcciones(n: number): number[][] {
  return Array.from({ length: n }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963229728653;
    return [r * Math.cos(a), y, r * Math.sin(a)];
  });
}

/** una cámara muy lejana (casi en paralelo) que mira la cabeza desde esa dirección */
export function desde(d: number[], lado: number, radio: number, centro: number[]): Camara {
  const z = [-d[0], -d[1], -d[2]]; // hacia delante
  const arriba = Math.abs(d[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0];
  // x = delante × arriba; y = delante × x (hacia abajo)
  let x = [z[1] * arriba[2] - z[2] * arriba[1], z[2] * arriba[0] - z[0] * arriba[2], z[0] * arriba[1] - z[1] * arriba[0]];
  const l = Math.hypot(...x);
  x = x.map((q) => q / l);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const R = [...x, ...y, ...z];
  const lejos = 40;
  const t = [0, 1, 2].map((q) => -(R[q * 3] * centro[0] + R[q * 3 + 1] * centro[1] + R[q * 3 + 2] * centro[2]));
  t[2] += lejos;
  return { R, t, f: (lado * lejos) / (2 * radio), u0: (lado - 1) / 2, v0: (lado - 1) / 2, ancho: lado, alto: lado };
}

/** Por vértice, la fracción del cielo que ve, con más peso lo que le da de frente (1 = nada lo tapa). `cada` recibe lo que ve cada dirección. */
export function luzAlrededor(pos: ArrayLike<number>, nor: ArrayLike<number>, idx: ArrayLike<number>, n = 64, lado = 320, cada?: (d: number[], ve: Float32Array) => void): Float32Array {
  const nv = pos.length / 3;
  const s = new Float32Array(nv), t = new Float32Array(nv);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) {
    min[i % 3] = Math.min(min[i % 3], pos[i]);
    max[i % 3] = Math.max(max[i % 3], pos[i]);
  }
  const centro = [0, 1, 2].map((q) => (min[q] + max[q]) / 2);
  const radio = Math.hypot(...[0, 1, 2].map((q) => max[q] - min[q])) / 2;
  for (const d of direcciones(n)) {
    const ve = seVen(pintar(desde(d, lado, radio, centro), pos, idx, 0), 0.03);
    cada?.(d, ve);
    for (let v = 0; v < nv; v++) {
      const c = d[0] * nor[v * 3] + d[1] * nor[v * 3 + 1] + d[2] * nor[v * 3 + 2];
      if (c <= 0) continue;
      s[v] += c * ve[v];
      t[v] += c;
    }
  }
  for (let v = 0; v < nv; v++) s[v] = t[v] ? s[v] / t[v] : 1;
  return s;
}
