import type { V3 } from './algebra';
import { ANCLAS_CABEZA } from './anclas-cabeza';
import { ajustarRbf, evaluarMuchos, evaluarRbf, type Rbf } from './deformar';
import { confianzaDe, piel, type CaraPaciente, type PielVertices } from './modelo';
import { PUNTOS_CARA } from './reconstruir';

// La cara del paciente puesta sobre la malla: posiciones y normales nuevas de cada vértice, la piel (atlas y pesos) y cómo llevar un
// punto cualquiera de la cabeza de siempre a la deformada (para las marcas del plan, que se guardan en la de siempre).

export interface FormaCara extends PielVertices {
  pos: Float32Array;
  nor: Float32Array;
  /** un punto de la cabeza de siempre → dónde queda en la del paciente */
  deformar(x: number, y: number, z: number): V3;
}

/** los centros fijos: puntos de la cabeza lejos de la cara (coronilla, nuca, cuello) que no se mueven, para que la deformación no se escape */
function quietos(pos: ArrayLike<number>, centros: number[], max = 90): number[] {
  const n = pos.length / 3;
  const lejos = (x: number, y: number, z: number): number => {
    let m = Infinity;
    for (let i = 0; i < centros.length; i += 3) m = Math.min(m, Math.hypot(x - centros[i], y - centros[i + 1], z - centros[i + 2]));
    return m;
  };
  const cand: number[] = [];
  for (let j = 0; j < n; j += 61) {
    const x = pos[j * 3], y = pos[j * 3 + 1], z = pos[j * 3 + 2];
    if (lejos(x, y, z) > 0.32) cand.push(x, y, z);
  }
  // muestreo del más lejano: repartidos por toda la parte de atrás
  const elegidos: number[] = [];
  const dmin = new Float64Array(cand.length / 3).fill(Infinity);
  let k = 0;
  for (let e = 0; e < max && e < cand.length / 3; e++) {
    elegidos.push(cand[k * 3], cand[k * 3 + 1], cand[k * 3 + 2]);
    let mejor = 0;
    for (let i = 0; i < dmin.length; i++) {
      dmin[i] = Math.min(dmin[i], Math.hypot(cand[i * 3] - cand[k * 3], cand[i * 3 + 1] - cand[k * 3 + 1], cand[i * 3 + 2] - cand[k * 3 + 2]));
      if (dmin[i] > dmin[mejor]) mejor = i;
    }
    k = mejor;
  }
  return elegidos;
}

/**
 * Los desplazamientos, alisados sobre la malla de MediaPipe (cada punto, medio camino hacia la media de sus vecinos fiables, dos veces):
 * los puntos tiemblan un par de milímetros de una vista a otra, y ese ruido entre vecinos tan juntos (párpados, labios) haría ondas.
 */
function suavizar(d: ArrayLike<number>, triangulos: ArrayLike<number>, conf: ArrayLike<number>): Float64Array {
  const vec = Array.from({ length: PUNTOS_CARA }, () => new Set<number>());
  for (let t = 0; t + 2 < triangulos.length; t += 3)
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      vec[triangulos[t + a]].add(triangulos[t + b]);
      vec[triangulos[t + b]].add(triangulos[t + a]);
    }
  let x = Float64Array.from(d);
  for (let vuelta = 0; vuelta < 1; vuelta++) {
    const y = x.slice();
    for (let i = 0; i < PUNTOS_CARA; i++) {
      let w = 0;
      const m = [0, 0, 0];
      for (const j of vec[i]) {
        if (conf[j] < 1) continue;
        w++;
        for (let k = 0; k < 3; k++) m[k] += x[j * 3 + k];
      }
      if (!w) continue;
      for (let k = 0; k < 3; k++) y[i * 3 + k] = 0.5 * x[i * 3 + k] + (0.5 * m[k]) / w;
    }
    x = y;
  }
  return x;
}

/** normales suaves de una malla (por área) */
export function normalesMalla(pos: ArrayLike<number>, indices: ArrayLike<number>): Float32Array {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      n[i] += nx;
      n[i + 1] += ny;
      n[i + 2] += nz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
  }
  return n;
}

export async function formaDeCara(
  cara: CaraPaciente,
  pos: Float32Array,
  indices: ArrayLike<number>,
  ceder: () => Promise<void> = () => new Promise((r) => setTimeout(r)),
): Promise<FormaCara> {
  const cab = ANCLAS_CABEZA;
  const conf = confianzaDe(cab);
  const desplaz = suavizar(cara.desplaz, cab.triangulos, conf);
  // centros: los puntos fiables de la cara (con lo que se mueven y su sesgo) y los fijos de atrás
  const centros: number[] = [];
  const valores: number[] = [];
  for (let i = 0; i < PUNTOS_CARA; i++) {
    if (conf[i] < 1) continue;
    // dos centros casi en el mismo sitio con movimientos distintos (los labios por dentro, con la boca cerrada) harían saltar la malla:
    // se queda el primero
    let cerca = false;
    for (let j = 0; j < centros.length && !cerca; j += 3)
      cerca = Math.hypot(cab.anclas[i * 3] - centros[j], cab.anclas[i * 3 + 1] - centros[j + 1], cab.anclas[i * 3 + 2] - centros[j + 2]) < 0.012;
    if (cerca) continue;
    centros.push(cab.anclas[i * 3], cab.anclas[i * 3 + 1], cab.anclas[i * 3 + 2]);
    valores.push(
      desplaz[i * 3], desplaz[i * 3 + 1], desplaz[i * 3 + 2],
      cab.anclas[i * 3] - cab.xCabeza[i * 3], cab.anclas[i * 3 + 1] - cab.xCabeza[i * 3 + 1], cab.anclas[i * 3 + 2] - cab.xCabeza[i * 3 + 2],
    );
  }
  const fijos = quietos(pos, centros);
  for (let i = 0; i < fijos.length; i += 3) {
    centros.push(fijos[i], fijos[i + 1], fijos[i + 2]);
    valores.push(0, 0, 0, 0, 0, 0);
  }
  await ceder();
  // un poco de suavizado: los puntos de MediaPipe tiemblan un par de milímetros y la piel no hace escalones
  const rbf: Rbf | null = ajustarRbf(new Float64Array(centros), new Float64Array(valores), 6, 0.01, 0.14);
  if (!rbf) throw new Error('No se pudo ajustar la deformación');
  const nv = pos.length / 3;
  const campo = new Float32Array(nv * 6);
  await evaluarMuchos(rbf, pos, campo, ceder);
  const def = new Float32Array(nv * 3);
  const q = new Float32Array(nv * 3);
  for (let j = 0; j < nv; j++)
    for (let k = 0; k < 3; k++) {
      def[j * 3 + k] = pos[j * 3 + k] + campo[j * 6 + k];
      q[j * 3 + k] = def[j * 3 + k] - campo[j * 6 + 3 + k];
    }
  const nor = normalesMalla(def, indices);
  await ceder();
  const p = piel(q, nor, cara);
  const tmp = new Float64Array(6);
  return {
    pos: def,
    nor,
    ...p,
    deformar(x, y, z) {
      evaluarRbf(rbf, x, y, z, tmp);
      return [x + tmp[0], y + tmp[1], z + tmp[2]];
    },
  };
}
