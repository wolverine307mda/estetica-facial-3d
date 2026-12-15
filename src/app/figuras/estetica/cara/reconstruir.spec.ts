import { aplicar, mover, rotacionDe, semejanza, resolver } from './algebra';
import { PUNTOS_CARA, reconstruir, type Vista } from './reconstruir';

// Una «cara» de prueba: una rejilla de 18 × 26 = 468 puntos sobre un casquete con nariz, y sus triángulos mirando hacia fuera.
function caraDePrueba(): { X: Float64Array; tri: number[] } {
  const C = 18;
  const F = 26;
  const X = new Float64Array(PUNTOS_CARA * 3);
  for (let f = 0; f < F; f++)
    for (let c = 0; c < C; c++) {
      const a = (c / (C - 1)) * 2 - 1;
      const b = (f / (F - 1)) * 2 - 1;
      const i = f * C + c;
      X[i * 3] = Math.sin(a * 1.2) * 0.8;
      X[i * 3 + 1] = b * 1.1;
      X[i * 3 + 2] = Math.cos(a * 1.2) * 0.6 + 0.3 * Math.exp(-(a * a + b * b) * 6) + 0.05 * Math.sin(3 * b);
    }
  const tri: number[] = [];
  for (let f = 0; f + 1 < F; f++)
    for (let c = 0; c + 1 < C; c++) {
      const i = f * C + c;
      // con x a la derecha e y hacia arriba, (i, i+1, i+C) gira en sentido antihorario visto desde +z: la normal mira hacia fuera
      tri.push(i, i + 1, i + C, i + 1, i + C + 1, i + C);
    }
  return { X, tri };
}

/** cómo la vería MediaPipe: x e y en píxeles (con un poco de ruido) y la profundidad aplanada a la mitad */
function vistaDe(X: Float64Array, guinada: number, cabeceo: number, ruido: () => number): Vista {
  const qy = [Math.cos(guinada / 2), 0, Math.sin(guinada / 2), 0];
  const qx = [Math.cos(cabeceo / 2), Math.sin(cabeceo / 2), 0, 0];
  const R1 = rotacionDe(qy);
  const R2 = rotacionDe(qx);
  const uv = new Float32Array(PUNTOS_CARA * 2);
  const z = new Float32Array(PUNTOS_CARA);
  for (let i = 0; i < PUNTOS_CARA; i++) {
    const p = aplicar(R2, ...aplicar(R1, X[i * 3], X[i * 3 + 1], X[i * 3 + 2]));
    uv[i * 2] = 320 + 200 * p[0] + ruido();
    uv[i * 2 + 1] = 240 - 200 * p[1] + ruido();
    z[i] = -200 * p[2] * 0.5 + ruido() * 6;
  }
  return { uv, z };
}

/** el error de forma: tras llevar una sobre otra con la mejor semejanza, distancia media relativa al tamaño */
function errorForma(A: ArrayLike<number>, B: Float64Array): number {
  const S = semejanza(A, B);
  let e = 0;
  let r = 0;
  for (let i = 0; i < PUNTOS_CARA; i++) {
    const p = mover(S, A[i * 3], A[i * 3 + 1], A[i * 3 + 2]);
    e += Math.hypot(p[0] - B[i * 3], p[1] - B[i * 3 + 1], p[2] - B[i * 3 + 2]);
    r += Math.hypot(B[i * 3], B[i * 3 + 1], B[i * 3 + 2]);
  }
  return e / r;
}

function azar(semilla: number): () => number {
  let s = semilla;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s / 2147483647 - 0.5) * 1;
  };
}

describe('álgebra de la cara', () => {
  it('la semejanza de Horn recupera giro, escala y desplazamiento', () => {
    const { X } = caraDePrueba();
    const R = rotacionDe([Math.cos(0.4), 0.3, Math.sin(0.4) * 0.8, 0.1].map((v, _, q) => v / Math.hypot(...q)));
    const B = new Float64Array(X.length);
    for (let i = 0; i < PUNTOS_CARA; i++) {
      const p = aplicar(R, X[i * 3], X[i * 3 + 1], X[i * 3 + 2]);
      B.set([2.5 * p[0] + 1, 2.5 * p[1] - 3, 2.5 * p[2] + 0.5], i * 3);
    }
    const S = semejanza(X, B);
    expect(S.s).toBeCloseTo(2.5, 6);
    expect(S.t[1]).toBeCloseTo(-3, 6);
    S.R.forEach((v, i) => expect(v).toBeCloseTo(R[i], 6));
  });

  it('resuelve sistemas con pivote', () => {
    const A = new Float64Array([0, 2, 1, 1, 1, 1, 2, 1, 0]);
    const x = resolver(A, new Float64Array([5, 4, 4]), 3, 1)!;
    expect([...x].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 2, 1]);
  });
});

describe('reconstrucción con varias vistas', () => {
  const { X: real, tri } = caraDePrueba();

  it('con una sola foto se queda con la profundidad aplanada de la red', () => {
    const r = reconstruir([vistaDe(real, 0, 0, azar(1))], tri);
    expect(errorForma(r.X, real)).toBeGreaterThan(0.05);
  });

  it('girando la cabeza recupera la profundidad de verdad', () => {
    const ruido = azar(7);
    const vistas = [-50, -32, -15, 0, 15, 32, 50].map((g, k) => vistaDe(real, (g * Math.PI) / 180, ((k % 3) - 1) * 0.08, ruido));
    const una = errorForma(reconstruir([vistas[3]], tri).X, real);
    const r = reconstruir(vistas, tri);
    const varias = errorForma(r.X, real);
    expect(varias).toBeLessThan(0.03); // con la z de la red aplanada a la mitad (mucho peor que la real)
    expect(varias).toBeLessThan(una / 3);
    expect(r.camaras.every((c) => c)).toBe(true);
  });

  it('descarta un fotograma que no es de la misma cara', () => {
    const ruido = azar(3);
    const vistas = [-40, -20, 0, 20, 40].map((g) => vistaDe(real, (g * Math.PI) / 180, 0, ruido));
    const mala = vistaDe(real, 0, 0, ruido);
    const uv = mala.uv as Float32Array;
    for (let i = 0; i < PUNTOS_CARA; i++) uv[i * 2] += (i % 7) * 25; // otra cosa
    const r = reconstruir([...vistas, mala], tri);
    expect(r.camaras[5]).toBeNull();
    expect(errorForma(r.X, real)).toBeLessThan(0.03);
  });
});
