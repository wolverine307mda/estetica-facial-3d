import type { Base } from './base';
import type { Camara } from './camara';
import type { Normales } from './lineal';
import type { MapaNormales } from './relieve';

// El registro fino: que el relieve del modelo caiga encima del de la foto. Los 468 puntos de MediaPipe no llegan a las orejas, a la mandíbula ni
// al cuello, y en lo demás tiemblan 2–3 mm. Aquí se compara, en miles de sitios, la normal que tiene la cabeza con la que midió la red en ese
// píxel, y se calcula cómo hay que mover cada coeficiente del modelo, la pose y la focal para que coincidan (Gauss-Newton). Se empieza con los
// mapas muy desenfocados, para poder corregir errores de un centímetro, y se van afinando.

/** Los vértices que se comparan y los triángulos que tiene cada uno alrededor. */
export interface Muestras {
  v: Int32Array;
  ini: Int32Array;
  /** por triángulo: los otros dos vértices, en orden (el primero es el propio) */
  tri: Int32Array;
}

export function muestrear(b: Base, vale: (v: number) => boolean, cada = 1): Muestras {
  const usa = new Int32Array(b.nv).fill(-1);
  const v: number[] = [];
  let k = 0;
  for (let i = 0; i < b.nv; i++) if (vale(i) && k++ % cada === 0) {
    usa[i] = v.length;
    v.push(i);
  }
  const cuenta = new Int32Array(v.length + 1);
  for (let t = 0; t < b.idx.length; t++) if (usa[b.idx[t]] >= 0) cuenta[usa[b.idx[t]] + 1]++;
  for (let i = 0; i < v.length; i++) cuenta[i + 1] += cuenta[i];
  const tri = new Int32Array(cuenta[v.length] * 2);
  const pon = cuenta.slice();
  for (let t = 0; t < b.idx.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const s = usa[b.idx[t + e]];
      if (s < 0) continue;
      const o = pon[s]++ * 2;
      tri[o] = b.idx[t + ((e + 1) % 3)];
      tri[o + 1] = b.idx[t + ((e + 2) % 3)];
    }
  return { v: Int32Array.from(v), ini: cuenta, tri };
}

export interface Derivadas {
  /** la normal de cada muestra */
  n: Float64Array;
  /** cómo cambia con cada modo: [muestra · nm + modo] · 3 */
  dn: Float32Array;
}

/** La normal de cada muestra y su derivada respecto a los coeficientes del modelo. */
export function derivadas(b: Base, pos: ArrayLike<number>, mu: Muestras, sal?: Derivadas): Derivadas {
  const m = b.nm, S = mu.v.length;
  const n = sal?.n ?? new Float64Array(S * 3), dn = sal?.dn ?? new Float32Array(S * m * 3);
  dn.fill(0);
  const paso = b.nv * 3;
  for (let s = 0; s < S; s++) {
    const a = mu.v[s] * 3;
    let X = 0, Y = 0, Z = 0;
    const base = s * m * 3;
    for (let k = mu.ini[s]; k < mu.ini[s + 1]; k++) {
      const i = mu.tri[k * 2] * 3, j = mu.tri[k * 2 + 1] * 3;
      const ux = pos[i] - pos[a], uy = pos[i + 1] - pos[a + 1], uz = pos[i + 2] - pos[a + 2];
      const vx = pos[j] - pos[a], vy = pos[j + 1] - pos[a + 1], vz = pos[j + 2] - pos[a + 2];
      X += uy * vz - uz * vy;
      Y += uz * vx - ux * vz;
      Z += ux * vy - uy * vx;
      for (let q = 0, o = 0, d = base; q < m; q++, o += paso, d += 3) {
        const M = b.modos;
        const ax = M[o + a], ay = M[o + a + 1], az = M[o + a + 2];
        const px = M[o + i] - ax, py = M[o + i + 1] - ay, pz = M[o + i + 2] - az;
        const qx = M[o + j] - ax, qy = M[o + j + 1] - ay, qz = M[o + j + 2] - az;
        dn[d] += py * vz - pz * vy + uy * qz - uz * qy;
        dn[d + 1] += pz * vx - px * vz + uz * qx - ux * qz;
        dn[d + 2] += px * vy - py * vx + ux * qy - uy * qx;
      }
    }
    const l = Math.hypot(X, Y, Z) || 1;
    X /= l;
    Y /= l;
    Z /= l;
    n[s * 3] = X;
    n[s * 3 + 1] = Y;
    n[s * 3 + 2] = Z;
    for (let q = 0, d = base; q < m; q++, d += 3) {
      const x = dn[d], y = dn[d + 1], z = dn[d + 2];
      const p = x * X + y * Y + z * Z;
      dn[d] = (x - p * X) / l;
      dn[d + 1] = (y - p * Y) / l;
      dn[d + 2] = (z - p * Z) / l;
    }
  }
  return { n, dn };
}

/**
 * Añade al sistema lo que dice el mapa de una foto. `o0` es dónde empiezan en el sistema los seis números de la pose de esta foto; los
 * coeficientes van los primeros y después la focal, como en `ajustarForma`. Devuelve el error medio (longitud de la diferencia de normales).
 */
export function anadirMapa(
  E: Normales, b: Base, pos: ArrayLike<number>, mu: Muestras, D: Derivadas, ve: ArrayLike<number>,
  c: Camara, mapa: MapaNormales, o0: number, op: { peso: number; sigma: number; conForma: boolean },
): number {
  const m = b.nm;
  const { R, t, f, u0, v0 } = c;
  const { n: T, vale, ancho: W, alto: H } = mapa;
  const ind = new Int32Array(m + 7), fila = [new Float64Array(m + 7), new Float64Array(m + 7), new Float64Array(m + 7)];
  for (let j = 0; j <= m; j++) ind[j] = j;
  for (let q = 0; q < 6; q++) ind[m + 1 + q] = o0 + q;
  const paso = b.nv * 3;
  let total = 0, cuenta = 0;
  const r = [0, 0, 0], gu = [0, 0, 0], gv = [0, 0, 0];
  for (let s = 0; s < mu.v.length; s++) {
    const i = mu.v[s];
    const visto = ve[i];
    if (visto < 0.15) continue;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const a = R[0] * x + R[1] * y + R[2] * z, d = R[3] * x + R[4] * y + R[5] * z, e = R[6] * x + R[7] * y + R[8] * z;
    const X = a + t[0], Y = d + t[1], Z = e + t[2];
    const u = (f * X) / Z + u0, v = (f * Y) / Z + v0;
    const ux = Math.floor(u), vy = Math.floor(v);
    if (ux < 1 || vy < 1 || ux >= W - 2 || vy >= H - 2) continue;
    const o = vy * W + ux;
    const k = Math.min(vale[o], vale[o + 1], vale[o + W], vale[o + W + 1]);
    if (k < 0.4) continue;
    const fx = u - ux, fy = v - vy;
    const n0 = D.n[s * 3], n1 = D.n[s * 3 + 1], n2 = D.n[s * 3 + 2];
    const N = [R[0] * n0 + R[1] * n1 + R[2] * n2, R[3] * n0 + R[4] * n1 + R[5] * n2, R[6] * n0 + R[7] * n1 + R[8] * n2];
    let e2 = 0;
    for (let q = 0; q < 3; q++) {
      const p00 = T[o * 3 + q], p10 = T[o * 3 + 3 + q], p01 = T[(o + W) * 3 + q], p11 = T[(o + W) * 3 + 3 + q];
      const val = (1 - fy) * ((1 - fx) * p00 + fx * p10) + fy * ((1 - fx) * p01 + fx * p11);
      gu[q] = (1 - fy) * (p10 - p00) + fy * (p11 - p01);
      gv[q] = (1 - fx) * (p01 - p00) + fx * (p11 - p10);
      r[q] = N[q] - val; // lo que falta para que el mapa diga lo mismo
      e2 += r[q] * r[q];
    }
    total += visto * Math.sqrt(e2);
    cuenta += visto;
    const w = (op.peso * visto * k) / (op.sigma * op.sigma) / (1 + e2 / (op.sigma * op.sigma * 6)) ** 2;
    if (w <= 0) continue;
    const z1 = f / Z, zu = (-f * X) / (Z * Z), zv = (-f * Y) / (Z * Z);
    for (let q = 0; q < 3; q++) {
      const F = fila[q];
      // el mapa se lee en otro sitio cuando el punto se mueve: gradiente respecto al punto en el marco de la cámara
      const c0 = gu[q] * z1, c1 = gv[q] * z1, c2 = gu[q] * zu + gv[q] * zv;
      if (op.conForma) {
        const h0 = c0 * R[0] + c1 * R[3] + c2 * R[6], h1 = c0 * R[1] + c1 * R[4] + c2 * R[7], h2 = c0 * R[2] + c1 * R[5] + c2 * R[8];
        const a0 = R[q * 3], a1 = R[q * 3 + 1], a2 = R[q * 3 + 2];
        for (let j = 0, g = s * m * 3, l = i * 3; j < m; j++, g += 3, l += paso)
          F[j] = h0 * b.modos[l] + h1 * b.modos[l + 1] + h2 * b.modos[l + 2] - (a0 * D.dn[g] + a1 * D.dn[g + 1] + a2 * D.dn[g + 2]);
      } else F.fill(0, 0, m);
      F[m] = (gu[q] * f * X + gv[q] * f * Y) / Z;
      // giro ω de la cámara: el punto se mueve ω × (R p) y la normal, ω × (R n)
      F[m + 1] = c2 * d - c1 * e;
      F[m + 2] = c0 * e - c2 * a;
      F[m + 3] = c1 * a - c0 * d;
      F[m + 4] = c0;
      F[m + 5] = c1;
      F[m + 6] = c2;
    }
    // − ω × (R n), componente a componente
    fila[0][m + 2] -= N[2];
    fila[0][m + 3] += N[1];
    fila[1][m + 1] += N[2];
    fila[1][m + 3] -= N[0];
    fila[2][m + 1] -= N[1];
    fila[2][m + 2] += N[0];
    for (let q = 0; q < 3; q++) E.fila(ind, fila[q], r[q], w, m + 7);
  }
  return cuenta ? total / cuenta : 1;
}

/** Un mapa de normales desenfocado (solo con lo que vale) y vuelto a poner en longitud 1. */
export function desenfocarMapa(m: MapaNormales, sigma: number): MapaNormales {
  if (sigma < 0.5) return m;
  const { ancho: W, alto: H } = m;
  const r = Math.max(1, Math.round(Math.sqrt(sigma * sigma + 0.25) - 0.5));
  const t = new Float32Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const v = m.vale[i];
    t[i * 4] = m.n[i * 3] * v;
    t[i * 4 + 1] = m.n[i * 3 + 1] * v;
    t[i * 4 + 2] = m.n[i * 3 + 2] * v;
    t[i * 4 + 3] = v;
  }
  caja(t, W, H, 4, r);
  const n = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const l = Math.hypot(t[i * 4], t[i * 4 + 1], t[i * 4 + 2]);
    if (l < 1e-6) {
      n[i * 3 + 2] = -1;
      continue;
    }
    for (let q = 0; q < 3; q++) n[i * 3 + q] = t[i * 4 + q] / l;
  }
  return { ancho: W, alto: H, n, vale: m.vale };
}

/** desenfoque de caja, tres pasadas (≈ gaussiano), en su sitio */
export function caja(d: Float32Array, W: number, H: number, m: number, r: number, veces = 3): void {
  const tmp = new Float32Array(Math.max(W, H) * m);
  const k = 1 / (2 * r + 1);
  const s = new Float64Array(m);
  const pasada = (ini: number, paso: number, n: number): void => {
    s.fill(0);
    for (let i = -r; i <= r; i++) for (let q = 0; q < m; q++) s[q] += d[ini + Math.min(n - 1, Math.max(0, i)) * paso + q];
    for (let i = 0; i < n; i++) {
      const a = ini + Math.max(0, i - r) * paso, b = ini + Math.min(n - 1, i + r + 1) * paso;
      for (let q = 0; q < m; q++) {
        tmp[i * m + q] = s[q] * k;
        s[q] += d[b + q] - d[a + q];
      }
    }
    for (let i = 0; i < n; i++) for (let q = 0; q < m; q++) d[ini + i * paso + q] = tmp[i * m + q];
  };
  for (let v = 0; v < veces; v++) {
    for (let y = 0; y < H; y++) pasada(y * W * m, m, W);
    for (let x = 0; x < W; x++) pasada(x * m, W * m, H);
  }
}
