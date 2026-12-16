import { aplicar, semejanza, type M3, type V3 } from './algebra';

// La forma 3D de una cara a partir de varias vistas (fotos o fotogramas de un vídeo girando la cabeza).
//
// MediaPipe da en cada vista 468 puntos de la cara: x e y medidos en la imagen (fiables) y una profundidad z estimada por la red (aproximada).
// Con una sola foto no hay más que eso; con varias, la profundidad sale de verdad: un punto que en la vista de frente solo tiene z estimada,
// de perfil se ve en x. Se alterna, como un ajuste de haces pequeño con cámara ortográfica con escala (la cara está lejos comparada con su
// fondo):
//   1. con la forma X fija, la pose de cada vista (semejanza de Horn, con más peso a los puntos que miran a la cámara);
//   2. con las poses fijas, cada punto por mínimos cuadrados: x e y de todas las vistas que lo ven, y la z de la red con poco peso, que solo
//      decide cuando nada más lo hace.
// Las vistas que no casan (otra cara, una mano delante, un fotograma movido) se descartan por su error.

/** los puntos de la malla de MediaPipe que se usan (los 10 del iris, no) */
export const PUNTOS_CARA = 468;

/** Una vista: los puntos en píxeles (x a la derecha, y hacia abajo) y la profundidad de MediaPipe en píxeles (negativa = más cerca). */
export interface Vista {
  /** x, y seguidos, 468 puntos */
  uv: ArrayLike<number>;
  /** 468 valores */
  z: ArrayLike<number>;
  /** el tamaño de la imagen, si se sabe: con él se descuenta la perspectiva */
  ancho?: number;
  alto?: number;
  /** con la barbilla arriba: su silueta no es la de la mandíbula, así que los puntos del contorno no cuentan */
  arriba?: boolean;
}

/** Cómo ve la cámara la forma: (x, −y, −z) del píxel = s · R · X + t */
export interface Camara {
  s: number;
  R: M3;
  t: V3;
}

export interface Reconstruccion {
  /** 468 puntos (x, y, z seguidos), centrados y con tamaño cuadrático medio 1 */
  X: Float64Array;
  /** una por vista; null en las descartadas */
  camaras: (Camara | null)[];
  /** la focal con la que mejor casan las vistas, en veces el lado largo de la imagen; 0 = sin perspectiva */
  focal: number;
  /** error medio en la imagen, en unidades de la forma (≈ fracción del tamaño de la cara) */
  error: number;
}

/** normales de los puntos a partir de los triángulos (orientados hacia fuera de la cara) */
export function normales(X: ArrayLike<number>, triangulos: ArrayLike<number>, n = PUNTOS_CARA): Float64Array {
  const N = new Float64Array(n * 3);
  for (let k = 0; k + 2 < triangulos.length; k += 3) {
    const a = triangulos[k] * 3;
    const b = triangulos[k + 1] * 3;
    const c = triangulos[k + 2] * 3;
    const ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], uz = X[b + 2] - X[a + 2];
    const vx = X[c] - X[a], vy = X[c + 1] - X[a + 1], vz = X[c + 2] - X[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      N[i] += nx;
      N[i + 1] += ny;
      N[i + 2] += nz;
    }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1;
    N[i * 3] /= l;
    N[i * 3 + 1] /= l;
    N[i * 3 + 2] /= l;
  }
  return N;
}

/** la vista más de frente: la punta de la nariz (1) a la misma distancia de los dos bordes de la cara (234 y 454) */
export function masDeFrente(vistas: Vista[]): number {
  let mejor = 0;
  let min = Infinity;
  const hay = vistas.some((v) => !v.arriba);
  vistas.forEach((v, i) => {
    if (hay && v.arriba) return;
    const a = Math.abs(v.uv[2] - v.uv[234 * 2]);
    const b = Math.abs(v.uv[454 * 2] - v.uv[2]);
    const r = Math.abs(Math.log((a + 1e-6) / (b + 1e-6)));
    if (r < min) {
      min = r;
      mejor = i;
    }
  });
  return mejor;
}

const medida = (v: Vista, i: number): V3 => [v.uv[i * 2], -v.uv[i * 2 + 1], -v.z[i]];

function normalizar(X: Float64Array, n: number): void {
  const c = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[k] += X[i * 3 + k] / n;
  let r = 0;
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) {
      X[i * 3 + k] -= c[k];
      r += X[i * 3 + k] ** 2;
    }
  r = Math.sqrt(r / n) || 1;
  for (let i = 0; i < n * 3; i++) X[i] /= r;
}

interface Opciones {
  vueltas?: number;
  pesoZ?: number;
  /** un peso por punto (0–1) */
  confianza?: ArrayLike<number>;
  /** la focal, si se sabe (veces el lado largo; 0 = sin perspectiva); si no, se busca */
  focal?: number;
}

/** el contorno de la cara, de una sien a la otra pasando por la barbilla */
export const CONTORNO = [251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21];
const LADOS = new Set(CONTORNO);
/**
 * Los demás puntos cuentan cuanto más miran a la cámara; los del contorno, al revés: MediaPipe los pone en la silueta, así que donde de
 * verdad miden es en la vista en que quedan de canto (la mandíbula, en la de frente: es la que da la anchura de la cara).
 */
const pesoLado = (nz: number): number => (nz < -0.3 ? 0.0004 : 0.15 + 0.85 * Math.exp(-((nz / 0.4) ** 2)));

// Las focales que se prueban, en veces el lado largo. A la distancia de un selfi (unos 40 cm) la nariz sale un 10–15 % más grande de lo que
// es y los lados de la cara, más pequeños. La de un móvil ronda 0,75; una foto recortada o hecha de lejos, mucho más. Se queda la que menos
// error deja; con una sola vista, que no lo decide, la de un móvil.
const FOCALES = [0.6, 0.75, 1, 1.5, 3, 0];

export function reconstruir(vistas: Vista[], triangulos: ArrayLike<number>, op: Opciones = {}): Reconstruccion {
  if (!vistas.every((v) => v.ancho && v.alto)) return ajustar(vistas, triangulos, op, 0);
  if (op.focal !== undefined || vistas.length < 2) return ajustar(vistas, triangulos, op, op.focal ?? 0.75);
  // descartar vistas no es un modo de ganar: cada una cuenta como un error grande
  const nota = (r: Reconstruccion): number => r.error + (0.05 * r.camaras.filter((c) => !c).length) / vistas.length;
  return FOCALES.map((f) => ajustar(vistas, triangulos, op, f)).reduce((a, b) => (nota(b) < nota(a) ? b : a));
}

/**
 * Un punto de la imagen (x, −y) como se vería sin perspectiva: más cerca o más lejos del centro de la imagen según lo cerca que está de la
 * cámara. cerca: cuánto sobresale hacia ella respecto al centro de la cara, en píxeles; la cara está a `focal` píxeles.
 */
export function sinPerspectiva(x: number, y: number, cerca: number, ancho: number, alto: number, focal: number): [number, number] {
  const k = 1 - cerca / focal;
  return [ancho / 2 + (x - ancho / 2) * k, -alto / 2 + (y + alto / 2) * k];
}

function ajustar(vistas: Vista[], triangulos: ArrayLike<number>, op: Opciones, focal: number): Reconstruccion {
  const n = PUNTOS_CARA;
  const F = vistas.length;
  // la z de la red pesa lo mismo en total se usen 1 o 40 vistas: con muchas, manda lo que se triangula
  const pesoZ = op.pesoZ ?? 0.25;
  const pesoZVista = pesoZ / Math.sqrt(F);
  const vueltas = op.vueltas ?? (F > 1 ? 20 : 1);
  if (!F) throw new Error('Sin vistas');
  // el punto de partida: la vista más de frente tal cual (con su z estimada)
  const X = new Float64Array(n * 3);
  const f0 = vistas[masDeFrente(vistas)];
  for (let i = 0; i < n; i++) X.set(medida(f0, i), i * 3);
  normalizar(X, n);

  const crudas = vistas.map((v) => {
    const m = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) m.set(medida(v, i), i * 3);
    return m;
  });
  // lo medido sin perspectiva: se rehace en cada vuelta con la profundidad que ya se sabe de cada punto
  const medidas = crudas.map((m) => m.slice());
  let camaras: (Camara | null)[] = vistas.map(() => null);
  const pesos = vistas.map(() => new Float64Array(n).fill(1));
  let error = 0;

  for (let vuelta = 0; vuelta <= vueltas; vuelta++) {
    const N = normales(X, triangulos, n);
    // 1. la pose de cada vista
    const errores: number[] = [];
    camaras = medidas.map((m, f) => {
      // la pose sale sobre todo de x e y: la z de la red solo cuenta con su peso. Se ajusta en 3D con la z medida mezclada con la que
      // predice la pose anterior, y se repite: converge a la pose que mejor explica lo que se ve en la imagen
      const w0 = vuelta ? pesos[f] : op.confianza;
      let S = semejanza(X, m, w0);
      const mezcla = m.slice();
      for (let k = 0; k < 4; k++) {
        for (let i = 0; i < n; i++) {
          const p = aplicar(S.R, X[i * 3], X[i * 3 + 1], X[i * 3 + 2]);
          mezcla[i * 3 + 2] = pesoZ * m[i * 3 + 2] + (1 - pesoZ) * (S.s * p[2] + S.t[2]);
        }
        S = semejanza(X, mezcla, w0);
      }
      if (focal) {
        const { ancho = 0, alto = 0 } = vistas[f];
        for (let i = 0; i < n; i++) {
          const cerca = S.s * aplicar(S.R, X[i * 3], X[i * 3 + 1], X[i * 3 + 2])[2];
          const p = sinPerspectiva(crudas[f][i * 3], crudas[f][i * 3 + 1], cerca, ancho, alto, focal * Math.max(ancho, alto));
          m[i * 3] = p[0];
          m[i * 3 + 1] = p[1];
        }
      }
      // cuánto mira cada punto a la cámara: la z de su normal ya girada
      let e = 0;
      let se = 0;
      for (let i = 0; i < n; i++) {
        const nz = aplicar(S.R, N[i * 3], N[i * 3 + 1], N[i * 3 + 2])[2];
        const w = (LADOS.has(i) ? (vistas[f].arriba ? 0.0004 : pesoLado(nz)) : Math.max(0.02, Math.min(1, nz)) ** 2) * (op.confianza ? op.confianza[i] : 1);
        pesos[f][i] = w;
        const p = aplicar(S.R, X[i * 3], X[i * 3 + 1], X[i * 3 + 2]);
        const dx = S.s * p[0] + S.t[0] - m[i * 3];
        const dy = S.s * p[1] + S.t[1] - m[i * 3 + 1];
        e += w * Math.hypot(dx, dy);
        se += w;
      }
      errores.push(e / se / Math.max(S.s, 1e-9));
      return S;
    });
    // fuera las vistas que no casan con las demás
    const orden = [...errores].sort((a, b) => a - b);
    const mediana = orden[Math.floor(orden.length / 2)];
    camaras = camaras.map((c, f) => (errores[f] > Math.max(0.03, mediana * 3) ? null : c));
    let ok = 0;
    error = 0;
    camaras.forEach((c, f) => {
      if (c) {
        ok++;
        error += errores[f];
      }
    });
    error /= Math.max(ok, 1);
    if (vuelta === vueltas) break;

    // 2. cada punto, por mínimos cuadrados con las poses fijas: Σ w · ‖W^½ (s R X + t − m)‖²
    const prev = X.slice();
    for (let i = 0; i < n; i++) {
      const H = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      const g = [0, 0, 0];
      camaras.forEach((c, f) => {
        if (!c) return;
        const w = pesos[f][i];
        const m = medidas[f];
        const r = [m[i * 3] - c.t[0], m[i * 3 + 1] - c.t[1], m[i * 3 + 2] - c.t[2]];
        const W = [1, 1, pesoZVista];
        for (let a = 0; a < 3; a++)
          for (let k = 0; k < 3; k++) {
            // Rᵀ W R y Rᵀ W r (fila k de R = c.R[k*3 ...])
            g[a] += w * c.s * c.R[k * 3 + a] * W[k] * r[k];
            for (let b = 0; b < 3; b++) H[a * 3 + b] += w * c.s * c.s * c.R[k * 3 + a] * W[k] * c.R[k * 3 + b];
          }
      });
      // un poco de inercia: lo que ninguna vista decide se queda donde estaba
      const mu = 1e-3 * (H[0] + H[4] + H[8] + 1e-9);
      for (let a = 0; a < 3; a++) {
        H[a * 4] += mu;
        g[a] += mu * prev[i * 3 + a];
      }
      const x = resolver3(H, g);
      if (x) X.set(x, i * 3);
    }
    normalizar(X, n);
  }
  return { X, camaras, focal, error };
}

function resolver3(H: number[], g: number[]): V3 | null {
  const [a, b, c, d, e, f, gg, h, i] = H;
  const A = e * i - f * h;
  const B = -(d * i - f * gg);
  const C = d * h - e * gg;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-18) return null;
  const inv = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * gg, -(a * f - c * d), C, -(a * h - b * gg), a * e - b * d];
  return [
    (inv[0] * g[0] + inv[1] * g[1] + inv[2] * g[2]) / det,
    (inv[3] * g[0] + inv[4] * g[1] + inv[5] * g[2]) / det,
    (inv[6] * g[0] + inv[7] * g[1] + inv[8] * g[2]) / det,
  ];
}
