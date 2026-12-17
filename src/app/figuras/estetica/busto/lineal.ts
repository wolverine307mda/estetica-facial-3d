// El álgebra que hace falta para ajustar la cabeza: un sistema pequeño y denso (Cholesky: poses y forma general) y uno grande y con casi
// todo a cero (gradiente conjugado: mover cada vértice). Sin dependencias.

/** Resuelve A·x = b con A simétrica y definida positiva (n × n, por filas; se estropea). null si no lo es. */
export function cholesky(A: Float64Array, b: Float64Array, n: number): Float64Array | null {
  for (let j = 0; j < n; j++) {
    let d = A[j * n + j];
    for (let k = 0; k < j; k++) d -= A[j * n + k] * A[j * n + k];
    if (!(d > 0)) return null;
    const l = Math.sqrt(d);
    A[j * n + j] = l;
    for (let i = j + 1; i < n; i++) {
      let s = A[i * n + j];
      for (let k = 0; k < j; k++) s -= A[i * n + k] * A[j * n + k];
      A[i * n + j] = s / l;
    }
  }
  const x = Float64Array.from(b);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < i; k++) x[i] -= A[i * n + k] * x[k];
    x[i] /= A[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) x[i] -= A[k * n + i] * x[k];
    x[i] /= A[i * n + i];
  }
  return x;
}

/** Ecuaciones normales densas que se van sumando fila a fila: Σ w (j·x − r)². */
export class Normales {
  readonly A: Float64Array;
  readonly b: Float64Array;
  constructor(readonly n: number) {
    this.A = new Float64Array(n * n);
    this.b = new Float64Array(n);
  }
  /** una fila con pocas columnas: sus índices (en orden creciente) y valores */
  fila(ind: ArrayLike<number>, val: ArrayLike<number>, r: number, w: number, m = ind.length): void {
    const { A, b, n } = this;
    for (let a = 0; a < m; a++) {
      const wa = w * val[a];
      if (wa === 0) continue;
      const i = ind[a];
      b[i] += wa * r;
      for (let c = 0; c <= a; c++) A[i * n + ind[c]] += wa * val[c];
    }
  }
  /** tira de una incógnita hacia un valor */
  ancla(i: number, hacia: number, w: number): void {
    this.A[i * this.n + i] += w;
    this.b[i] += w * hacia;
  }
  resolver(): Float64Array | null {
    return cholesky(this.A, this.b, this.n);
  }
}

/**
 * Mínimos cuadrados con vértices que se mueven en 3D: cada condición liga unos pocos vértices. Se guarda solo la diagonal por bloques (para
 * precondicionar) y se aplica JᵀJ sin montarla. Incógnitas: n vértices × 3.
 */
export class Cuadrados {
  // condiciones escalares: Σ_k a_k · x[v_k] = r (a_k ∈ R³)
  private filasIni: number[] = [0];
  private verts: number[] = [];
  private coef: number[] = [];
  private res: number[] = [];
  private peso: number[] = [];
  // condiciones de las tres coordenadas a la vez: Σ_k c_k · x[v_k] = r ∈ R³
  private ini3: number[] = [0];
  private verts3: number[] = [];
  private coef3: number[] = [];
  private res3: number[] = [];
  private peso3: number[] = [];
  constructor(readonly n: number) {}

  escalar(verts: ArrayLike<number>, coef: ArrayLike<number>, r: number, w: number): void {
    if (!(w > 0)) return;
    for (let k = 0; k < verts.length; k++) {
      this.verts.push(verts[k]);
      this.coef.push(coef[k * 3], coef[k * 3 + 1], coef[k * 3 + 2]);
    }
    this.filasIni.push(this.verts.length);
    this.res.push(r);
    this.peso.push(w);
  }

  vector(verts: ArrayLike<number>, coef: ArrayLike<number>, r: ArrayLike<number>, w: number): void {
    if (!(w > 0)) return;
    for (let k = 0; k < verts.length; k++) {
      this.verts3.push(verts[k]);
      this.coef3.push(coef[k]);
    }
    this.ini3.push(this.verts3.length);
    this.res3.push(r[0], r[1], r[2]);
    this.peso3.push(w);
  }

  /** Gradiente conjugado con la diagonal de cada vértice (3 × 3) como precondicionador. x0: de dónde se parte. */
  resolver(x0: Float64Array | null = null, vueltas = 300, tol = 1e-6): Float64Array {
    const n = this.n * 3;
    const ini = Int32Array.from(this.filasIni), verts = Int32Array.from(this.verts), coef = Float64Array.from(this.coef);
    const peso = Float64Array.from(this.peso), res = Float64Array.from(this.res);
    const ini3 = Int32Array.from(this.ini3), verts3 = Int32Array.from(this.verts3), coef3 = Float64Array.from(this.coef3);
    const peso3 = Float64Array.from(this.peso3), res3 = Float64Array.from(this.res3);
    const F = peso.length, F3 = peso3.length;
    // diagonal por bloques y término independiente
    const D = new Float64Array(this.n * 6); // xx xy xz yy yz zz
    const b = new Float64Array(n);
    for (let f = 0; f < F; f++)
      for (let k = ini[f]; k < ini[f + 1]; k++) {
        const v = verts[k], a = coef[k * 3], c = coef[k * 3 + 1], d = coef[k * 3 + 2], w = peso[f];
        D[v * 6] += w * a * a;
        D[v * 6 + 1] += w * a * c;
        D[v * 6 + 2] += w * a * d;
        D[v * 6 + 3] += w * c * c;
        D[v * 6 + 4] += w * c * d;
        D[v * 6 + 5] += w * d * d;
        const wr = w * res[f];
        b[v * 3] += a * wr;
        b[v * 3 + 1] += c * wr;
        b[v * 3 + 2] += d * wr;
      }
    for (let f = 0; f < F3; f++)
      for (let k = ini3[f]; k < ini3[f + 1]; k++) {
        const v = verts3[k], c = coef3[k], w = peso3[f];
        D[v * 6] += w * c * c;
        D[v * 6 + 3] += w * c * c;
        D[v * 6 + 5] += w * c * c;
        for (let q = 0; q < 3; q++) b[v * 3 + q] += w * c * res3[f * 3 + q];
      }
    const I = new Float64Array(this.n * 6); // la inversa de cada bloque
    for (let v = 0; v < this.n; v++) {
      const o = v * 6;
      const e = 1e-12 + 1e-9 * (D[o] + D[o + 3] + D[o + 5]);
      const a = D[o] + e, p = D[o + 1], c = D[o + 2], d = D[o + 3] + e, q = D[o + 4], g = D[o + 5] + e;
      const A = d * g - q * q, B = c * q - p * g, C = p * q - c * d;
      const det = a * A + p * B + c * C;
      if (!(det > 0)) {
        I[o] = I[o + 3] = I[o + 5] = 1;
        continue;
      }
      I[o] = A / det;
      I[o + 1] = B / det;
      I[o + 2] = C / det;
      I[o + 3] = (a * g - c * c) / det;
      I[o + 4] = (c * p - a * q) / det;
      I[o + 5] = (a * d - p * p) / det;
    }
    const aplicar = (x: Float64Array, y: Float64Array): void => {
      y.fill(0);
      for (let f = 0; f < F; f++) {
        let s = 0;
        for (let k = ini[f]; k < ini[f + 1]; k++) {
          const v = verts[k] * 3;
          s += coef[k * 3] * x[v] + coef[k * 3 + 1] * x[v + 1] + coef[k * 3 + 2] * x[v + 2];
        }
        s *= peso[f];
        for (let k = ini[f]; k < ini[f + 1]; k++) {
          const v = verts[k] * 3;
          y[v] += coef[k * 3] * s;
          y[v + 1] += coef[k * 3 + 1] * s;
          y[v + 2] += coef[k * 3 + 2] * s;
        }
      }
      for (let f = 0; f < F3; f++) {
        let s0 = 0, s1 = 0, s2 = 0;
        for (let k = ini3[f]; k < ini3[f + 1]; k++) {
          const v = verts3[k] * 3, c = coef3[k];
          s0 += c * x[v];
          s1 += c * x[v + 1];
          s2 += c * x[v + 2];
        }
        const w = peso3[f];
        for (let k = ini3[f]; k < ini3[f + 1]; k++) {
          const v = verts3[k] * 3, c = coef3[k] * w;
          y[v] += c * s0;
          y[v + 1] += c * s1;
          y[v + 2] += c * s2;
        }
      }
    };
    const pre = (r: Float64Array, z: Float64Array): void => {
      for (let v = 0; v < this.n; v++) {
        const o = v * 6, i = v * 3;
        z[i] = I[o] * r[i] + I[o + 1] * r[i + 1] + I[o + 2] * r[i + 2];
        z[i + 1] = I[o + 1] * r[i] + I[o + 3] * r[i + 1] + I[o + 4] * r[i + 2];
        z[i + 2] = I[o + 2] * r[i] + I[o + 4] * r[i + 1] + I[o + 5] * r[i + 2];
      }
    };
    const x = x0 ? Float64Array.from(x0) : new Float64Array(n);
    const r = new Float64Array(n), z = new Float64Array(n), q = new Float64Array(n);
    aplicar(x, q);
    for (let i = 0; i < n; i++) r[i] = b[i] - q[i];
    pre(r, z);
    const p = z.slice();
    let rz = 0;
    for (let i = 0; i < n; i++) rz += r[i] * z[i];
    const meta = rz * tol * tol;
    for (let it = 0; it < vueltas && rz > meta && rz > 1e-30; it++) {
      aplicar(p, q);
      let pq = 0;
      for (let i = 0; i < n; i++) pq += p[i] * q[i];
      if (!(pq > 0)) break;
      const a = rz / pq;
      for (let i = 0; i < n; i++) {
        x[i] += a * p[i];
        r[i] -= a * q[i];
      }
      pre(r, z);
      let nuevo = 0;
      for (let i = 0; i < n; i++) nuevo += r[i] * z[i];
      const be = nuevo / rz;
      rz = nuevo;
      for (let i = 0; i < n; i++) p[i] = z[i] + be * p[i];
    }
    return x;
  }
}
