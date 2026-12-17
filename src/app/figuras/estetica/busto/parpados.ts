import type { Base } from './base';

// Los párpados en la foto. Los puntos de MediaPipe de arriba caen por debajo de la raya de las pestañas, que es donde está el canto; los de abajo se quedan
// siempre algo cortos, y con el ojo cerrado dejan una rendija.

/** Los puntos del borde de cada párpado, de fuera adentro y sin las comisuras: ojo derecho de la persona y ojo izquierdo. */
export const ARRIBA = [[246, 161, 160, 159, 158, 157, 173], [466, 388, 387, 386, 385, 384, 398]];
export const ABAJO = [[7, 163, 144, 145, 153, 154, 155], [249, 390, 373, 374, 380, 381, 382]];
export const COMISURAS = [[33, 133], [263, 362]];

/** Un vértice del canto de un párpado: entre qué cuatro puntos de su línea cae, cuánto es de cada uno y cuánto es del canto (0–1). */
export interface Canto {
  v: number;
  /** ¿del de arriba? y a qué altura de la línea: 0, la comisura de fuera; 1, la de dentro */
  arriba: boolean;
  donde: number;
  puntos: number[];
  partes: number[];
  peso: number;
}

/**
 * El canto entero de los cuatro párpados. Con solo los siete puntos de cada línea, al cerrar un ojo el párpado se quedaba colgado de ellos, en ondas.
 */
export function cantos(b: Base): Canto[] {
  const p = (i: number, q: number): number => [0, 1, 2].reduce((a, w) => a + b.puntosB[i * 3 + w] * b.media[b.puntosV[i * 3 + w] * 3 + q], 0);
  const sal: Canto[] = [];
  for (const [linea, ojo, arriba] of [[ARRIBA[0], 0, true], [ABAJO[0], 0, false], [ARRIBA[1], 1, true], [ABAJO[1], 1, false]] as const) {
    const cad = [COMISURAS[ojo][0], ...linea, COMISURAS[ojo][1]];
    const P = cad.map((i) => [p(i, 0), p(i, 1), p(i, 2)]);
    for (let v = 0; v < b.nv; v++) {
      if (b.partes.borde[v] < 0.6) continue;
      let d = 0.0085, k = -1, t = 0; // 1,6 mm
      // el último tramo es el lagrimal: ahí la línea va por la piel, no por el canto
      for (let i = 0; i + 2 < P.length; i++) {
        const A = P[i], B = P[i + 1];
        let l = 0, e = 0;
        for (let q = 0; q < 3; q++) {
          l += (B[q] - A[q]) ** 2;
          e += (b.media[v * 3 + q] - A[q]) * (B[q] - A[q]);
        }
        e = Math.max(0, Math.min(1, e / l));
        const r = Math.hypot(...A.map((a, q) => b.media[v * 3 + q] - a - e * (B[q] - a)));
        if (r < d) [d, k, t] = [r, i, e];
      }
      if (k < 0) continue;
      // por una curva (Catmull-Rom): con rectas se notaría una esquina en cada punto
      const t2 = t * t, t3 = t2 * t;
      sal.push({
        v, arriba, donde: (k + t) / (P.length - 1), peso: Math.exp(-((d / 0.005) ** 2)), puntos: [cad[Math.max(0, k - 1)], cad[k], cad[k + 1], cad[Math.min(cad.length - 1, k + 2)]],
        partes: [(-t3 + 2 * t2 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (-3 * t3 + 4 * t2 + t) / 2, (t3 - t2) / 2],
      });
    }
  }
  return sal;
}

/** Devuelve los puntos (u, v) corregidos: los de abajo, al borde de lo blanco, y los de un ojo cerrado, juntos. Los demás, tal cual. */
export function afinarParpados(uv: ArrayLike<number>): Float64Array {
  const s = Float64Array.from(uv);
  for (const ojo of [0, 1]) {
    const [f, d] = COMISURAS[ojo];
    const ancho = Math.hypot(uv[f * 2] - uv[d * 2], uv[f * 2 + 1] - uv[d * 2 + 1]);
    if (ancho < 14) continue;
    const abierto = Math.hypot(uv[ARRIBA[ojo][3] * 2] - uv[ABAJO[ojo][3] * 2], uv[ARRIBA[ojo][3] * 2 + 1] - uv[ABAJO[ojo][3] * 2 + 1]) / ancho;
    const cerrado = Math.max(0, Math.min(1, (0.12 - abierto) / 0.04)), cuanto = 0.03 * Math.max(0, Math.min(1, (abierto - 0.12) / 0.06));
    // «abajo» en la imagen: perpendicular a la línea de las comisuras
    const nx = -(uv[d * 2 + 1] - uv[f * 2 + 1]), ny = uv[d * 2] - uv[f * 2], signo = ny < 0 ? -1 : 1;
    ARRIBA[ojo].forEach((i, k) => {
      const j = ABAJO[ojo][k];
      for (let q = 0; q < 2; q++) {
        const m = (uv[i * 2 + q] + uv[j * 2 + q]) / 2;
        s[i * 2 + q] += cerrado * (m - uv[i * 2 + q]);
        s[j * 2 + q] += cerrado * (m - uv[j * 2 + q]) + cuanto * signo * [nx, ny][q];
      }
    });
  }
  return s;
}
