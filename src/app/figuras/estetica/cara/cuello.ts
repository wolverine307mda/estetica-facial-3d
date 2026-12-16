import type { Vista } from './reconstruir';

// Hasta dónde llega la piel por debajo de la cara. El contorno de MediaPipe se acaba en la mandíbula: la papada y el cuello se quedaban de
// porcelana. Desde cada punto de la mandíbula se baja por la foto, pasando la barba, mientras lo que se ve sea piel; al llegar a la ropa, se
// para.

export interface Pixeles {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/** la mandíbula, de un ángulo al otro por la barbilla, en el orden de OVALO */
export const MANDIBULA = [361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132];
/** puntos de piel limpia, sin barba: pómulos y frente */
const PIEL = [50, 280, 117, 346, 118, 347, 151, 108, 337];
/** en veces el alto de la cara: lo que se puede bajar, y cuánto sin ver piel (la barba) */
const BAJADA = 0.62;
const BARBA = 0.2;
const PASO = 0.012;

/** El borde de fuera de una mancha, punto a punto (vecindad de Moore), empezando por arriba y con la mancha a la derecha. */
export function bordeDe(dentro: (x: number, y: number) => boolean, W: number, H: number): [number, number][] {
  const on = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && dentro(x, y);
  let s = 0;
  while (s < W * H && !on(s % W, Math.floor(s / W))) s++;
  if (s === W * H) return [];
  const V = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const sx = s % W, sy = Math.floor(s / W);
  const r: [number, number][] = [];
  let x = sx, y = sy, dir = 0;
  for (let n = 0; n < 16 * (W + H); n++) {
    r.push([x, y]);
    let sigue = false;
    for (let q = 0; q < 8 && !sigue; q++) {
      const e = (dir + 5 + q) % 8; // desde la pared que se traía
      if (!on(x + V[e][0], y + V[e][1])) continue;
      x += V[e][0];
      y += V[e][1];
      dir = e;
      sigue = true;
    }
    if (!sigue || (x === sx && y === sy)) break;
  }
  return r;
}

/** el color sin la luz: la parte de rojo y la de azul */
const tono = (c: readonly number[]): [number, number] => {
  const s = c[0] + c[1] + c[2] + 1;
  return [c[0] / s, c[2] / s];
};

/**
 * El contorno de la piel en la foto (x, y seguidos): la mancha de la malla de MediaPipe (de lado, con la nariz fuera del óvalo) más lo que
 * baja por el cuello.
 */
export function contornoPiel(v: Pick<Vista, 'uv'>, foto: Pixeles | null | undefined, triangulos: ArrayLike<number>): number[] {
  const bajo = bajarPorCuello(v, foto);
  const P = (i: number): number[] => [v.uv[i * 2], v.uv[i * 2 + 1]];
  const B = (j: number): number[] => [bajo[j * 2], bajo[j * 2 + 1]];
  const tris = Array.from({ length: triangulos.length / 3 }, (_, t) => [P(triangulos[t * 3]), P(triangulos[t * 3 + 1]), P(triangulos[t * 3 + 2])]);
  for (let j = 1; j < MANDIBULA.length; j++) {
    const a = P(MANDIBULA[j - 1]), b = P(MANDIBULA[j]);
    tris.push([a, b, B(j)], [a, B(j), B(j - 1)]);
  }
  // se juntan todos en una rejilla y se sigue el borde de la mancha
  const ps = tris.flat();
  const x0 = Math.min(...ps.map((p) => p[0])), y0 = Math.min(...ps.map((p) => p[1]));
  const k = 120 / Math.max(Math.max(...ps.map((p) => p[0])) - x0, Math.max(...ps.map((p) => p[1])) - y0, 1);
  const G = 124;
  const mancha = new Uint8Array(G * G);
  for (const t of tris) {
    const [a, b, c] = t.map((p) => [(p[0] - x0) * k + 2, (p[1] - y0) * k + 2]);
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) || 1e-9;
    for (let y = Math.floor(Math.min(a[1], b[1], c[1])); y <= Math.max(a[1], b[1], c[1]); y++)
      for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x <= Math.max(a[0], b[0], c[0]); x++) {
        const w0 = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / area;
        const w1 = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / area;
        if (w0 >= -0.05 && w1 >= -0.05 && w0 + w1 <= 1.05) mancha[y * G + x] = 1;
      }
  }
  return bordeDe((x, y) => mancha[y * G + x] > 0, G, G)
    .filter((_, i) => i % 3 === 0)
    .flatMap(([x, y]) => [(x - 2) / k + x0, (y - 2) / k + y0]);
}

/** por cada punto de MANDIBULA, hasta dónde baja la piel (x, y en la foto, seguidos) */
export function bajarPorCuello(v: Pick<Vista, 'uv'>, foto: Pixeles | null | undefined): number[] {
  const P = (i: number): [number, number] => [v.uv[i * 2], v.uv[i * 2 + 1]];
  const [fx, fy] = P(10);
  const [bx, by] = P(152);
  const alto = Math.hypot(bx - fx, by - fy) || 1;
  const abajo = [(bx - fx) / alto, (by - fy) / alto];
  const mancha = (x: number, y: number): [number, number, number] | null => {
    const r = Math.max(1, Math.round(alto * 0.008));
    const c: [number, number, number] = [0, 0, 0];
    let n = 0;
    if (!foto) return null;
    for (const dy of [-r, 0, r])
      for (const dx of [-r, 0, r]) {
        const a = Math.round(x + dx), b = Math.round(y + dy);
        if (a < 0 || b < 0 || a >= foto.width || b >= foto.height) return null;
        const o = (b * foto.width + a) * 4;
        n++;
        for (let k = 0; k < 3; k++) c[k] += foto.data[o + k];
      }
    return [c[0] / n, c[1] / n, c[2] / n];
  };
  const limpias = PIEL.map((i) => mancha(...P(i))).filter((c) => c !== null);
  const mediana = (xs: number[]): number => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const ref = [mediana(limpias.map((c) => tono(c)[0])), mediana(limpias.map((c) => tono(c)[1]))];
  const luz = mediana(limpias.map((c) => c[0] + c[1] + c[2]));
  const esPiel = (c: readonly number[]): boolean => {
    const t = tono(c);
    const l = (c[0] + c[1] + c[2]) / luz;
    return Math.abs(t[0] - ref[0]) < 0.065 && Math.abs(t[1] - ref[1]) < 0.06 && l > 0.28 && l < 1.45;
  };
  const largo = MANDIBULA.map((i) => {
    if (!limpias.length) return 0.02;
    const [x, y] = P(i);
    let fin = 0.04;
    for (let d = 0; d < BAJADA; d += PASO) {
      const c = mancha(x + abajo[0] * d * alto, y + abajo[1] * d * alto);
      if (!c) break;
      if (esPiel(c)) fin = d;
      else if (d - fin > (d < BARBA * 1.5 ? BARBA : 0.03)) break; // cerca de la mandíbula se salta la barba; más abajo, lo que no es piel es ropa
    }
    return fin;
  });
  // sin picos: cada uno, como mucho un poco más que sus vecinos
  const liso = largo.map((_, i) => Math.min(...[-1, 0, 1].map((k) => (largo[i + k] ?? largo[i]) + 0.06 * Math.abs(k))));
  return MANDIBULA.flatMap((i, j) => {
    const [x, y] = P(i);
    return [x + abajo[0] * liso[j] * alto, y + abajo[1] * liso[j] * alto];
  });
}
