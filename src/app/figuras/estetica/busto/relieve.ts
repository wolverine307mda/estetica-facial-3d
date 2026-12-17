import { centro, escalar, type Camara } from './camara';
import { cholesky } from './lineal';
import { normales, pintar, seVen } from './raster';

// El relieve propio de esta persona: lo que el modelo estadístico no sabe (la forma exacta de la nariz, los párpados, las arrugas, la barba).
//
// De cada foto, una red saca hacia dónde mira cada punto de la piel (un mapa de normales). Las normales dicen muy bien lo fino y muy mal lo
// grande —un error de 5° a lo largo de la cara entera son centímetros—, así que cada cosa pone lo suyo: lo grande, la forma ya ajustada; lo
// fino, las normales (Nehab y otros, «Efficiently combining positions and normals», 2005). Cada punto se mueve solo hacia fuera o hacia
// dentro, por su normal de partida: así no resbala y las zonas, los ojos y la textura siguen en su sitio.

export interface MapaNormales {
  ancho: number;
  alto: number;
  /** x, y, z por píxel en el marco de la cámara (x a la derecha, y hacia abajo, z hacia delante): lo que mira a la cámara tiene z < 0 */
  n: Float32Array;
  /** 0–1 por píxel: cuánto vale (fuera de la persona, 0) */
  vale: Float32Array;
}

export interface Medidas {
  /** por vértice, la normal medida en el marco de la cabeza (sin medir: la que ya tenía) */
  n: Float32Array;
  /** por vértice, 0–1: cuánto fiarse */
  peso: Float32Array;
}

/** lee un mapa de 3 canales en un punto cualquiera (bilineal), junto con su validez; devuelve la validez */
function leer(m: MapaNormales, x: number, y: number, s: Float64Array): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 >= m.ancho - 1 || y0 >= m.alto - 1) return 0;
  const fx = x - x0, fy = y - y0;
  const i = y0 * m.ancho + x0, j = i + m.ancho;
  const a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
  const { n } = m;
  s[0] = a * n[i * 3] + b * n[i * 3 + 3] + c * n[j * 3] + d * n[j * 3 + 3];
  s[1] = a * n[i * 3 + 1] + b * n[i * 3 + 4] + c * n[j * 3 + 1] + d * n[j * 3 + 4];
  s[2] = a * n[i * 3 + 2] + b * n[i * 3 + 5] + c * n[j * 3 + 2] + d * n[j * 3 + 5];
  return Math.min(m.vale[i], m.vale[i + 1], m.vale[j], m.vale[j + 1]);
}

/** Lo que hay que corregir a un mapa: un giro fijo (tres ángulos pequeños) y cuánto gira de más hacia los bordes de la foto. */
export type Sesgo = [number, number, number, number];

/**
 * La red no sabe la focal ni dónde estaba el centro de la foto, y se equivoca siempre igual: ve la cara como desde más lejos (hacia los bordes sus
 * normales se quedan cortas, en proporción al ángulo del rayo) y algo girada. Medido con una cabeza escaneada: 10° de error medio tal cual y 6°
 * corregido. Aquí se buscan los cuatro números con los que mejor casa con la forma ya ajustada, sin alejarse mucho de lo habitual (`de`).
 */
export function sesgoDelMapa(c: Camara, m: MapaNormales, pos: ArrayLike<number>, nor: ArrayLike<number>, peso: ArrayLike<number>, de: Sesgo): Sesgo {
  const { R } = c;
  let w: Sesgo = [...de];
  const s = new Float64Array(3);
  let total = 0;
  for (let v = 0; v < peso.length; v++) if (peso[v] >= 0.2) total += peso[v];
  if (!total) return w;
  const freno = [1 / 0.06 ** 2, 1 / 0.06 ** 2, 1 / 0.06 ** 2, 1 / 0.15 ** 2].map((x) => x * 1e-3 * total); // lo habitual: ±3,5° y ±0,15
  for (let it = 0; it < 8; it++) {
    const A = new Float64Array(16), b = new Float64Array(4);
    for (let q = 0; q < 4; q++) {
      A[q * 5] += freno[q];
      b[q] += freno[q] * (de[q] - w[q]);
    }
    for (let v = 0; v < peso.length; v++) {
      if (peso[v] < 0.2) continue;
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      const d = R[6] * x + R[7] * y + R[8] * z + c.t[2];
      const a = (R[0] * x + R[1] * y + R[2] * z + c.t[0]) / d, e = (R[3] * x + R[4] * y + R[5] * z + c.t[1]) / d;
      const k = leer(m, c.f * a + c.u0, c.f * e + c.v0, s);
      if (k < 0.5) continue;
      const G = rodrigues([w[0] - e * w[3], w[1] + a * w[3], w[2]]);
      const mx = G[0] * s[0] + G[1] * s[1] + G[2] * s[2], my = G[3] * s[0] + G[4] * s[1] + G[5] * s[2], mz = G[6] * s[0] + G[7] * s[1] + G[8] * s[2];
      const X = nor[v * 3], Y = nor[v * 3 + 1], Z = nor[v * 3 + 2];
      const r = [R[0] * X + R[1] * Y + R[2] * Z - mx, R[3] * X + R[4] * Y + R[5] * Z - my, R[6] * X + R[7] * Y + R[8] * Z - mz];
      const p = (peso[v] * k) / (1 + (r[0] * r[0] + r[1] * r[1] + r[2] * r[2]) / 0.04) ** 2;
      // w × m = J·w; el cuarto es el giro alrededor del eje perpendicular al rayo, (−e, a, 0)
      const J = [0, mz, -my, a * mz, -mz, 0, mx, e * mz, my, -mx, 0, -e * my - a * mx];
      for (let q = 0; q < 3; q++)
        for (let i = 0; i < 4; i++) {
          b[i] += p * J[q * 4 + i] * r[q];
          for (let j = 0; j < 4; j++) A[i * 4 + j] += p * J[q * 4 + i] * J[q * 4 + j];
        }
    }
    const t = cholesky(A, b, 4);
    if (!t) break;
    w = w.map((x, q) => x + t[q]) as Sesgo;
    if (Math.hypot(...t) < 1e-5) break;
  }
  return w;
}

function rodrigues(w: number[]): number[] {
  const a = Math.hypot(...w), s = a < 1e-9 ? 1 : Math.sin(a) / a, c = a < 1e-9 ? 0.5 : (1 - Math.cos(a)) / (a * a);
  const [x, y, z] = w;
  return [
    1 - c * (y * y + z * z), c * x * y - s * z, c * x * z + s * y,
    c * x * y + s * z, 1 - c * (x * x + z * z), c * y * z - s * x,
    c * x * z - s * y, c * y * z + s * x, 1 - c * (x * x + y * y),
  ];
}

/** El mapa ya corregido (uno nuevo: el original se guarda para volver a medir el sesgo cuando la forma mejore). */
export function corregirMapa(c: Camara, m: MapaNormales, w: Sesgo): MapaNormales {
  const n = new Float32Array(m.n.length);
  for (let y = 0, i = 0; y < m.alto; y++)
    for (let x = 0; x < m.ancho; x++, i += 3) {
      const a = (x - c.u0) / c.f, e = (y - c.v0) / c.f;
      const G = rodrigues([w[0] - e * w[3], w[1] + a * w[3], w[2]]);
      for (let q = 0; q < 3; q++) n[i + q] = G[q * 3] * m.n[i] + G[q * 3 + 1] * m.n[i + 1] + G[q * 3 + 2] * m.n[i + 2];
    }
  return { ...m, n };
}

export interface VistaRelieve {
  camara: Camara;
  mapa: MapaNormales;
  /** cuánto vale esta foto (0–1) */
  calidad?: number;
}

/** Cuánto ve una cámara cada vértice (0–1): que no lo tape nada, que la mire y que no esté pegado al borde de la silueta. */
export function pesoDeVista(c: Camara, pos: ArrayLike<number>, nor: ArrayLike<number>, idx: ArrayLike<number>, margen = 0.02): Float32Array {
  const k = Math.min(1, 700 / Math.max(c.ancho, c.alto));
  const ve = seVen(pintar(escalar(c, k), pos, idx), margen);
  const C = centro(c);
  for (let v = 0; v < ve.length; v++) {
    if (!ve[v]) continue;
    const x = C[0] - pos[v * 3], y = C[1] - pos[v * 3 + 1], z = C[2] - pos[v * 3 + 2];
    const mira = (x * nor[v * 3] + y * nor[v * 3 + 1] + z * nor[v * 3 + 2]) / Math.hypot(x, y, z);
    ve[v] *= Math.max(0, Math.min(1, (mira - 0.12) / 0.4));
  }
  return ve;
}

/** Lo que dicen todas las fotos de cada vértice, en el marco de la cabeza. Manda la que lo ve mejor; las demás, solo si lo ven casi igual de bien. */
export function medir(vistas: VistaRelieve[], pos: ArrayLike<number>, nor: ArrayLike<number>, idx: ArrayLike<number>): Medidas {
  const nv = pos.length / 3;
  const n = new Float32Array(nv * 3), peso = new Float32Array(nv), suma = new Float32Array(nv);
  const s = new Float64Array(3);
  for (const v of vistas) {
    const c = v.camara, { R } = c;
    const ve = pesoDeVista(c, pos, nor, idx);
    for (let i = 0; i < nv; i++) {
      if (ve[i] < 0.02) continue;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      const d = R[6] * x + R[7] * y + R[8] * z + c.t[2];
      const k = leer(v.mapa, (c.f * (R[0] * x + R[1] * y + R[2] * z + c.t[0])) / d + c.u0, (c.f * (R[3] * x + R[4] * y + R[5] * z + c.t[1])) / d + c.v0, s);
      const p = ve[i] * k * (v.calidad ?? 1);
      if (p <= 0.01) continue;
      const w = p ** 4; // afilado: mezclar dos vistas que no casan al milímetro borra el detalle
      n[i * 3] += w * (R[0] * s[0] + R[3] * s[1] + R[6] * s[2]);
      n[i * 3 + 1] += w * (R[1] * s[0] + R[4] * s[1] + R[7] * s[2]);
      n[i * 3 + 2] += w * (R[2] * s[0] + R[5] * s[1] + R[8] * s[2]);
      suma[i] += w;
      peso[i] = Math.max(peso[i], p);
    }
  }
  for (let i = 0; i < nv; i++) {
    const l = Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
    if (suma[i] <= 0 || l < 0.3 * suma[i]) {
      // sin medir, o cada foto dice una cosa
      peso[i] = 0;
      n[i * 3] = nor[i * 3];
      n[i * 3 + 1] = nor[i * 3 + 1];
      n[i * 3 + 2] = nor[i * 3 + 2];
      continue;
    }
    for (let q = 0; q < 3; q++) n[i * 3 + q] /= l;
  }
  return { n, peso };
}

export interface OpcionesAlturas {
  /** por vértice: cuánto tira de él su sitio de partida (en 1/unidad², por arista); más alto, menos se mueve */
  ancla: ArrayLike<number>;
  /** por vértice, altura de partida a la que tira el ancla (si no, 0) */
  hacia?: ArrayLike<number>;
  /** por vértice: cuánto se le pide parecerse a los de al lado (donde no hay medidas) */
  liso: ArrayLike<number>;
  vueltas?: number;
  /** alturas de partida, para ir más rápido */
  desde?: Float64Array;
}

/**
 * Las alturas: cuánto sale o entra cada vértice (D, a lo largo de M) para que cada arista quede perpendicular a la normal medida en sus extremos.
 * Es lineal en D: nₑ·(pᵢ − pⱼ) + Dᵢ nₑ·Mᵢ − Dⱼ nₑ·Mⱼ = 0. Gradiente conjugado sobre las ecuaciones normales.
 */
export function alturas(p: ArrayLike<number>, M: ArrayLike<number>, aristas: ArrayLike<number>, med: Medidas, op: OpcionesAlturas): Float64Array {
  const nv = p.length / 3, ne = aristas.length / 2;
  const ai = new Float64Array(ne), aj = new Float64Array(ne), rr = new Float64Array(ne), ws = new Float64Array(ne);
  const diag = new Float64Array(nv), b = new Float64Array(nv);
  for (let v = 0; v < nv; v++) {
    diag[v] = op.ancla[v];
    b[v] = op.hacia ? op.ancla[v] * op.hacia[v] : 0;
  }
  for (let e = 0; e < ne; e++) {
    const i = aristas[e * 2], j = aristas[e * 2 + 1];
    const ex = p[i * 3] - p[j * 3], ey = p[i * 3 + 1] - p[j * 3 + 1], ez = p[i * 3 + 2] - p[j * 3 + 2];
    const l = Math.hypot(ex, ey, ez) || 1e-6;
    ws[e] = (0.5 * (op.liso[i] + op.liso[j])) / (l * l);
    diag[i] += ws[e];
    diag[j] += ws[e];
    const w = Math.min(med.peso[i], med.peso[j]);
    if (w > 0.02) {
      let nx = med.n[i * 3] + med.n[j * 3], ny = med.n[i * 3 + 1] + med.n[j * 3 + 1], nz = med.n[i * 3 + 2] + med.n[j * 3 + 2];
      const ln = Math.hypot(nx, ny, nz) || 1;
      nx /= ln;
      ny /= ln;
      nz /= ln;
      const k = Math.sqrt(w) / l;
      ai[e] = k * (nx * M[i * 3] + ny * M[i * 3 + 1] + nz * M[i * 3 + 2]);
      aj[e] = k * (nx * M[j * 3] + ny * M[j * 3 + 1] + nz * M[j * 3 + 2]);
      rr[e] = -k * (nx * ex + ny * ey + nz * ez);
      diag[i] += ai[e] * ai[e];
      diag[j] += aj[e] * aj[e];
      b[i] += ai[e] * rr[e];
      b[j] -= aj[e] * rr[e];
    }
  }
  const aplicar = (x: Float64Array, y: Float64Array): void => {
    for (let v = 0; v < nv; v++) y[v] = op.ancla[v] * x[v];
    for (let e = 0; e < ne; e++) {
      const i = aristas[e * 2], j = aristas[e * 2 + 1];
      const s = ai[e] * x[i] - aj[e] * x[j], t = ws[e] * (x[i] - x[j]);
      y[i] += ai[e] * s + t;
      y[j] -= aj[e] * s + t;
    }
  };
  const x = op.desde ? Float64Array.from(op.desde) : new Float64Array(nv);
  const r = new Float64Array(nv), z = new Float64Array(nv), q = new Float64Array(nv);
  aplicar(x, q);
  let rz = 0;
  for (let v = 0; v < nv; v++) {
    r[v] = b[v] - q[v];
    z[v] = r[v] / (diag[v] || 1);
    rz += r[v] * z[v];
  }
  const d = z.slice();
  const meta = rz * 1e-10;
  for (let it = 0; it < (op.vueltas ?? 250) && rz > meta && rz > 1e-30; it++) {
    aplicar(d, q);
    let dq = 0;
    for (let v = 0; v < nv; v++) dq += d[v] * q[v];
    if (!(dq > 0)) break;
    const a = rz / dq;
    let nuevo = 0;
    for (let v = 0; v < nv; v++) {
      x[v] += a * d[v];
      r[v] -= a * q[v];
      z[v] = r[v] / (diag[v] || 1);
      nuevo += r[v] * z[v];
    }
    const be = nuevo / rz;
    rz = nuevo;
    for (let v = 0; v < nv; v++) d[v] = z[v] + be * d[v];
  }
  return x;
}

export interface OpcionesRelieve {
  /** por vértice, 0–1: 0 = no se mueve (párpados, dentro de la boca, base del busto) */
  libre?: ArrayLike<number>;
  /** por vértice, 0–1: 1 = pelo (la forma de partida es el cráneo, no el pelo: se suelta más) */
  pelo?: ArrayLike<number>;
  /** de qué tamaño para abajo mandan las normales (unidades de la cabeza; 0,2 ≈ 3,6 cm) */
  escala?: number;
  /** por vértice, la altura de la que se parte (p. ej. el bulto del pelo) */
  hacia?: ArrayLike<number>;
  vueltas?: number;
}

/** Esculpe la malla con las normales de las fotos. Devuelve las posiciones nuevas, las alturas y las últimas medidas. */
export function esculpir(pos: ArrayLike<number>, idx: ArrayLike<number>, aristas: ArrayLike<number>, vistas: VistaRelieve[], op: OpcionesRelieve = {}): { pos: Float32Array; D: Float64Array; med: Medidas } {
  const nv = pos.length / 3;
  const M = normales(pos, idx);
  const escala = op.escala ?? 0.2;
  const ancla = new Float64Array(nv), liso = new Float64Array(nv);
  let D: Float64Array = op.hacia ? Float64Array.from(op.hacia) : new Float64Array(nv);
  const x = Float32Array.from(pos);
  const mover = (): void => {
    for (let v = 0; v < nv; v++) for (let q = 0; q < 3; q++) x[v * 3 + q] = pos[v * 3 + q] + D[v] * M[v * 3 + q];
  };
  mover();
  let med: Medidas = { n: M, peso: new Float32Array(nv) };
  // el ancla equivale a un filtro: lo más ancho que `escala` lo decide la forma de partida (número de onda de corte k = 2π/escala)
  const k2 = (2 * Math.PI / escala) ** 2;
  for (let it = 0; it < (op.vueltas ?? 4); it++) {
    med = medir(vistas, x, normales(x, idx), idx);
    for (let v = 0; v < nv; v++) {
      const libre = op.libre ? op.libre[v] : 1, pelo = op.pelo ? op.pelo[v] : 0;
      ancla[v] = k2 * (1 - 0.8 * pelo) * (med.peso[v] > 0.02 ? 1 : 0.15) + 1e7 * (1 - libre) ** 2;
      liso[v] = 0.02 + 0.6 * (1 - Math.min(1, med.peso[v] * 4));
    }
    D = alturas(pos, M, aristas, med, { ancla, liso, hacia: op.hacia, desde: D });
    mover();
  }
  return { pos: x, D, med };
}

/** Las aristas de una malla (sin repetir): pares de vértices. */
export function aristasDe(nv: number, idx: ArrayLike<number>): Uint32Array {
  const vistas = new Set<number>();
  const s: number[] = [];
  for (let t = 0; t < idx.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = idx[t + e], b = idx[t + ((e + 1) % 3)];
      const k = a < b ? a * nv + b : b * nv + a;
      if (vistas.has(k)) continue;
      vistas.add(k);
      s.push(a, b);
    }
  return Uint32Array.from(s);
}
