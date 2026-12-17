import type * as THREE from 'three';
import { biseccion, campo, contorno, fronteras, type Fronteras } from '../fronteras';
import { zonaDe } from '../zonas-malla';
import { ZONAS_IDS, type ZonaId } from '../zonas-ids';
import { Cercano, leerEn } from './cercano';

// Una piel que se puede tocar, teñir por zonas y marcar: la escultura de porcelana o el busto de un paciente. Las zonas se deciden siempre con el
// sitio que tiene cada vértice en la porcelana (`can`), aunque se pinte en otro lado (`pos`): así las mismas reglas, las mismas fronteras exactas y
// las mismas marcas guardadas valen para cualquier cara.

type Tres = typeof import('three');
export type P3 = [number, number, number];

const indice = new Map<ZonaId, number>(ZONAS_IDS.map((id, i) => [id, i]));

/** la zona (su número, o −1) de un punto de la porcelana */
export const zonaEn = (x: number, y: number, z: number, nx: number, ny: number, nz: number): number => {
  const id = zonaDe(x, y, z, nx, ny, nz);
  return id ? indice.get(id)! : -1;
};

export interface Superficie {
  nv: number;
  indices: ArrayLike<number>;
  can: Float32Array;
  canN: Float32Array;
  pos: Float32Array;
  nor: Float32Array;
  zonas: Float32Array;
  front: Fronteras;
  attrs: Record<'sel' | 'hover' | 'peso' | 'fuerza' | 'plan' | 'planCol', THREE.BufferAttribute>;
  /** el campo con signo de una zona sola (se guarda) */
  campoDe(z: number): Float32Array;
  /** el contorno de un conjunto de zonas, sobre la piel que se ve */
  linea(dentro: (e: number) => boolean): Float32Array;
  /** un punto de la porcelana (y su normal), donde se ve */
  verP(p: P3): P3;
  verN(p: P3, n: P3): P3;
  /** lo contrario: el sitio en la porcelana de un punto tocado en el triángulo (a, b, c) con esos pesos */
  aPorcelana(t: { a: number; b: number; c: number }, bar: { x: number; y: number; z: number }): { pos: P3; nor: P3 };
}

const SEPARA = 0.0025; // las líneas, un pelo por fuera de la piel para que no parpadeen

/** Prepara una geometría: calcula sus zonas y fronteras y le pone los atributos que tiñe el sombreador. */
export function hacerSuperficie(
  T: Tres, geo: THREE.BufferGeometry, indices: ArrayLike<number>, pos: Float32Array, nor: Float32Array, can: Float32Array = pos, canN: Float32Array = nor,
): Superficie {
  const nv = pos.length / 3;
  const zonas = new Float32Array(nv);
  for (let i = 0; i < nv; i++) zonas[i] = zonaEn(can[i * 3], can[i * 3 + 1], can[i * 3 + 2], canN[i * 3], canN[i * 3 + 1], canN[i * 3 + 2]);
  const front = fronteras(indices, zonas, nv, (a, b) =>
    biseccion((t) => {
      const q = (k: number): number => can[a * 3 + k] + (can[b * 3 + k] - can[a * 3 + k]) * t;
      const m = (k: number): number => canN[a * 3 + k] + (canN[b * 3 + k] - canN[a * 3 + k]) * t;
      return zonaEn(q(0), q(1), q(2), m(0), m(1), m(2)) === zonas[a];
    }, 10),
  );
  const uno = (k: number, v: number): THREE.BufferAttribute => {
    const a = new T.BufferAttribute(new Float32Array(nv * k).fill(v), k);
    a.setUsage(T.DynamicDrawUsage);
    return a;
  };
  const attrs = { sel: uno(1, -1), hover: uno(1, -1), peso: uno(1, -1), fuerza: uno(1, 0), plan: uno(1, -1), planCol: uno(3, 0) };
  geo.setAttribute('aSel', attrs.sel);
  geo.setAttribute('aHover', attrs.hover);
  geo.setAttribute('aPeso', attrs.peso);
  geo.setAttribute('aFuerza', attrs.fuerza);
  geo.setAttribute('aPlan', attrs.plan);
  geo.setAttribute('aPlanCol', attrs.planCol);
  const campos = new Map<number, Float32Array>();
  const misma = can === pos;
  let busca: Cercano | null = null;
  const toque = (p: P3) => (busca ??= new Cercano(can, indices)).buscar(...p);
  return {
    nv, indices, can, canN, pos, nor, zonas, front, attrs,
    campoDe(z) {
      let d = campos.get(z);
      if (!d) campos.set(z, (d = campo(front, zonas, (e) => e === z, pos)));
      return d;
    },
    linea: (dentro) => contorno(front, indices, zonas, dentro, pos, nor, SEPARA),
    verP(p) {
      if (misma) return p;
      const q = toque(p);
      return q ? (leerEn(q, indices, pos) as P3) : p;
    },
    verN(p, n) {
      if (misma) return n;
      const q = toque(p);
      if (!q) return n;
      const m = leerEn(q, indices, nor);
      const l = Math.hypot(...m) || 1;
      return m.map((x) => x / l) as P3;
    },
    aPorcelana({ a, b, c }, w) {
      const lee = (d: Float32Array): P3 => [0, 1, 2].map((k) => w.x * d[a * 3 + k] + w.y * d[b * 3 + k] + w.z * d[c * 3 + k]) as P3;
      const n = lee(canN);
      const l = Math.hypot(...n) || 1;
      return { pos: lee(can), nor: n.map((x) => x / l) as P3 };
    },
  };
}
