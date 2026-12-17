import { centro, type Camara } from './camara';
import { pintar, type Trama } from './raster';

// Las siluetas: donde la cabeza se recorta contra el fondo se sabe exactamente por dónde pasa su superficie. Aquí se busca, para cada vértice que
// está justo en el canto visto desde una foto, cuánto hay que moverlo en la imagen para que caiga en el borde del recorte.

/** Un recorte suave (0–255) del tamaño de la imagen de la cámara. */
export interface Recorte {
  ancho: number;
  alto: number;
  m: ArrayLike<number>;
}

export interface Canto {
  vert: Int32Array;
  /** dirección en la imagen hacia fuera de la cabeza (unitaria) */
  n: Float32Array;
  /** cuánto falta por esa dirección hasta el borde del recorte, en píxeles (+ hacia fuera) */
  falta: Float32Array;
  /** lo que vale una unidad de la cabeza en píxeles, a la distancia de ese vértice */
  escala: Float32Array;
  /** 0–1 */
  peso: Float32Array;
  /** 1 si lo que se recorta ahí contra el fondo es pelo */
  pelo: Uint8Array;
}

const lee = (r: Recorte, x: number, y: number): number => {
  const a = Math.round(x), b = Math.round(y);
  return a < 0 || b < 0 || a >= r.ancho || b >= r.alto ? -1 : r.m[b * r.ancho + a] / 255;
};

/**
 * Los vértices del canto exterior de la malla vista desde `c`, con lo que les falta para llegar al borde de `persona`. Se busca hasta `alcance`
 * (unidades de la cabeza) a cada lado. `ropa` evita tomar por borde de la cabeza el cuello de una sudadera: si al otro lado hay ropa, no cuenta.
 */
export function canto(c: Camara, pos: ArrayLike<number>, nor: ArrayLike<number>, idx: ArrayLike<number>, persona: Recorte, ropa: Recorte | null, alcance = 0.12, vale?: (v: number) => boolean, trama?: Trama, pelo?: Recorte): Canto {
  const r = trama ?? pintar(c, pos, idx);
  const { R, f } = c;
  const C = centro(c);
  const vert: number[] = [], n: number[] = [], falta: number[] = [], escala: number[] = [], peso: number[] = [], esPelo: number[] = [];
  const nv = pos.length / 3;
  for (let v = 0; v < nv; v++) {
    if (vale && !vale(v)) continue;
    const z = r.uv[v * 3 + 2], x = r.uv[v * 3], y = r.uv[v * 3 + 1];
    if (z <= 0 || x < 2 || y < 2 || x > c.ancho - 3 || y > c.alto - 3) continue;
    const dx = C[0] - pos[v * 3], dy = C[1] - pos[v * 3 + 1], dz = C[2] - pos[v * 3 + 2];
    const X = nor[v * 3], Y = nor[v * 3 + 1], Z = nor[v * 3 + 2];
    const mira = (dx * X + dy * Y + dz * Z) / Math.hypot(dx, dy, dz);
    if (mira < -0.12 || mira > 0.3) continue; // solo lo que está de canto
    let nu = R[0] * X + R[1] * Y + R[2] * Z, nw = R[3] * X + R[4] * Y + R[5] * Z;
    const l = Math.hypot(nu, nw);
    if (l < 0.5) continue;
    nu /= l;
    nw /= l;
    const esc = f / z;
    // fuera de él no puede haber más cabeza pintada: si la hay, es un pliegue de dentro (la nariz contra la mejilla)
    let fuera = true;
    for (const k of [0.012, 0.025, 0.05]) {
      const a = Math.round(x + nu * k * esc), b = Math.round(y + nw * k * esc);
      if (a < 0 || b < 0 || a >= r.W || b >= r.H) break;
      if (r.tri[b * r.W + a] >= 0) {
        fuera = false;
        break;
      }
    }
    if (!fuera) continue;
    // el borde: el paso por 0,5 más cercano, yendo de dentro hacia fuera
    const tope = alcance * esc, paso = Math.max(0.5, esc * 0.004);
    let mejor = Infinity;
    let antes = lee(persona, x - nu * tope, y - nw * tope);
    for (let s = -tope + paso; s <= tope; s += paso) {
      const ahora = lee(persona, x + nu * s, y + nw * s);
      if (ahora < 0) break;
      if (antes >= 0.5 && ahora < 0.5) {
        const q = s - paso + (paso * (antes - 0.5)) / Math.max(1e-6, antes - ahora);
        if (Math.abs(q) < Math.abs(mejor)) mejor = q;
      }
      antes = ahora;
    }
    if (!Number.isFinite(mejor)) continue;
    // al otro lado tiene que haber fondo, no ropa
    if (ropa) {
      const k = 0.02 * esc;
      if (lee(ropa, x + nu * (mejor + k), y + nw * (mejor + k)) > 0.4) continue;
    }
    esPelo.push(pelo && lee(pelo, x + nu * (mejor - 0.03 * esc), y + nw * (mejor - 0.03 * esc)) > 0.35 ? 1 : 0);
    const cerca = Math.abs(mejor) / tope;
    vert.push(v);
    n.push(nu, nw);
    falta.push(mejor);
    escala.push(esc);
    peso.push((1 - cerca * cerca) * Math.max(0, 1 - Math.abs(mira - 0.04) / 0.28));
  }
  return { vert: Int32Array.from(vert), n: Float32Array.from(n), falta: Float32Array.from(falta), escala: Float32Array.from(escala), peso: Float32Array.from(peso), pelo: Uint8Array.from(esPelo) };
}

/**
 * Una función suave sobre direcciones (la esfera de alrededor del cráneo) que pasa cerca de unas medidas sueltas: el bulto del pelo se conoce solo
 * en las siluetas de cada foto y hay que repartirlo por toda la cabeza sin picos. Núcleo gaussiano y mínimos cuadrados con freno.
 */
export class SuaveEsfera {
  private readonly dir: Float64Array;
  private readonly coef: Float64Array;
  private readonly media: number;
  constructor(dirs: number[][], valores: number[], pesos: number[], private readonly ancho = 0.5, freno = 0.05, media?: number) {
    const n = dirs.length;
    this.dir = Float64Array.from(dirs.flatMap((d) => {
      const l = Math.hypot(...d) || 1;
      return [d[0] / l, d[1] / l, d[2] / l];
    }));
    const s = pesos.reduce((a, b) => a + b, 0);
    this.media = media ?? (s ? valores.reduce((a, v, i) => a + v * pesos[i], 0) / s : 0);
    // (K + freno/peso) α = y − media
    const A = new Float64Array(n * n), b = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      b[i] = valores[i] - this.media;
      for (let j = 0; j <= i; j++) A[i * n + j] = this.nucleo(i, this.dir[j * 3], this.dir[j * 3 + 1], this.dir[j * 3 + 2]);
      A[i * n + i] += freno / Math.max(1e-3, pesos[i]);
    }
    this.coef = resolver(A, b, n);
  }
  private nucleo(i: number, x: number, y: number, z: number): number {
    const c = this.dir[i * 3] * x + this.dir[i * 3 + 1] * y + this.dir[i * 3 + 2] * z;
    return Math.exp((c - 1) / (this.ancho * this.ancho));
  }
  en(x: number, y: number, z: number): number {
    const l = Math.hypot(x, y, z) || 1;
    let s = this.media;
    for (let i = 0; i < this.coef.length; i++) s += this.coef[i] * this.nucleo(i, x / l, y / l, z / l);
    return s;
  }
}

function resolver(A: Float64Array, b: Float64Array, n: number): Float64Array {
  for (let j = 0; j < n; j++) {
    let d = A[j * n + j];
    for (let k = 0; k < j; k++) d -= A[j * n + k] ** 2;
    const l = Math.sqrt(Math.max(1e-12, d));
    A[j * n + j] = l;
    for (let i = j + 1; i < n; i++) {
      let s = A[i * n + j];
      for (let k = 0; k < j; k++) s -= A[i * n + k] * A[j * n + k];
      A[i * n + j] = s / l;
    }
  }
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < i; k++) b[i] -= A[i * n + k] * b[k];
    b[i] /= A[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) b[i] -= A[k * n + i] * b[k];
    b[i] /= A[i * n + i];
  }
  return b;
}
