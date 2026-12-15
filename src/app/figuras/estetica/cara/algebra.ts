// Álgebra pequeña para la cara del paciente, sin dependencias: rotaciones (Horn), ajuste de semejanza (Umeyama) y sistemas lineales.
// Las matrices 3×3 van en un array de 9, por filas.

export type M3 = number[];
export type V3 = [number, number, number];

/** Autovalores y autovectores de una matriz simétrica n×n (Jacobi). Devuelve los vectores en columnas, ordenados de mayor a menor. */
export function propiosSimetrica(a: number[][]): { valores: number[]; vectores: number[][] } {
  const n = a.length;
  const m = a.map((f) => [...f]);
  const v: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let barrido = 0; barrido < 60; barrido++) {
    let fuera = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) fuera += m[p][q] * m[p][q];
    if (fuera < 1e-22) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(m[p][q]) < 1e-30) continue;
        const theta = (m[q][q] - m[p][p]) / (2 * m[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const mkp = m[k][p];
          const mkq = m[k][q];
          m[k][p] = c * mkp - s * mkq;
          m[k][q] = s * mkp + c * mkq;
        }
        for (let k = 0; k < n; k++) {
          const mpk = m[p][k];
          const mqk = m[q][k];
          m[p][k] = c * mpk - s * mqk;
          m[q][k] = s * mpk + c * mqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
  }
  const orden = Array.from({ length: n }, (_, i) => i).sort((i, j) => m[j][j] - m[i][i]);
  return { valores: orden.map((i) => m[i][i]), vectores: orden.map((i) => v.map((f) => f[i])) };
}

/** La rotación de un cuaternión unitario (w, x, y, z). */
export function rotacionDe(q: number[]): M3 {
  const [w, x, y, z] = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}

export const aplicar = (R: M3, x: number, y: number, z: number): V3 => [
  R[0] * x + R[1] * y + R[2] * z,
  R[3] * x + R[4] * y + R[5] * z,
  R[6] * x + R[7] * y + R[8] * z,
];

export const traspuesta = (R: M3): M3 => [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];

export const producto = (A: M3, B: M3): M3 => {
  const r = new Array<number>(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
  return r;
};

/** Una semejanza: q = s · R · p + t */
export interface Semejanza {
  s: number;
  R: M3;
  t: V3;
}

export const mover = (S: Semejanza, x: number, y: number, z: number): V3 => {
  const r = aplicar(S.R, x, y, z);
  return [S.s * r[0] + S.t[0], S.s * r[1] + S.t[1], S.s * r[2] + S.t[2]];
};

export const inversa = (S: Semejanza): Semejanza => {
  const Rt = traspuesta(S.R);
  const t = aplicar(Rt, S.t[0], S.t[1], S.t[2]);
  return { s: 1 / S.s, R: Rt, t: [-t[0] / S.s, -t[1] / S.s, -t[2] / S.s] };
};

/**
 * La semejanza que mejor lleva los puntos a sobre los b (mínimos cuadrados con pesos), por el método de Horn con cuaterniones:
 * no puede salir una reflexión. a y b: x, y, z seguidos.
 */
export function semejanza(a: ArrayLike<number>, b: ArrayLike<number>, pesos?: ArrayLike<number>, conEscala = true): Semejanza {
  const n = a.length / 3;
  let sw = 0;
  const ca = [0, 0, 0];
  const cb = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const w = pesos ? pesos[i] : 1;
    sw += w;
    for (let k = 0; k < 3; k++) {
      ca[k] += w * a[i * 3 + k];
      cb[k] += w * b[i * 3 + k];
    }
  }
  for (let k = 0; k < 3; k++) {
    ca[k] /= sw;
    cb[k] /= sw;
  }
  // la covarianza cruzada y la matriz 4×4 de Horn
  const S = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let va = 0;
  for (let i = 0; i < n; i++) {
    const w = pesos ? pesos[i] : 1;
    const ax = a[i * 3] - ca[0];
    const ay = a[i * 3 + 1] - ca[1];
    const az = a[i * 3 + 2] - ca[2];
    const bx = b[i * 3] - cb[0];
    const by = b[i * 3 + 1] - cb[1];
    const bz = b[i * 3 + 2] - cb[2];
    S[0] += w * ax * bx; S[1] += w * ax * by; S[2] += w * ax * bz;
    S[3] += w * ay * bx; S[4] += w * ay * by; S[5] += w * ay * bz;
    S[6] += w * az * bx; S[7] += w * az * by; S[8] += w * az * bz;
    va += w * (ax * ax + ay * ay + az * az);
  }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = S;
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ];
  const q = propiosSimetrica(N).vectores[0];
  const R = rotacionDe(q);
  let s = 1;
  if (conEscala) {
    let num = 0;
    for (let i = 0; i < n; i++) {
      const w = pesos ? pesos[i] : 1;
      const r = aplicar(R, a[i * 3] - ca[0], a[i * 3 + 1] - ca[1], a[i * 3 + 2] - ca[2]);
      num += w * (r[0] * (b[i * 3] - cb[0]) + r[1] * (b[i * 3 + 1] - cb[1]) + r[2] * (b[i * 3 + 2] - cb[2]));
    }
    s = num / (va || 1);
  }
  const rc = aplicar(R, ca[0], ca[1], ca[2]);
  return { s, R, t: [cb[0] - s * rc[0], cb[1] - s * rc[1], cb[2] - s * rc[2]] };
}

/** Resuelve A·X = B (A n×n por filas, B n×k) con eliminación de Gauss y pivote parcial. Devuelve X (n×k) o null si es singular. */
export function resolver(A: Float64Array, B: Float64Array, n: number, k: number): Float64Array | null {
  const a = A.slice();
  const b = B.slice();
  for (let c = 0; c < n; c++) {
    let piv = c;
    let max = Math.abs(a[c * n + c]);
    for (let f = c + 1; f < n; f++) {
      const v = Math.abs(a[f * n + c]);
      if (v > max) {
        max = v;
        piv = f;
      }
    }
    if (max < 1e-14) return null;
    if (piv !== c) {
      for (let j = 0; j < n; j++) [a[c * n + j], a[piv * n + j]] = [a[piv * n + j], a[c * n + j]];
      for (let j = 0; j < k; j++) [b[c * k + j], b[piv * k + j]] = [b[piv * k + j], b[c * k + j]];
    }
    const d = a[c * n + c];
    for (let f = c + 1; f < n; f++) {
      const m = a[f * n + c] / d;
      if (m === 0) continue;
      for (let j = c; j < n; j++) a[f * n + j] -= m * a[c * n + j];
      for (let j = 0; j < k; j++) b[f * k + j] -= m * b[c * k + j];
    }
  }
  const x = new Float64Array(n * k);
  for (let f = n - 1; f >= 0; f--)
    for (let j = 0; j < k; j++) {
      let s = b[f * k + j];
      for (let c = f + 1; c < n; c++) s -= a[f * n + c] * x[c * k + j];
      x[f * k + j] = s / a[f * n + f];
    }
  return x;
}
