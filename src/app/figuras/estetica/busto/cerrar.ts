import type { Busto } from './tipos';

// Los ojos cerrados: a veces el ojo de la foto sale mal (mira raro, el iris no casa) y es mejor enseñar la cara con los ojos cerrados. No se pintan
// encima: el párpado de arriba de la propia malla baja hasta casi el de abajo, con su piel y su raya de pestañas, y el de abajo sube un poco; las
// pestañas bajan con él y miran hacia abajo.
// La piel no tiene hueco en los ojos: sigue por detrás del globo, en un bolsillo. Lo que se ve del ojo es lo que, mirando de frente, el globo tapa;
// así que se mira la cara de frente (cuadritos de menos de un milímetro) y donde la piel más de delante queda detrás del globo, ahí está la abertura.

/** Lo que cambia con los ojos cerrados: la piel (posiciones y normales) y los pelos (sus curvas); null si no se encuentra la abertura de los ojos. */
export interface OjosCerrados {
  pos: Float32Array;
  nor: Float32Array;
  curva: Float32Array;
}

const suave = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Dónde se juntan los párpados (de 0, el canto de abajo, a 1, el de arriba): algo más cerca del de abajo, como al cerrar los ojos de verdad. */
export const JUNTA = 0.24;

/** La abertura de un ojo vista de frente, con x e y respecto a su centro: de qué x a qué x va y por dónde pasan los dos cantos. */
interface Abertura {
  min: number;
  max: number;
  arriba: (x: number) => number;
  abajo: (x: number) => number;
  /** la profundidad de la piel de más delante en (x, y), o −∞ donde no hay */
  delante: (x: number, y: number) => number;
}

/** Busca la abertura de un ojo: dónde la piel de delante queda detrás del globo. */
function abertura(b: Pick<Busto, 'pos' | 'idx'>, c: ArrayLike<number>, R: number): Abertura | null {
  const L = 1.8 * R, paso = 0.05 * R, N = Math.ceil((2 * L) / paso);
  const z = new Float32Array(N * N).fill(-Infinity);
  const P = b.pos;
  // la piel de delante: los triángulos de alrededor, de frente, quedándose con lo más cercano
  for (let t = 0; t < b.idx.length; t += 3) {
    const i = b.idx[t] * 3, j = b.idx[t + 1] * 3, k = b.idx[t + 2] * 3;
    const xs = [P[i] - c[0], P[j] - c[0], P[k] - c[0]], ys = [P[i + 1] - c[1], P[j + 1] - c[1], P[k + 1] - c[1]], zs = [P[i + 2], P[j + 2], P[k + 2]];
    if (Math.max(...xs) < -L || Math.min(...xs) > L || Math.max(...ys) < -L || Math.min(...ys) > L || Math.max(...zs) < c[2] - R) continue;
    const den = (ys[1] - ys[2]) * (xs[0] - xs[2]) + (xs[2] - xs[1]) * (ys[0] - ys[2]);
    if (Math.abs(den) < 1e-12) continue;
    const c0 = Math.max(0, Math.floor((Math.min(...xs) + L) / paso)), c1 = Math.min(N - 1, Math.ceil((Math.max(...xs) + L) / paso));
    const f0 = Math.max(0, Math.floor((Math.min(...ys) + L) / paso)), f1 = Math.min(N - 1, Math.ceil((Math.max(...ys) + L) / paso));
    for (let f = f0; f <= f1; f++)
      for (let q = c0; q <= c1; q++) {
        const x = -L + (q + 0.5) * paso, y = -L + (f + 0.5) * paso;
        const a = ((ys[1] - ys[2]) * (x - xs[2]) + (xs[2] - xs[1]) * (y - ys[2])) / den;
        const e = ((ys[2] - ys[0]) * (x - xs[2]) + (xs[0] - xs[2]) * (y - ys[2])) / den;
        if (a < -1e-4 || e < -1e-4 || a + e > 1 + 1e-4) continue;
        const zz = a * zs[0] + e * zs[1] + (1 - a - e) * zs[2];
        if (zz > z[f * N + q]) z[f * N + q] = zz;
      }
  }
  const delante = (x: number, y: number): number => {
    const q = Math.floor((x + L) / paso), f = Math.floor((y + L) / paso);
    return q < 0 || f < 0 || q >= N || f >= N ? -Infinity : z[f * N + q];
  };
  // por columnas: dónde el globo queda por delante de la piel
  const arr: number[] = [], abj: number[] = [], xs: number[] = [];
  for (let q = 0; q < N; q++) {
    const x = -L + (q + 0.5) * paso;
    let top = -Infinity, bot = Infinity;
    for (let f = 0; f < N; f++) {
      const y = -L + (f + 0.5) * paso, r2 = x * x + y * y;
      if (r2 >= R * R) continue;
      const globo = c[2] + Math.sqrt(R * R - r2), piel = z[f * N + q];
      if (piel !== -Infinity && piel > globo - 0.0006) continue;
      top = Math.max(top, y);
      bot = Math.min(bot, y);
    }
    // una columna con dos o tres cuadritos sueltos es ruido; una abertura de ojo mide al menos unos milímetros
    if (top - bot >= 2 * paso) {
      xs.push(x);
      arr.push(top + paso / 2);
      abj.push(bot - paso / 2);
    }
  }
  if (xs.length < 8 || xs[xs.length - 1] - xs[0] < 0.8 * R) return null;
  // un poco suave: va a cuadritos
  const alisa = (l: number[]): number[] => l.map((a, i) => (l[Math.max(0, i - 1)] + 2 * a + l[Math.min(l.length - 1, i + 1)]) / 4);
  const A = alisa(arr), B = alisa(abj);
  const en = (l: number[]) => (x: number): number => {
    if (x <= xs[0]) return l[0];
    if (x >= xs[xs.length - 1]) return l[l.length - 1];
    const f = (x - xs[0]) / paso, i = Math.min(l.length - 2, Math.floor(f));
    return l[i] + (l[i + 1] - l[i]) * Math.min(1, f - i);
  };
  return { min: xs[0], max: xs[xs.length - 1], arriba: en(A), abajo: en(B), delante };
}

export function cerrarOjos(b: Pick<Busto, 'pos' | 'nor' | 'idx' | 'ojos' | 'mechones'>): OjosCerrados | null {
  const nv = b.pos.length / 3;
  const huecos = b.ojos.map((o) => abertura(b, o.centro, o.radio));
  if (!huecos.some(Boolean)) return null;

  // a dónde va un punto de la piel de alrededor del ojo k, mirando de frente (y cuánto se ha movido: 0–1). Solo la capa de delante: el bolsillo de
  // detrás se queda donde está, escondido
  const llevar = (k: number, p: ArrayLike<number>, sal: number[]): number => {
    const h = huecos[k], o = b.ojos[k];
    sal[0] = p[0];
    sal[1] = p[1];
    sal[2] = p[2];
    if (!h) return 0;
    const R = o.radio, x = p[0] - o.centro[0], y = p[1] - o.centro[1];
    if (Math.abs(x) > 1.7 * R || Math.abs(y) > 1.7 * R || p[2] < o.centro[2] - 0.2 * R) return 0;
    if (p[2] < h.delante(x, y) - 0.008) return 0;
    const ar = h.arriba(x), ab = h.abajo(x), alto = Math.max(0, ar - ab), junta = ab + JUNTA * alto;
    // fuera de las comisuras se apaga enseguida
    const porLado = suave(h.min - 0.22 * R, h.min + 0.04 * R, x) * suave(h.max + 0.22 * R, h.max - 0.04 * R, x);
    if (porLado <= 0) return 0;
    let ny = y, w = 0;
    if (y >= ar) {
      // el de arriba: el canto baja del todo y lo de encima se estira hasta el pliegue (nunca se dobla: el tramo es más largo que la bajada)
      w = 1 - suave(0, 1.25 * alto + 0.12 * R, y - ar);
      ny = y - w * porLado * (ar - junta);
    } else if (y <= ab) {
      w = 1 - suave(0, 0.8 * alto + 0.1 * R, ab - y);
      ny = y + w * porLado * (junta - ab);
    } else {
      // lo que se veía del ojo (la piel de detrás del globo) se recoge en la raya
      w = 1;
      ny = junta + (y - junta) * (1 - porLado);
    }
    const peso = w * porLado;
    if (peso < 1e-3) return 0;
    // el párpado cerrado pasa por encima del globo y de la córnea, que abomba en el centro
    const r2 = (x * x + ny * ny) / (R * R);
    const encima = r2 < 1.2 ? o.centro[2] + R * Math.sqrt(Math.max(0, 1.15 - r2)) + 0.12 * R * suave(0.45, 0, r2) : -Infinity;
    sal[1] = o.centro[1] + ny;
    sal[2] = Math.max(p[2], p[2] + (encima - p[2]) * peso);
    return peso;
  };

  const pos = Float32Array.from(b.pos);
  const movido = new Uint8Array(nv);
  const q = [0, 0, 0];
  for (let v = 0; v < nv; v++)
    for (let k = 0; k < b.ojos.length; k++) {
      if (!llevar(k, b.pos.subarray(v * 3, v * 3 + 3), q)) continue;
      pos[v * 3 + 1] = q[1];
      pos[v * 3 + 2] = q[2];
      movido[v] = 1;
      break;
    }

  // las normales de lo que se ha movido, con la malla cosida por la posición (si no, cada costura de la imagen saldría con un filo)
  const id = new Int32Array(nv), visto = new Map<string, number>();
  for (let v = 0; v < nv; v++) {
    const k = `${Math.round(b.pos[v * 3] * 2e5)},${Math.round(b.pos[v * 3 + 1] * 2e5)},${Math.round(b.pos[v * 3 + 2] * 2e5)}`;
    let i = visto.get(k);
    if (i === undefined) visto.set(k, (i = v));
    id[v] = i;
  }
  const nor = Float32Array.from(b.nor);
  const acum = new Float32Array(nv * 3);
  for (let t = 0; t < b.idx.length; t += 3) {
    const [i, j, k] = [b.idx[t], b.idx[t + 1], b.idx[t + 2]];
    if (!movido[i] && !movido[j] && !movido[k]) continue;
    const ux = pos[j * 3] - pos[i * 3], uy = pos[j * 3 + 1] - pos[i * 3 + 1], uz = pos[j * 3 + 2] - pos[i * 3 + 2];
    const wx = pos[k * 3] - pos[i * 3], wy = pos[k * 3 + 1] - pos[i * 3 + 1], wz = pos[k * 3 + 2] - pos[i * 3 + 2];
    const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
    for (const x of [i, j, k]) for (let e = 0; e < 3; e++) acum[id[x] * 3 + e] += n[e];
  }
  for (let v = 0; v < nv; v++) {
    if (!movido[v]) continue;
    const a = acum.subarray(id[v] * 3, id[v] * 3 + 3), l = Math.hypot(a[0], a[1], a[2]);
    if (l > 0) for (let e = 0; e < 3; e++) nor[v * 3 + e] = a[e] / l;
  }

  // las pestañas: las que nacen en el canto de arriba bajan con él y se vuelven hacia abajo; las cejas, más arriba, se quedan donde están
  const m = b.mechones, curva = Float32Array.from(m.curva);
  const raiz = [0, 0, 0];
  for (let i = 0; i < m.n; i++) {
    const o9 = i * 9;
    for (let k = 0; k < b.ojos.length; k++) {
      const o = b.ojos[k], h = huecos[k], R = o.radio;
      if (!h) continue;
      const x = m.curva[o9] - o.centro[0], y = m.curva[o9 + 1] - o.centro[1];
      if (x < h.min - 0.1 * R || x > h.max + 0.1 * R || Math.abs(y - h.arriba(x)) > 0.16 * R || m.curva[o9 + 2] < o.centro[2]) continue;
      if (llevar(k, m.curva.subarray(o9, o9 + 3), raiz) < 0.3) continue;
      for (let p = 0; p < 3; p++) {
        const dx = m.curva[o9 + p * 3] - m.curva[o9], dy = m.curva[o9 + p * 3 + 1] - m.curva[o9 + 1], dz = m.curva[o9 + p * 3 + 2] - m.curva[o9 + 2];
        curva[o9 + p * 3] = raiz[0] + dx;
        curva[o9 + p * 3 + 1] = raiz[1] - Math.abs(dy) * 0.7 - 0.25 * Math.hypot(dx, dz) * (p / 2);
        curva[o9 + p * 3 + 2] = raiz[2] + dz * 0.8;
      }
      break;
    }
  }
  return { pos, nor, curva };
}
