import { semejanza } from './algebra';
import type { Base } from './base';
import { deVector, producto, type Camara } from './camara';
import { Normales } from './lineal';

// La forma general de la cabeza y la cámara de cada foto, todo a la vez: se buscan los coeficientes del modelo de cabezas reales (identidad y
// gesto), la focal y la pose de cada vista con los que los 468 puntos de MediaPipe caen donde se ven. Gauss-Newton con ecuaciones normales
// densas: son unas 150 incógnitas. El modelo estadístico es lo que impide las caras imposibles: cada coeficiente cuesta según lo raro que sea.

export interface VistaForma {
  /** x, y de cada punto en píxeles (468 o más) */
  uv: ArrayLike<number>;
  /** la profundidad de MediaPipe en píxeles (negativa = más cerca): solo para empezar */
  z: ArrayLike<number>;
  ancho: number;
  alto: number;
  /** con la barbilla arriba el contorno de MediaPipe no es la mandíbula */
  arriba?: boolean;
}

/** Cómo va el ajuste en una vuelta, para añadirle lo que se haya medido en las fotos (siluetas, relieve). */
export interface Vuelta {
  E: Normales;
  pos: Float32Array;
  camaras: Camara[];
  /** falso en las primeras vueltas, que solo mueven las cámaras */
  conForma: boolean;
  /** el primero de los seis números de la pose de esa vista en el sistema */
  pose(vista: number): number;
  /** un vértice tiene que correrse `falta` píxeles en la dirección (nu, nv) de la imagen; `peso` 1 pesa como un punto de MediaPipe */
  borde(vista: number, vert: number, nu: number, nv: number, falta: number, peso: number): void;
}

export interface Forma {
  /** identidad y después gesto, en desviaciones típicas */
  coefs: Float64Array;
  camaras: Camara[];
  /** la focal, en veces el lado largo de la imagen */
  focal: number;
  /** error medio de cada vista, en unidades de la cabeza (0,01 ≈ 1,8 mm) */
  errores: number[];
}

/** lo que tiembla un punto de MediaPipe (unidades de la cabeza, ≈ 2 mm) */
export const SIGMA = 0.012;
export const PUNTOS = 468;
/** el contorno de la cara, de sien a sien por la barbilla: MediaPipe lo pone en la silueta, que cambia de sitio al girar */
const CONTORNO = new Set([251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21]);

/** la malla con esos coeficientes */
export function malla(b: Base, coefs: ArrayLike<number>, sal = new Float32Array(b.nv * 3)): Float32Array {
  sal.set(b.media);
  const n = b.nv * 3;
  for (let m = 0; m < b.nm; m++) {
    const c = coefs[m];
    if (!c) continue;
    const o = m * n;
    for (let i = 0; i < n; i++) sal[i] += c * b.modos[o + i];
  }
  return sal;
}

/** los puntos de MediaPipe sobre una malla */
export function puntosDe(b: Base, pos: ArrayLike<number>, n = PUNTOS): Float64Array {
  const s = new Float64Array(n * 3);
  for (let i = 0; i < n; i++)
    for (let q = 0; q < 3; q++) {
      const v = b.puntosV[i * 3 + q] * 3, w = b.puntosB[i * 3 + q];
      s[i * 3] += w * pos[v];
      s[i * 3 + 1] += w * pos[v + 1];
      s[i * 3 + 2] += w * pos[v + 2];
    }
  return s;
}

/** La cámara de partida de una vista: la semejanza entre los puntos de la cabeza y los medidos (con la z de MediaPipe), hecha perspectiva. */
export function camaraInicial(P: ArrayLike<number>, v: VistaForma, focal: number): Camara {
  const M = new Float64Array(PUNTOS * 3);
  for (let i = 0; i < PUNTOS; i++) M.set([v.uv[i * 2], v.uv[i * 2 + 1], v.z[i]], i * 3);
  // la cabeza tiene la y hacia arriba y mira hacia +z; la imagen, y hacia abajo y z hacia delante: media vuelta alrededor de x
  const Q = new Float64Array(PUNTOS * 3);
  for (let i = 0; i < PUNTOS; i++) Q.set([P[i * 3], -P[i * 3 + 1], -P[i * 3 + 2]], i * 3);
  const w = new Float64Array(PUNTOS);
  for (let i = 0; i < PUNTOS; i++) w[i] = CONTORNO.has(i) ? 0.1 : 1;
  const S = semejanza(Q, M, w);
  const R = producto(S.R, [1, 0, 0, 0, -1, 0, 0, 0, -1]);
  const f = focal * Math.max(v.ancho, v.alto);
  const u0 = (v.ancho - 1) / 2, v0 = (v.alto - 1) / 2;
  return { R, t: [(S.t[0] - u0) / S.s, (S.t[1] - v0) / S.s, f / S.s], f, u0, v0, ancho: v.ancho, alto: v.alto };
}

export interface OpcionesForma {
  vueltas?: number;
  /** cuánto cuesta cada coeficiente (en desviaciones típicas); más, más cerca de la cabeza media */
  rigidez?: number;
  /** de dónde se parte (si no, de la cabeza media) */
  desde?: Forma;
  /** lo demás que se sepa, en cada vuelta */
  extra?: (v: Vuelta) => void;
  /** pesos de los puntos (0–1), por si alguno no es de fiar */
  confianza?: ArrayLike<number>;
  /** focal de partida (veces el lado largo) y cuánto puede apartarse (fracción) */
  focal?: number;
  holguraFocal?: number;
  pesoPuntos?: number;
  /** lo que un punto puede estar fuera de su sitio sin que se le haga caso (unidades de la cabeza) */
  hueco?: number;
  /** los del contorno no cuentan (cuando ya hay siluetas, que dicen lo mismo mejor) */
  sinContorno?: boolean;
  /** cuántos modos de identidad se usan (los primeros); de serie, todos */
  identidad?: number;
}

/** Cuánto cuenta un punto según lo que mira a la cámara (nz: 1 de frente, 0 de canto). */
function pesoPunto(i: number, nz: number, arriba: boolean): number {
  if (CONTORNO.has(i)) return arriba ? 0 : nz < -0.3 ? 0 : 0.35 * Math.exp(-((nz / 0.35) ** 2)); // donde mide de verdad es de canto
  return nz <= 0.05 ? 0 : Math.min(1, nz * 1.4) ** 2;
}

export function ajustarForma(b: Base, vistas: VistaForma[], op: OpcionesForma = {}): Forma {
  const m = b.nm;
  const K = vistas.length;
  const n = m + 1 + 6 * K;
  const focal0 = op.focal ?? 0.78;
  const holgura = op.holguraFocal ?? 0.12;
  const coefs = op.desde ? Float64Array.from(op.desde.coefs) : new Float64Array(m);
  let pos = malla(b, coefs);
  let P = puntosDe(b, pos);
  let camaras = op.desde ? op.desde.camaras.map((c) => ({ ...c, R: [...c.R], t: [...c.t] })) : vistas.map((v) => camaraInicial(P, v, focal0));
  let focal = op.desde?.focal ?? focal0;
  // los modos en los puntos de MediaPipe
  const MP = new Float64Array(PUNTOS * m * 3);
  for (let i = 0; i < PUNTOS; i++)
    for (let q = 0; q < 3; q++) {
      const v = b.puntosV[i * 3 + q] * 3, w = b.puntosB[i * 3 + q];
      for (let j = 0; j < m; j++) for (let k = 0; k < 3; k++) MP[(i * m + j) * 3 + k] += w * b.modos[j * b.nv * 3 + v + k];
    }
  const vueltas = op.vueltas ?? 14;
  const rigidez = op.rigidez ?? 1;
  const ind = new Int32Array(n);
  const fila = new Float64Array(n);
  for (let j = 0; j <= m; j++) ind[j] = j;
  let errores: number[] = [];
  const usa = (j: number): boolean => j >= b.nIdentidad || j < (op.identidad ?? Infinity);
  for (let it = 0; it < vueltas; it++) {
    const N = normalesPuntos(P, b.triPuntos);
    const E = new Normales(n);
    // las primeras vueltas, sobre todo las poses: la forma se suelta poco a poco
    const suelta = op.desde ? 1 : Math.min(1, (it + 1) / 6);
    const conForma = op.desde || it >= 2;
    errores = [];
    const anade = (k: number, x: number, y: number, z: number, M: ArrayLike<number>, o: number, paso: number, nu: number, nv: number, r: number, w: number): void => {
        // r: lo que falta en la dirección (nu, nv) de la imagen, en píxeles; M[o + j · paso]: cómo mueve al punto el modo j
        const { R, t, f } = camaras[k];
        for (let q = 0; q < 6; q++) ind[m + 1 + q] = m + 1 + 6 * k + q;
        const X = R[0] * x + R[1] * y + R[2] * z + t[0], Y = R[3] * x + R[4] * y + R[5] * z + t[1], Z = R[6] * x + R[7] * y + R[8] * z + t[2];
        const g0 = (f * nu) / Z, g1 = (f * nv) / Z, g2 = (-f * (nu * X + nv * Y)) / (Z * Z);
        // la derivada respecto al punto, en el marco de la cabeza
        const h0 = g0 * R[0] + g1 * R[3] + g2 * R[6], h1 = g0 * R[1] + g1 * R[4] + g2 * R[7], h2 = g0 * R[2] + g1 * R[5] + g2 * R[8];
        for (let j = 0, i = o; j < m; j++, i += paso) fila[j] = conForma && usa(j) ? h0 * M[i] + h1 * M[i + 1] + h2 * M[i + 2] : 0;
        fila[m] = (f * (nu * X + nv * Y)) / Z; // respecto al logaritmo de la focal
        // giro pequeño ω en el marco de la cámara, alrededor del origen de la cabeza: dc = ω × (R p)
        const a = X - t[0], bb = Y - t[1], cc = Z - t[2];
        fila[m + 1] = g2 * bb - g1 * cc;
        fila[m + 2] = g0 * cc - g2 * a;
        fila[m + 3] = g1 * a - g0 * bb;
        fila[m + 4] = g0;
        fila[m + 5] = g1;
        fila[m + 6] = g2;
        E.fila(ind, fila, r, w, m + 7);
    };
    for (let k = 0; k < K; k++) {
      const c = camaras[k], v = vistas[k], { R, t, f } = c;
      let e = 0, se = 0;
      for (let i = 0; i < PUNTOS; i++) {
        if (op.sinContorno && CONTORNO.has(i)) continue;
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
        const X = R[0] * x + R[1] * y + R[2] * z + t[0], Y = R[3] * x + R[4] * y + R[5] * z + t[1], Z = R[6] * x + R[7] * y + R[8] * z + t[2];
        const ru = v.uv[i * 2] - ((f * X) / Z + c.u0), rv = v.uv[i * 2 + 1] - ((f * Y) / Z + c.v0);
        // cuánto mira a la cámara: su normal contra la dirección hacia ella
        const l = Math.hypot(X, Y, Z);
        const nx = R[0] * N[i * 3] + R[1] * N[i * 3 + 1] + R[2] * N[i * 3 + 2], ny = R[3] * N[i * 3] + R[4] * N[i * 3 + 1] + R[5] * N[i * 3 + 2];
        const nz = R[6] * N[i * 3] + R[7] * N[i * 3 + 1] + R[8] * N[i * 3 + 2];
        const mira = -(nx * X + ny * Y + nz * Z) / l;
        const pp = pesoPunto(i, mira, !!v.arriba) * (op.confianza ? op.confianza[i] : 1) * (op.pesoPuntos ?? 1);
        if (pp <= 0) continue;
        const esc = (SIGMA * f) / Z; // píxeles de una desviación típica
        const d = Math.hypot(ru, rv) / esc;
        e += pp * d * SIGMA;
        se += pp;
        const corto = op.hueco ? Math.max(0, 1 - op.hueco / (d * SIGMA + 1e-9)) : 1;
        if (corto <= 0) continue;
        const w = pp / (esc * esc) / (1 + (d / 3) ** 2) ** 2; // Geman-McClure: lo disparatado no tira
        anade(k, x, y, z, MP, i * m * 3, 3, 1, 0, ru * corto, w);
        anade(k, x, y, z, MP, i * m * 3, 3, 0, 1, rv * corto, w);
      }
      errores.push(se ? e / se : 1);
    }
    op.extra?.({
      E, pos, camaras, conForma: !!conForma, pose: (k) => m + 1 + 6 * k,
      borde: (k, v, nu, nv, falta, peso) => {
        const c = camaras[k], x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
        const esc = (SIGMA * c.f) / (c.R[6] * x + c.R[7] * y + c.R[8] * z + c.t[2]);
        anade(k, x, y, z, b.modos, v * 3, b.nv * 3, nu, nv, falta, peso / (esc * esc));
      },
    });
    for (let j = 0; j < m; j++) E.ancla(j, -coefs[j], usa(j) ? rigidez * b.costes[j] * (conForma ? 1 / suelta : 1e6) : 1e9);
    E.ancla(m, Math.log(focal0 / focal), 1 / holgura ** 2);
    for (let k = 0; k < K; k++) for (let q = 0; q < 6; q++) E.ancla(m + 1 + 6 * k + q, 0, 1e-3);
    const x = E.resolver();
    if (!x) break;
    let mayor = 0;
    for (let j = 0; j < m; j++) {
      coefs[j] = Math.max(-4, Math.min(4, coefs[j] + x[j]));
      mayor = Math.max(mayor, Math.abs(x[j]));
    }
    const df = Math.exp(Math.max(-0.2, Math.min(0.2, x[m])));
    focal *= df;
    camaras = camaras.map((c, k) => {
      const o = m + 1 + 6 * k;
      const w = [x[o], x[o + 1], x[o + 2]];
      const l = Math.hypot(...w);
      if (l > 0.5) for (let q = 0; q < 3; q++) w[q] *= 0.5 / l;
      return { ...c, f: c.f * df, R: producto(deVector(w), c.R), t: [c.t[0] + x[o + 3], c.t[1] + x[o + 4], Math.max(0.5, c.t[2] + x[o + 5])] };
    });
    pos = malla(b, coefs);
    P = puntosDe(b, pos);
    if (conForma && suelta === 1 && mayor < 1e-3) break;
  }
  return { coefs, camaras, focal, errores };
}

/** normales de los 468 puntos, con los triángulos de MediaPipe (hacia fuera) */
function normalesPuntos(P: ArrayLike<number>, tri: ArrayLike<number>): Float64Array {
  const N = new Float64Array(PUNTOS * 3);
  for (let k = 0; k + 2 < tri.length; k += 3) {
    const a = tri[k] * 3, b = tri[k + 1] * 3, c = tri[k + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      N[i] += x;
      N[i + 1] += y;
      N[i + 2] += z;
    }
  }
  for (let i = 0; i < PUNTOS * 3; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    N[i] /= l;
    N[i + 1] /= l;
    N[i + 2] /= l;
  }
  return N;
}
