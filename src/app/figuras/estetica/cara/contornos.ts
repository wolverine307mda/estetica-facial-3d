import { bordeDe, type Pixeles } from './cuello';
import type { Mirada } from './modelo';

// El contorno de verdad. Los puntos de MediaPipe tiran hacia una cara media y se acaban en la barbilla: la punta de la nariz, el ancho de las
// aletas, la papada y el cuello no los da nadie. Pero en cada foto se ve dónde acaba la persona y empieza el fondo. Con la malla ya puesta en
// su sitio se mira, foto a foto, por dónde pasa su contorno y por dónde el de la foto, y lo que hay entre los dos es lo que tiene que moverse
// cada vértice del borde. Vale para cualquier giro: de lado manda el perfil (nariz, labios, barbilla, papada); de frente, mandíbula y cuello.

/** una foto y la cámara que la hizo */
export interface FotoContorno {
  mirada: Mirada;
  foto: Pixeles;
}

/** lo que hay que mover un punto de la malla: su vértice, hacia dónde y cuánto fiarse (0–1) */
export interface Tiron {
  vertice: number;
  d: [number, number, number];
  peso: number;
}

/** el tamaño de la máscara con la que se busca el contorno de la malla */
const LADO = 420;
/** cada cuántos píxeles de la máscara se mide */
const CADA = 3;
/** el paso de la búsqueda, en unidades de la cabeza (0,01 ≈ 1,8 mm) */
const PASO = 0.004;
/** hasta dónde se busca hacia dentro y hacia fuera: en la cara los puntos ya están cerca; por debajo de la barbilla no hay ninguno */
const CARA = { dentro: 0.045, fuera: 0.06 };
const CUELLO = { dentro: 0.1, fuera: 0.24 };
/** lo menos que tiene que cambiar el color en el borde (0–255) */
const CONTRASTE = 20;
/** por debajo de esta altura de la cabeza de siempre ya no es la cara (la barbilla acaba en −0,27) */
const BAJO_BARBILLA = -0.2;

/** Los vértices cuyo contorno se puede medir: cara, barbilla, papada y cuello. Ni pelo, ni orejas, ni nuca, ni el pie del busto. */
export function medible(pos: ArrayLike<number>, nor: ArrayLike<number>, v: number): boolean {
  const x = Math.abs(pos[v * 3]), y = pos[v * 3 + 1], z = pos[v * 3 + 2];
  if (y > 0.46 || y < -0.5 || nor[v * 3 + 2] < -0.25) return false;
  if (y > -0.08 && (x > 0.37 || z < 0.06)) return false; // orejas, sienes y patillas
  return true;
}

/** el punto de la imagen (px) de uno de la cabeza */
export function enFoto(m: Mirada, x: number, y: number, z: number): [number, number] {
  const { A, persp: p } = m;
  const u = A[0] * x + A[1] * y + A[2] * z + A[3];
  const v = A[4] * x + A[5] * y + A[6] * z + A[7];
  if (!p) return [u, v];
  const lejos = 1 - (p[0] * x + p[1] * y + p[2] * z + p[3]);
  return [p[4] + (u - p[4]) / lejos, p[5] + (v - p[5]) / lejos];
}

interface Silueta {
  /** x, y en la foto de cada punto del borde, en orden */
  puntos: [number, number][];
  /** el vértice de la malla que está ahí */
  vertices: number[];
}

/** El borde de la malla visto desde una cámara: se pinta su mancha en una rejilla y se sigue el contorno de la mancha. */
export function silueta(m: Mirada, pos: ArrayLike<number>, indices: ArrayLike<number>): Silueta {
  const nv = pos.length / 3;
  const uv = new Float32Array(nv * 2);
  const cerca = new Float32Array(nv);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < nv; i++) {
    const [a, b] = enFoto(m, pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    uv[i * 2] = a;
    uv[i * 2 + 1] = b;
    cerca[i] = pos[i * 3] * m.hacia[0] + pos[i * 3 + 1] * m.hacia[1] + pos[i * 3 + 2] * m.hacia[2];
    x0 = Math.min(x0, a);
    x1 = Math.max(x1, a);
    y0 = Math.min(y0, b);
    y1 = Math.max(y1, b);
  }
  const k = (LADO - 6) / Math.max(x1 - x0, y1 - y0);
  const W = Math.ceil((x1 - x0) * k) + 6;
  const H = Math.ceil((y1 - y0) * k) + 6;
  const quien = new Int32Array(W * H).fill(-1);
  const prof = new Float32Array(W * H).fill(-Infinity);
  const px = (i: number): number => (uv[i * 2] - x0) * k + 3;
  const py = (i: number): number => (uv[i * 2 + 1] - y0) * k + 3;
  for (let t = 0; t < indices.length; t += 3) {
    const v = [indices[t], indices[t + 1], indices[t + 2]];
    const X = v.map(px), Y = v.map(py);
    const area = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]);
    const a = Math.max(0, Math.floor(Math.min(...X))), b = Math.min(W - 1, Math.ceil(Math.max(...X)));
    const c = Math.max(0, Math.floor(Math.min(...Y))), d = Math.min(H - 1, Math.ceil(Math.max(...Y)));
    for (let y = c; y <= d; y++)
      for (let x = a; x <= b; x++) {
        if (Math.abs(area) > 1e-9) {
          const w0 = ((X[1] - x) * (Y[2] - y) - (X[2] - x) * (Y[1] - y)) / area;
          const w1 = ((X[2] - x) * (Y[0] - y) - (X[0] - x) * (Y[2] - y)) / area;
          if (w0 < -0.02 || w1 < -0.02 || w0 + w1 > 1.02) continue;
        }
        // el vértice del triángulo más cerca de este píxel
        let j = 0, min = Infinity;
        for (let q = 0; q < 3; q++) {
          const e = (X[q] - x) ** 2 + (Y[q] - y) ** 2;
          if (e < min) {
            min = e;
            j = q;
          }
        }
        const z = cerca[v[j]];
        if (z > prof[y * W + x]) {
          prof[y * W + x] = z;
          quien[y * W + x] = v[j];
        }
      }
  }
  const borde = bordeDe((x, y) => quien[y * W + x] >= 0, W, H);
  return { puntos: borde.map(([x, y]) => [(x - 3) / k + x0, (y - 3) / k + y0]), vertices: borde.map(([x, y]) => quien[y * W + x]) };
}

/**
 * Cuánto hay que mover los vértices del borde para que el contorno de la malla caiga en el de las fotos.
 * pos: la malla como está ahora; base y nor: la de siempre, para saber qué es cada vértice.
 */
export function tirones(fotos: FotoContorno[], pos: ArrayLike<number>, indices: ArrayLike<number>, base: ArrayLike<number>, nor: ArrayLike<number>): Tiron[] {
  const salida: Tiron[] = [];
  for (const { mirada, foto } of fotos) {
    const s = silueta(mirada, pos, indices);
    const n = s.puntos.length;
    if (n < 50) continue;
    // los trozos seguidos del borde que se pueden medir
    const vale = s.vertices.map((v) => medible(base, nor, v));
    const inicio = vale.findIndex((v, i) => v && !vale[(i + n - 1) % n]);
    if (inicio < 0) continue;
    let tramo: number[] = [];
    for (let q = 0; q <= n; q++) {
      const i = (inicio + q) % n;
      if (q < n && vale[i]) {
        if (q % CADA === 0) tramo.push(i);
        continue;
      }
      if (tramo.length > 12) salida.push(...medirTramo(mirada, foto, s, tramo, pos, base));
      tramo = [];
    }
  }
  return salida;
}

function medirTramo(m: Mirada, foto: Pixeles, s: Silueta, tramo: number[], pos: ArrayLike<number>, base: ArrayLike<number>): Tiron[] {
  const n = s.puntos.length;
  const color = (x: number, y: number): [number, number, number] | null => {
    const a = Math.round(x), b = Math.round(y);
    if (a < 0 || b < 0 || a >= foto.width || b >= foto.height) return null;
    const o = (b * foto.width + a) * 4;
    return [foto.data[o], foto.data[o + 1], foto.data[o + 2]];
  };
  const nd = Math.round(CUELLO.dentro / PASO);
  const nf = Math.round(CUELLO.fuera / PASO);
  const N = nd + nf + 1;
  const notas: Float64Array[] = [];
  const dirs: { n: [number, number]; J: number[]; esc: number }[] = [];
  for (const i of tramo) {
    const v = s.vertices[i];
    const P = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
    const [cx, cy] = s.puntos[i];
    // la normal del borde, con la cuerda de unos píxeles a cada lado; se sigue con la mancha a la derecha, así que hacia fuera es a la izquierda
    const a = s.puntos[(i + n - 5) % n], b = s.puntos[(i + 5) % n];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    const fuera: [number, number] = [ty, -tx];
    // cuántos píxeles mueve cada eje de la cabeza
    const e = 0.01;
    const o = enFoto(m, P[0], P[1], P[2]);
    const J = [0, 1, 2].flatMap((k) => {
      const q = enFoto(m, P[0] + (k === 0 ? e : 0), P[1] + (k === 1 ? e : 0), P[2] + (k === 2 ? e : 0));
      return [(q[0] - o[0]) / e, (q[1] - o[1]) / e];
    });
    const esc = Math.sqrt((J[0] ** 2 + J[1] ** 2 + J[2] ** 2 + J[3] ** 2 + J[4] ** 2 + J[5] ** 2) / 2); // píxeles por unidad
    dirs.push({ n: fuera, J, esc });
    const cuello = base[v * 3 + 1] < BAJO_BARBILLA;
    const lim = cuello ? CUELLO : CARA;
    // franjas de un par de milímetros a cada lado del punto probado, también a lo largo del borde (el pelo de la barba, el grano)
    const media = (d0: number, d1: number): [number, number, number] | null => {
      const r: [number, number, number] = [0, 0, 0];
      let c = 0;
      for (let q = 0; q < 4; q++)
        for (const t of [-0.008, 0, 0.008]) {
          const d = d0 + ((d1 - d0) * q) / 3;
          const p = color(cx + (fuera[0] * d + tx * t) * esc, cy + (fuera[1] * d + ty * t) * esc);
          if (!p) continue;
          c++;
          for (let k = 0; k < 3; k++) r[k] += p[k];
        }
      return c > 6 ? [r[0] / c, r[1] / c, r[2] / c] : null;
    };
    const nota = new Float64Array(N).fill(-60);
    for (let j = 0; j < N; j++) {
      const d = (j - nd) * PASO;
      if (d < -lim.dentro || d > lim.fuera) continue;
      const den = media(d - 0.016, d - 0.003);
      const mas = media(d - 0.05, d - 0.02);
      const fue = media(d + 0.003, d + 0.016);
      if (!den || !mas || !fue) continue;
      const dist = (p: number[], q: number[]): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      // el borde: por fuera cambia; por dentro sigue siendo lo mismo un poco más allá (si no, es una arruga, la barba o el labio)
      const salto = Math.min(dist(fue, den), dist(fue, mas)) - 0.6 * dist(den, mas);
      const cerca = Math.exp(-((d / (cuello ? 0.16 : 0.05)) ** 2));
      nota[j] = Math.min(90, salto) * cerca;
    }
    notas.push(nota);
  }
  // el camino a lo largo del borde que más cambio recoge sin dar saltos
  const R = notas.length;
  const castigo = 7;
  const mejor = notas.map((f) => f.slice());
  const de = notas.map(() => new Int32Array(N));
  for (let r = 1; r < R; r++)
    for (let j = 0; j < N; j++) {
      let max = -Infinity;
      for (let i = Math.max(0, j - 4); i <= Math.min(N - 1, j + 4); i++) {
        const v = mejor[r - 1][i] - castigo * Math.abs(i - j);
        if (v > max) {
          max = v;
          de[r][j] = i;
        }
      }
      mejor[r][j] += max;
    }
  const camino = new Int32Array(R);
  let j = 0;
  for (let i = 1; i < N; i++) if (mejor[R - 1][i] > mejor[R - 1][j]) j = i;
  for (let r = R - 1; r >= 0; r--) {
    camino[r] = j;
    j = de[r][j];
  }
  // alisado, contando más lo claro; donde no hay nada claro cerca, no se mueve
  const peso = camino.map((c, r) => Math.max(0, notas[r][c] - CONTRASTE));
  const salida: Tiron[] = [];
  for (let r = 0; r < R; r++) {
    let suma = 0, w = 0, g0 = 0;
    for (let q = Math.max(0, r - 8); q <= Math.min(R - 1, r + 8); q++) {
      const g = Math.exp(-(((q - r) / 2.5) ** 2));
      g0 += g;
      w += g * peso[q];
      suma += g * peso[q] * (camino[q] - nd) * PASO;
    }
    const claro = Math.min(1, w / g0 / 25);
    if (claro < 0.15) continue;
    const d = (suma / w) * dirs[r].esc; // píxeles hacia fuera
    // el movimiento más corto de la cabeza que mueve eso en la imagen: w = Jᵀ (J Jᵀ)⁻¹ (n · d)
    const { J, n: nn } = dirs[r];
    const a = J[0] ** 2 + J[2] ** 2 + J[4] ** 2;
    const b = J[0] * J[1] + J[2] * J[3] + J[4] * J[5];
    const c = J[1] ** 2 + J[3] ** 2 + J[5] ** 2;
    const det = a * c - b * b || 1;
    const gx = nn[0] * d, gy = nn[1] * d;
    const p = (c * gx - b * gy) / det, q = (a * gy - b * gx) / det;
    salida.push({ vertice: s.vertices[tramo[r]], d: [J[0] * p + J[1] * q, J[2] * p + J[3] * q, J[4] * p + J[5] * q], peso: claro });
  }
  return salida;
}

/**
 * Los tirones de todas las fotos, juntados por cercanía en la cabeza de siempre: x, y, z, dx, dy, dz de cada grupo. Por debajo de la barbilla
 * se toman igual a los dos lados y más alisados: al girar la cabeza el cuello se retuerce, y con la ropa el borde se ve a trozos.
 */
export function agrupar(ts: Tiron[], base: ArrayLike<number>): number[] {
  const g = new Map<string, number[]>();
  const todos = ts.map((t) => ({ p: [0, 1, 2].map((k) => base[t.vertice * 3 + k]), d: [...t.d], peso: t.peso }));
  for (const t of [...todos]) if (t.p[1] < BAJO_BARBILLA) todos.push({ p: [-t.p[0], t.p[1], t.p[2]], d: [-t.d[0], t.d[1], t.d[2]], peso: t.peso });
  for (const t of todos) {
    const p = t.p;
    const lado = p[1] < BAJO_BARBILLA ? 0.05 : 0.03;
    const clave = p.map((v) => Math.round(v / lado)).join();
    const a = g.get(clave) ?? [0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k < 3; k++) {
      a[k] += t.peso * p[k];
      a[k + 3] += t.peso * t.d[k];
    }
    a[6] += t.peso;
    g.set(clave, a);
  }
  const l = [...g.values()].filter((a) => a[6] > 0.8).map((a) => a.map((v, k) => (k < 6 ? v / a[6] : Math.min(v, 3))));
  return l.flatMap((a) => {
    // la nariz tiene detalle de verdad; mejillas, barbilla y cuello son suaves
    const nariz = Math.abs(a[0]) < 0.13 && a[1] > 0.08 && a[1] < 0.36 && a[2] > 0.4;
    const ancho = a[1] < BAJO_BARBILLA ? 0.08 : nariz ? 0.014 : 0.035;
    const r = [0, 0, 0];
    let w = 0;
    for (const b of l) {
      const p = b[6] * Math.exp(-((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) / ancho ** 2);
      w += p;
      for (let k = 0; k < 3; k++) r[k] += p * b[k + 3];
    }
    return [a[0], a[1], a[2], r[0] / w, r[1] / w, r[2] / w];
  });
}
