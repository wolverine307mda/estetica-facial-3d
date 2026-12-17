// El punto de una malla más cercano a otro, deprisa: los triángulos se reparten en una rejilla y solo se miran los de alrededor. Sirve para
// llevar un punto de la porcelana al busto del paciente (y al revés): se busca en una de las dos formas y se lee en la otra.

export interface Toque {
  /** triángulo y pesos de sus tres vértices */
  t: number;
  a: number;
  b: number;
  c: number;
  d2: number;
}

export class Cercano {
  private readonly celda: number;
  private readonly min = [Infinity, Infinity, Infinity];
  private readonly n = [1, 1, 1];
  private readonly ini: Int32Array;
  private readonly de: Int32Array;

  constructor(private readonly pos: ArrayLike<number>, private readonly idx: ArrayLike<number>, porCelda = 6) {
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i++) {
      this.min[i % 3] = Math.min(this.min[i % 3], pos[i]);
      max[i % 3] = Math.max(max[i % 3], pos[i]);
    }
    const nt = idx.length / 3;
    const lados = max.map((m, k) => Math.max(1e-6, m - this.min[k]));
    // una superficie ocupa del orden de L² celdas: tamaño para que toquen unos pocos triángulos a cada una
    this.celda = Math.max(...lados) / Math.max(4, Math.min(160, Math.sqrt(nt / porCelda)));
    for (let k = 0; k < 3; k++) this.n[k] = Math.max(1, Math.ceil(lados[k] / this.celda));
    const total = this.n[0] * this.n[1] * this.n[2];
    const cuenta = new Int32Array(total + 1);
    const cada = (f: (celda: number, t: number) => void): void => {
      for (let t = 0; t < nt; t++) {
        const lo = [0, 0, 0], hi = [0, 0, 0];
        for (let k = 0; k < 3; k++) {
          const x = [0, 1, 2].map((e) => pos[idx[t * 3 + e] * 3 + k]);
          lo[k] = this.enCelda(Math.min(...x), k);
          hi[k] = this.enCelda(Math.max(...x), k);
        }
        for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) f((z * this.n[1] + y) * this.n[0] + x, t);
      }
    };
    cada((c) => cuenta[c + 1]++);
    for (let c = 0; c < total; c++) cuenta[c + 1] += cuenta[c];
    this.ini = cuenta;
    this.de = new Int32Array(cuenta[total]);
    const pon = cuenta.slice();
    cada((c, t) => (this.de[pon[c]++] = t));
  }

  private enCelda(x: number, k: number): number {
    return Math.max(0, Math.min(this.n[k] - 1, Math.floor((x - this.min[k]) / this.celda)));
  }

  /** El triángulo más cercano a (x, y, z). `vale` descarta triángulos (p. ej., los que miran hacia otro lado). */
  buscar(x: number, y: number, z: number, vale?: (t: number) => boolean): Toque | null {
    const c = [this.enCelda(x, 0), this.enCelda(y, 1), this.enCelda(z, 2)];
    let mejor: Toque | null = null;
    const tope = Math.max(...this.n);
    for (let r = 0; r <= tope; r++) {
      // la corona de celdas a distancia r; se para cuando ya no puede haber nada más cerca
      if (mejor && (r - 1) * this.celda > Math.sqrt(mejor.d2)) break;
      for (let k = -r; k <= r; k++)
        for (let j = -r; j <= r; j++)
          for (let i = -r; i <= r; i++) {
            if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) !== r) continue;
            const a = c[0] + i, b = c[1] + j, d = c[2] + k;
            if (a < 0 || b < 0 || d < 0 || a >= this.n[0] || b >= this.n[1] || d >= this.n[2]) continue;
            const o = (d * this.n[1] + b) * this.n[0] + a;
            for (let e = this.ini[o]; e < this.ini[o + 1]; e++) {
              const t = this.de[e];
              if (vale && !vale(t)) continue;
              const q = this.alTriangulo(t, x, y, z);
              if (!mejor || q.d2 < mejor.d2) mejor = q;
            }
          }
    }
    return mejor;
  }

  /** El punto del triángulo t más cercano a p (Ericson, «Real-Time Collision Detection», 5.1.5). */
  private alTriangulo(t: number, x: number, y: number, z: number): Toque {
    const { pos, idx } = this;
    const i = idx[t * 3] * 3, j = idx[t * 3 + 1] * 3, k = idx[t * 3 + 2] * 3;
    const ax = pos[i], ay = pos[i + 1], az = pos[i + 2];
    const ux = pos[j] - ax, uy = pos[j + 1] - ay, uz = pos[j + 2] - az;
    const vx = pos[k] - ax, vy = pos[k + 1] - ay, vz = pos[k + 2] - az;
    const px = x - ax, py = y - ay, pz = z - az;
    const d1 = ux * px + uy * py + uz * pz, d2 = vx * px + vy * py + vz * pz;
    const sal = (b: number, c: number): Toque => {
      const ex = px - b * ux - c * vx, ey = py - b * uy - c * vy, ez = pz - b * uz - c * vz;
      return { t, a: 1 - b - c, b, c, d2: ex * ex + ey * ey + ez * ez };
    };
    if (d1 <= 0 && d2 <= 0) return sal(0, 0);
    const uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz;
    const d3 = d1 - uu, d4 = d2 - uv;
    if (d3 >= 0 && d4 <= d3) return sal(1, 0);
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) return sal(d1 / (d1 - d3), 0);
    const d5 = d1 - uv, d6 = d2 - vv;
    if (d6 >= 0 && d5 <= d6) return sal(0, 1);
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) return sal(0, d2 / (d2 - d6));
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
      return sal(1 - w, w);
    }
    const s = 1 / (va + vb + vc);
    return sal(vb * s, vc * s);
  }
}

/** Lee un dato de los vértices (m por vértice) en un toque. */
export function leerEn(q: Toque, idx: ArrayLike<number>, dato: ArrayLike<number>, m = 3): number[] {
  const i = idx[q.t * 3] * m, j = idx[q.t * 3 + 1] * m, k = idx[q.t * 3 + 2] * m;
  return Array.from({ length: m }, (_, e) => q.a * dato[i + e] + q.b * dato[j + e] + q.c * dato[k + e]);
}
