// Casar dos imágenes que muestran lo mismo un poco corrido: para cada píxel de A, dónde está eso mismo en B. Es flujo óptico de toda la vida
// (Horn-Schunck con pérdidas robustas, de lo grueso a lo fino y deformando B en cada vuelta; Brox y otros, 2004). Sirve para el relieve de la malla
// contra el de la red y para el color de una foto contra el de otra.

export interface Capa {
  W: number;
  H: number;
  /** canales por píxel */
  m: number;
  d: Float32Array;
  /** cuánto vale cada píxel, 0–1 */
  w: Float32Array;
}

export interface Flujo {
  W: number;
  H: number;
  u: Float32Array;
  v: Float32Array;
  /** lo que queda sin casar en cada píxel (longitud de la diferencia); −1 donde no hay con qué comparar */
  resto: Float32Array;
}

export interface OpcionesFlujo {
  /** lado largo del nivel más pequeño y del más fino que se calculan (píxeles) */
  desde?: number;
  hasta?: number;
  /** cuánto cuesta que dos píxeles vecinos se corran distinto */
  suave?: number;
  /** a partir de qué diferencia deja de creerse que son lo mismo */
  sigma?: number;
  vueltas?: number;
  pasadas?: number;
}

/** la mitad de grande, promediando solo lo que vale */
function mitad(a: Capa): Capa {
  const W = Math.max(1, a.W >> 1), H = Math.max(1, a.H >> 1), { m } = a;
  const d = new Float32Array(W * H * m), w = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const o = y * W + x, i = y * 2 * a.W + x * 2;
      const q = [i, i + 1, i + a.W, i + a.W + 1];
      let s = 0;
      for (const j of q) {
        const p = a.w[j] + 1e-5;
        s += p;
        for (let c = 0; c < m; c++) d[o * m + c] += p * a.d[j * m + c];
      }
      for (let c = 0; c < m; c++) d[o * m + c] /= s;
      w[o] = s / 4;
    }
  return { W, H, m, d, w };
}

export function flujo(A: Capa, B: Capa, op: OpcionesFlujo = {}): Flujo {
  const { m } = A;
  const desde = op.desde ?? 32, hasta = op.hasta ?? 256, sigma2 = (op.sigma ?? 0.35) ** 2, alfa = op.suave ?? 0.06;
  let pa = [A], pb = [B];
  while (Math.max(pa[0].W, pa[0].H) / 2 >= desde) {
    pa = [mitad(pa[0]), ...pa];
    pb = [mitad(pb[0]), ...pb];
  }
  let W = 0, H = 0;
  let u: Float32Array = new Float32Array(0), v: Float32Array = u, resto: Float32Array = u;
  for (let n = 0; n < pa.length; n++) {
    const a = pa[n], b = pb[n];
    if (n && Math.max(a.W, a.H) > hasta) break;
    // el del nivel anterior, al doble
    const nu = new Float32Array(a.W * a.H), nv = new Float32Array(a.W * a.H);
    if (n)
      for (let y = 0; y < a.H; y++)
        for (let x = 0; x < a.W; x++) {
          const X = Math.max(0, Math.min(W - 1.001, (x - 0.5) / 2)), Y = Math.max(0, Math.min(H - 1.001, (y - 0.5) / 2));
          const i = Math.floor(Y) * W + Math.floor(X), fx = X - Math.floor(X), fy = Y - Math.floor(Y);
          const k = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
          nu[y * a.W + x] = 2 * (k[0] * u[i] + k[1] * u[i + 1] + k[2] * u[i + W] + k[3] * u[i + W + 1]);
          nv[y * a.W + x] = 2 * (k[0] * v[i] + k[1] * v[i + 1] + k[2] * v[i + W] + k[3] * v[i + W + 1]);
        }
    u = nu;
    v = nv;
    W = a.W;
    H = a.H;
    const fino = Math.max(a.W, a.H) > 130;
    resto = nivel(a, b, m, u, v, alfa, sigma2, op.vueltas ?? (fino ? 3 : 5), op.pasadas ?? (fino ? 18 : 28));
  }
  return { W, H, u, v, resto };
}

function nivel(a: Capa, b: Capa, m: number, u: Float32Array, v: Float32Array, alfa: number, sigma2: number, vueltas: number, pasadas: number): Float32Array {
  const { W, H } = a;
  const N = W * H;
  const resto = new Float32Array(N);
  // con un marco de ceros alrededor no hay que preguntar por los bordes en cada pasada
  const P = W + 2, M = P * (H + 2);
  const j11 = new Float32Array(M), j12 = new Float32Array(M), j22 = new Float32Array(M), b1 = new Float32Array(M), b2 = new Float32Array(M);
  const gx = new Float32Array(M), gy = new Float32Array(M), U = new Float32Array(M), V = new Float32Array(M);
  for (let it = 0; it < vueltas; it++) {
    j11.fill(0);
    j12.fill(0);
    j22.fill(0);
    b1.fill(0);
    b2.fill(0);
    // B, ya corrida, y hacia dónde cambia
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const o = y * W + x, q = (y + 1) * P + x + 1;
        U[q] = u[o];
        V[q] = v[o];
        resto[o] = -1;
        if (a.w[o] < 0.02) continue;
        const X = x + u[o], Y = y + v[o];
        if (X < 1 || Y < 1 || X >= W - 2 || Y >= H - 2) continue;
        const x0 = Math.floor(X), y0 = Math.floor(Y), fx = X - x0, fy = Y - y0;
        const i = y0 * W + x0;
        const k00 = (1 - fx) * (1 - fy), k10 = fx * (1 - fy), k01 = (1 - fx) * fy, k11 = fx * fy;
        const w = a.w[o] * (k00 * b.w[i] + k10 * b.w[i + 1] + k01 * b.w[i + W] + k11 * b.w[i + W + 1]);
        if (w < 0.02) continue;
        let e2 = 0, s11 = 0, s12 = 0, s22 = 0, t1 = 0, t2 = 0;
        const ladoX = x > 0 && x < W - 1 ? 0.5 : 0, ladoY = y > 0 && y < H - 1 ? 0.5 : 0;
        for (let c = 0; c < m; c++) {
          const p00 = b.d[i * m + c], p10 = b.d[(i + 1) * m + c], p01 = b.d[(i + W) * m + c], p11 = b.d[(i + W + 1) * m + c];
          const val = k00 * p00 + k10 * p10 + k01 * p01 + k11 * p11;
          // la pendiente, mitad de B y mitad de A: converge mejor
          const bx = (1 - fy) * (p10 - p00) + fy * (p11 - p01), by = (1 - fx) * (p01 - p00) + fx * (p11 - p10);
          const ax = ladoX ? (a.d[(o + 1) * m + c] - a.d[(o - 1) * m + c]) * ladoX : 0, ay = ladoY ? (a.d[(o + W) * m + c] - a.d[(o - W) * m + c]) * ladoY : 0;
          const ix = (bx + ax) / 2, iy = (by + ay) / 2, r = a.d[o * m + c] - val;
          e2 += r * r;
          s11 += ix * ix;
          s12 += ix * iy;
          s22 += iy * iy;
          t1 += ix * r;
          t2 += iy * r;
        }
        resto[o] = Math.sqrt(e2);
        const p = w / (1 + e2 / sigma2) ** 2;
        j11[q] = p * s11;
        j12[q] = p * s12;
        j22[q] = p * s22;
        // en términos del flujo entero, no de lo que le falta
        b1[q] = p * (t1 + s11 * u[o] + s12 * v[o]);
        b2[q] = p * (t2 + s12 * u[o] + s22 * v[o]);
      }
    // cuánto se ata cada píxel al de la derecha y al de abajo: menos donde el propio flujo ya da un salto (la nariz delante de la mejilla)
    for (let y = 1; y <= H; y++)
      for (let x = 1; x <= W; x++) {
        const q = y * P + x;
        gx[q] = x < W ? alfa / Math.sqrt(1 + ((U[q + 1] - U[q]) ** 2 + (V[q + 1] - V[q]) ** 2) * 25) : 0;
        gy[q] = y < H ? alfa / Math.sqrt(1 + ((U[q + P] - U[q]) ** 2 + (V[q + P] - V[q]) ** 2) * 25) : 0;
      }
    // la inversa de cada 2 × 2, una vez
    for (let y = 1; y <= H; y++)
      for (let x = 1; x <= W; x++) {
        const q = y * P + x;
        const g = gx[q - 1] + gx[q] + gy[q - P] + gy[q] + 1e-9;
        const A11 = j11[q] + g, A22 = j22[q] + g, A12 = j12[q], det = 1 / (A11 * A22 - A12 * A12);
        j11[q] = A22 * det;
        j22[q] = A11 * det;
        j12[q] = -A12 * det;
      }
    for (let k = 0; k < pasadas; k++)
      for (let y = 1; y <= H; y++)
        for (let q = y * P + 1, fin = q + W; q < fin; q++) {
          const l = gx[q - 1], r = gx[q], s = gy[q - P], i = gy[q];
          const r1 = b1[q] + l * U[q - 1] + r * U[q + 1] + s * U[q - P] + i * U[q + P];
          const r2 = b2[q] + l * V[q - 1] + r * V[q + 1] + s * V[q - P] + i * V[q + P];
          U[q] += 1.7 * (j11[q] * r1 + j12[q] * r2 - U[q]);
          V[q] += 1.7 * (j12[q] * r1 + j22[q] * r2 - V[q]);
        }
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const o = y * W + x, q = (y + 1) * P + x + 1;
        const du = U[q] - u[o], dv = V[q] - v[o], l = Math.hypot(du, dv), t = l > 2 ? 2 / l : 1; // dos píxeles por vuelta, como mucho
        u[o] += du * t;
        v[o] += dv * t;
      }
  }
  return resto;
}

/** el flujo en un punto cualquiera de la imagen (bilineal), a escala `k` (píxeles de la imagen entera por píxel del flujo) */
export function leerFlujo(f: Flujo, x: number, y: number, k = 1): [number, number, number] {
  const X = Math.max(0, Math.min(f.W - 1.001, (x + 0.5) / k - 0.5)), Y = Math.max(0, Math.min(f.H - 1.001, (y + 0.5) / k - 0.5));
  const i = Math.floor(Y) * f.W + Math.floor(X), fx = X - Math.floor(X), fy = Y - Math.floor(Y);
  const p = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy], q = [i, i + 1, i + f.W, i + f.W + 1];
  let u = 0, v = 0, r = 0;
  for (let e = 0; e < 4; e++) {
    u += p[e] * f.u[q[e]];
    v += p[e] * f.v[q[e]];
    r = Math.max(r, f.resto[q[e]] < 0 ? 9 : f.resto[q[e]]);
  }
  return [u * k, v * k, r];
}
