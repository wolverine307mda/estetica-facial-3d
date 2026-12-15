import { resolver } from './algebra';

// Deformación suave del espacio con funciones de base radial: dados unos centros y lo que se mueve cada uno, interpola el movimiento en
// cualquier punto, más una parte afín (así un giro o una escala de todo sale exacto). El núcleo es el de Wendland (C²), de soporte
// compacto: cada centro solo influye hasta un radio. Con φ(r) = r (la «placa delgada») los centros de la cara, que están casi en una
// superficie y muy juntos en labios y párpados, daban un sistema mal condicionado y la malla echaba pinchos por dentro de la boca y la
// nariz; este núcleo es definido positivo y, con algo de suavizado, estable. Con suavizado > 0 no pasa exactamente por los centros.

export interface Rbf {
  centros: Float64Array;
  /** radio de influencia de cada centro */
  radio: number;
  n: number;
  /** cuántos valores por punto (3 para un desplazamiento, 6 para dos…) */
  k: number;
  /** pesos de los centros (n × k) y luego la parte afín (4 × k: 1, x, y, z) */
  coef: Float64Array;
}

/** Wendland φ₃,₁: (1 − r/R)⁴ · (4r/R + 1) dentro del radio, 0 fuera */
export const nucleo = (r: number, R: number): number => {
  if (r >= R) return 0;
  const t = 1 - r / R;
  const t2 = t * t;
  return t2 * t2 * ((4 * r) / R + 1);
};

export function ajustarRbf(centros: Float64Array, valores: Float64Array, k: number, suavizado = 0, radio = 0.3): Rbf | null {
  const n = centros.length / 3;
  const m = n + 4;
  const A = new Float64Array(m * m);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const r = Math.hypot(centros[i * 3] - centros[j * 3], centros[i * 3 + 1] - centros[j * 3 + 1], centros[i * 3 + 2] - centros[j * 3 + 2]);
      A[i * m + j] = nucleo(r, radio);
    }
    A[i * m + i] += suavizado;
    const fila = [1, centros[i * 3], centros[i * 3 + 1], centros[i * 3 + 2]];
    for (let c = 0; c < 4; c++) {
      A[i * m + n + c] = fila[c];
      A[(n + c) * m + i] = fila[c];
    }
  }
  const B = new Float64Array(m * k);
  B.set(valores.subarray(0, n * k));
  const coef = resolver(A, B, m, k);
  return coef ? { centros, radio, n, k, coef } : null;
}

/** el valor interpolado en (x, y, z), escrito en out a partir de o */
export function evaluarRbf(f: Rbf, x: number, y: number, z: number, out: { [i: number]: number }, o = 0): void {
  const { centros, radio, n, k, coef } = f;
  const R2 = radio * radio;
  for (let c = 0; c < k; c++) out[o + c] = coef[n * k + c] + coef[(n + 1) * k + c] * x + coef[(n + 2) * k + c] * y + coef[(n + 3) * k + c] * z;
  for (let i = 0; i < n; i++) {
    const dx = x - centros[i * 3];
    const dy = y - centros[i * 3 + 1];
    const dz = z - centros[i * 3 + 2];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= R2) continue; // fuera del radio no cuenta (y se ahorra la raíz)
    const p = nucleo(Math.sqrt(d2), radio);
    for (let c = 0; c < k; c++) out[o + c] += coef[i * k + c] * p;
  }
}

/** lo mismo para muchos puntos (x, y, z seguidos), cediendo el hilo de vez en cuando para que la página no se congele */
export async function evaluarMuchos(f: Rbf, pos: ArrayLike<number>, out: Float32Array, ceder?: () => Promise<void>): Promise<void> {
  const total = pos.length / 3;
  const tmp = new Float64Array(f.k);
  for (let j = 0; j < total; j++) {
    evaluarRbf(f, pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2], tmp);
    out.set(tmp, j * f.k);
    if (ceder && j % 8000 === 7999) await ceder();
  }
}
