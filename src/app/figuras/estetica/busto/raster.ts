import { proyectarTodos, type Camara } from './camara';

// Pintar la malla desde una cámara, en el procesador: qué triángulo se ve en cada píxel, a qué distancia y en qué punto del triángulo. Con eso
// salen la silueta, las normales, qué tapa a qué y cualquier cosa que se quiera interpolar. Sin tarjeta gráfica: da lo mismo en el iPhone, en
// el PC y en las pruebas, y cabe en un Worker.

export interface Trama {
  W: number;
  H: number;
  /** triángulo que se ve en cada píxel, o −1 */
  tri: Int32Array;
  /** distancia a la cámara (Infinity donde no hay nada) */
  prof: Float32Array;
  /** peso de los dos primeros vértices del triángulo (el tercero es 1 − a − b), corregido de perspectiva */
  a: Float32Array;
  b: Float32Array;
  /** u, v, distancia de cada vértice */
  uv: Float32Array;
}

/** Pinta la malla. Con `caras` a 1 (de serie) no se pintan los triángulos que dan la espalda; a 0, todos. */
export function pintar(c: Camara, pos: ArrayLike<number>, idx: ArrayLike<number>, caras: 0 | 1 = 1, vale?: (t: number) => boolean): Trama {
  const W = c.ancho, H = c.alto;
  const uv = proyectarTodos(c, pos);
  const tri = new Int32Array(W * H).fill(-1);
  const prof = new Float32Array(W * H).fill(Infinity);
  const A = new Float32Array(W * H), B = new Float32Array(W * H);
  for (let t = 0; t < idx.length; t += 3) {
    if (vale && !vale(t / 3)) continue;
    const i = idx[t] * 3, j = idx[t + 1] * 3, k = idx[t + 2] * 3;
    const z0 = uv[i + 2], z1 = uv[j + 2], z2 = uv[k + 2];
    if (z0 <= 0.01 || z1 <= 0.01 || z2 <= 0.01) continue;
    const x0 = uv[i], y0 = uv[i + 1], x1 = uv[j], y1 = uv[j + 1], x2 = uv[k], y2 = uv[k + 1];
    // con la y hacia abajo, lo que mira a la cámara (contrario a las agujas del reloj por fuera) sale con área negativa
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (area === 0 || (caras && area > 0)) continue;
    const ax = Math.max(0, Math.ceil(Math.min(x0, x1, x2))), bx = Math.min(W - 1, Math.floor(Math.max(x0, x1, x2)));
    const ay = Math.max(0, Math.ceil(Math.min(y0, y1, y2))), by = Math.min(H - 1, Math.floor(Math.max(y0, y1, y2)));
    const inv = 1 / area;
    for (let y = ay; y <= by; y++)
      for (let x = ax; x <= bx; x++) {
        const w0 = ((x1 - x) * (y2 - y) - (x2 - x) * (y1 - y)) * inv;
        if (w0 < 0) continue;
        const w1 = ((x2 - x) * (y0 - y) - (x0 - x) * (y2 - y)) * inv;
        if (w1 < 0) continue;
        const w2 = 1 - w0 - w1;
        if (w2 < 0) continue;
        const q = w0 / z0 + w1 / z1 + w2 / z2;
        const z = 1 / q;
        const o = y * W + x;
        if (z >= prof[o]) continue;
        prof[o] = z;
        tri[o] = t / 3;
        A[o] = (w0 / z0) * z;
        B[o] = (w1 / z1) * z;
      }
  }
  return { W, H, tri, prof, a: A, b: B, uv };
}

/** Interpola un dato de los vértices (m valores por vértice) en cada píxel pintado; fuera queda a 0. */
export function interpolar(r: Trama, idx: ArrayLike<number>, dato: ArrayLike<number>, m: number): Float32Array {
  const s = new Float32Array(r.W * r.H * m);
  for (let o = 0; o < r.tri.length; o++) {
    const t = r.tri[o];
    if (t < 0) continue;
    const a = r.a[o], b = r.b[o], c = 1 - a - b;
    const i = idx[t * 3] * m, j = idx[t * 3 + 1] * m, k = idx[t * 3 + 2] * m;
    for (let q = 0; q < m; q++) s[o * m + q] = a * dato[i + q] + b * dato[j + q] + c * dato[k + q];
  }
  return s;
}

/**
 * Cuánto se ve cada vértice (0–1): 1 si no hay nada delante; baja a 0 según lo que tenga delante pase de `margen` (unidades de la cabeza).
 * Se mira en los cuatro píxeles de alrededor y se queda el que más lo deja ver: así el canto de la nariz no tapa a sus propios vértices.
 */
export function seVen(r: Trama, margen = 0.02): Float32Array {
  const n = r.uv.length / 3;
  const s = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    const x = r.uv[v * 3], y = r.uv[v * 3 + 1], z = r.uv[v * 3 + 2];
    const x0 = Math.floor(x), y0 = Math.floor(y);
    if (z <= 0 || x0 < 0 || y0 < 0 || x0 >= r.W - 1 || y0 >= r.H - 1) continue;
    let max = -Infinity;
    for (let q = 0; q < 4; q++) {
      const p = r.prof[(y0 + (q >> 1)) * r.W + x0 + (q & 1)];
      max = Math.max(max, p === Infinity ? z : p);
    }
    s[v] = Math.max(0, Math.min(1, 1.5 - (z - max) / margen));
  }
  return s;
}

/** Normales suaves de una malla, pesadas por el área de cada triángulo. */
export function normales(pos: ArrayLike<number>, idx: ArrayLike<number>): Float32Array {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    n[a] += nx; n[a + 1] += ny; n[a + 2] += nz;
    n[b] += nx; n[b + 1] += ny; n[b + 2] += nz;
    n[c] += nx; n[c + 1] += ny; n[c + 2] += nz;
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
  }
  return n;
}

/** Los píxeles en los que la oreja está delante, con `margen` píxeles de más: ahí, lo de detrás de ella sale con su color. */
export function tapadoPorOreja(r: Trama, idx: ArrayLike<number>, oreja: ArrayLike<number>, margen: number): Uint8Array {
  const { W, H } = r, m = Math.max(1, Math.round(margen));
  const s = new Uint8Array(W * H), t = new Uint8Array(W * H);
  for (let o = 0; o < r.tri.length; o++) {
    const k = r.tri[o] * 3;
    if (k >= 0 && oreja[idx[k]] + oreja[idx[k + 1]] + oreja[idx[k + 2]] >= 1.5) s[o] = 1;
  }
  // ensanchado, primero a lo ancho y luego a lo alto
  for (let y = 0; y < H; y++) for (let x = 0, ultimo = -1e9; x < W + m; x++) {
    if (x < W && s[y * W + x]) {
      if (x - ultimo > 1) for (let i = Math.max(0, x - m); i < x; i++) t[y * W + i] = 1;
      ultimo = x;
    }
    if (x < W && x - ultimo <= m) t[y * W + x] = 1;
  }
  for (let x = 0; x < W; x++) for (let y = 0, ultimo = -1e9; y < H; y++) {
    if (t[y * W + x]) {
      if (y - ultimo > 1) for (let i = Math.max(0, y - m); i < y; i++) s[i * W + x] = 1;
      ultimo = y;
    }
    if (y - ultimo <= m) s[y * W + x] = 1;
  }
  return s;
}
