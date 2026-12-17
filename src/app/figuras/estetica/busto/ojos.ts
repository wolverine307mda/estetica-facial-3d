import type { Base } from './base';
import { centro as dondeEsta, proyectar, type Camara } from './camara';
import { desde, direcciones } from './cielo';
import { ABAJO, ARRIBA, COMISURAS } from './parpados';
import { pintar } from './raster';

// Los ojos: dos globos de verdad detrás de los párpados, no pintados en la piel. De las fotos salen dónde mira cada uno, lo grande que es el iris y los
// colores; el dibujo fino (las fibras, el aro oscuro de fuera, las venillas) se genera, porque en una foto a medio metro el iris mide 30 píxeles y lo
// que le falta es justo lo que hace que parezca un ojo. El iris va detrás de la córnea, que lo agranda y lo corre al mirar de lado, como en la vida.

export interface OjoMedido {
  centro: [number, number, number];
  radio: number;
  /** radio del iris en la cabeza */
  iris: number;
  /** hacia dónde mira (unitario, marco de la cabeza) */
  mira: [number, number, number];
  /** color del iris cerca de la pupila y cerca del borde, y de lo blanco (sRGB 0–255) */
  dentro: [number, number, number];
  fuera: [number, number, number];
  blanco: [number, number, number];
  /** radio de la pupila, en veces el del iris */
  pupila: number;
  /** por vértice de `mallaOjo`, cuánta luz le dejan los párpados (0–1) */
  luz: Float32Array;
}

/** El centro de cada globo con la identidad ajustada. 0: el ojo izquierdo de la persona (+X). */
export function centroOjo(b: Base, k: 0 | 1, coefs: ArrayLike<number>): [number, number, number] {
  const o = b.ojos[k];
  const c = [...o.centro] as [number, number, number];
  for (let m = 0; m < b.nm; m++) for (let q = 0; q < 3; q++) c[q] += coefs[m] * o.modos[m * 3 + q];
  return c;
}

export interface FotoOjo {
  camara: Camara;
  /** los 478 puntos de MediaPipe en píxeles (los 10 últimos, los iris: 468–472 y 473–477, el centro y cuatro del borde) */
  uv: ArrayLike<number>;
  foto: { data: ArrayLike<number>; width: number; height: number };
}

// en MediaPipe, «derecho» es el de la persona: 468 es el iris de su ojo derecho (−X) y 473 el del izquierdo (+X)
const CENTRO_IRIS = [473, 468];
// los párpados de cada ojo, para saber qué parte del iris está tapada
const PARPADOS = [
  [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398],
  [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
];

/** ¿está el punto entre los párpados? */
function entreParpados(f: FotoOjo, k: 0 | 1): (x: number, y: number) => boolean {
  const borde = PARPADOS[k].map((i) => [f.uv[i * 2], f.uv[i * 2 + 1]]);
  return (x, y) => {
    let s = false;
    for (let a = 0, p = borde.length - 1; a < borde.length; p = a++) {
      const [xa, ya] = borde[a], [xb, yb] = borde[p];
      if (ya > y !== yb > y && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) s = !s;
    }
    return s;
  };
}

/**
 * El borde del iris en la foto: el círculo en el que más se aclara la imagen al salir de él, mirando solo a los lados (arriba y abajo lo tapan los
 * párpados). Los puntos de MediaPipe lo dan casi un 10 % grande, y con el iris grande los ojos parecen de muñeco.
 */
export function bordeIris(f: FotoOjo, k: 0 | 1): { u: number; v: number; r: number } {
  const c = CENTRO_IRIS[k], u0 = f.uv[c * 2], v0 = f.uv[c * 2 + 1];
  // los dos más lejanos: los otros pueden estar tapados por los párpados
  const l = [1, 2, 3, 4].map((q) => Math.hypot(f.uv[(c + q) * 2] - u0, f.uv[(c + q) * 2 + 1] - v0)).sort((x, y) => y - x);
  const r0 = (l[0] + l[1]) / 2;
  const suyo = { u: u0, v: v0, r: r0 };
  if (r0 < 5) return suyo;
  const { data, width: W, height: H } = f.foto, dentro = entreParpados(f, k);
  const luma = (x: number, y: number): number => {
    const i = Math.max(0, Math.min(W - 2, Math.floor(x))), j = Math.max(0, Math.min(H - 2, Math.floor(y))), fx = Math.max(0, Math.min(1, x - i)), fy = Math.max(0, Math.min(1, y - j));
    const g = (a: number, b: number): number => {
      const o = (b * W + a) * 4;
      return 0.3 * data[o] + 0.55 * data[o + 1] + 0.15 * data[o + 2];
    };
    return (1 - fy) * ((1 - fx) * g(i, j) + fx * g(i + 1, j)) + fy * ((1 - fx) * g(i, j + 1) + fx * g(i + 1, j + 1));
  };
  let mejor = suyo, valor = 7; // por debajo de eso no hay borde que valga
  for (let du = -0.16; du <= 0.161; du += 0.04)
    for (let e = 0.78; e <= 1.101; e += 0.02) {
      const r = r0 * e, x0 = u0 + du * r0;
      // cada lado por su cuenta, y cuenta el peor: un círculo corrido acierta en uno y falla en el otro
      const lados = [0, Math.PI].map((g0) => {
        let s = 0, n = 0;
        for (let g = -40; g <= 40; g += 8) {
          const a = g0 + (g * Math.PI) / 180, cx = Math.cos(a), cy = Math.sin(a);
          if (!dentro(x0 + cx * r * 1.14, v0 + cy * r * 1.14) || !dentro(x0 + cx * r * 0.86, v0 + cy * r * 0.86)) continue;
          s += luma(x0 + cx * r * 1.06, v0 + cy * r * 1.06) + luma(x0 + cx * r * 1.13, v0 + cy * r * 1.13) - luma(x0 + cx * r * 0.94, v0 + cy * r * 0.94) - luma(x0 + cx * r * 0.87, v0 + cy * r * 0.87);
          n++;
        }
        return n >= 3 ? s / (2 * n) : -1;
      });
      const s = Math.min(...lados) + 0.35 * Math.max(...lados);
      if (Math.min(...lados) > 4 && s > valor) [mejor, valor] = [{ u: x0, v: v0, r }, s];
    }
  return mejor;
}

const G = Math.PI / 180;
/** lo más que se aparta la mirada de la cámara, y lo más que se aparta del frente de la cara, a los lados y arriba o abajo (grados) */
const DESVIO = [12, 6], GIRO_OJO = [16, 9];
/** lo que se acerca al frente de la cara: el busto se mira desde todas partes, no desde aquella cámara */
const AL_FRENTE = 0.75;

const hacia = (h: number, v: number): [number, number, number] => [Math.sin(h * G) * Math.cos(v * G), Math.sin(v * G), Math.cos(h * G) * Math.cos(v * G)];
const enGrados = (d: ArrayLike<number>): [number, number] => {
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  return [Math.atan2(d[0], d[2]) / G, Math.asin(d[1] / l) / G];
};
/** se acerca a `tope` sin pasarse nunca */
const frenar = (x: number, tope: number): number => tope * Math.tanh(x / tope);

/** La rendija de los párpados de un ojo a la altura de `x` (o en su medio): sus comisuras, y dónde están el de arriba y el de abajo. */
function rendija(b: Base, pos: ArrayLike<number>, k: 0 | 1, margen = 0, x?: number): { x: number; arriba: number; abajo: number } {
  const l = 1 - k; // en las listas de párpados, el ojo izquierdo de la persona va el segundo
  const punto = (i: number): number[] => [0, 1].map((q) => [0, 1, 2].reduce((a, w) => a + b.puntosB[i * 3 + w] * pos[b.puntosV[i * 3 + w] * 3 + q], 0));
  const [fuera, dentro] = COMISURAS[l].map(punto);
  const alto = (linea: number[][], x: number): number => {
    for (let i = 0; i + 1 < linea.length; i++) {
      const [x0, y0] = linea[i], [x1, y1] = linea[i + 1];
      if ((x - x0) * (x - x1) <= 0 && x0 !== x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
    return linea[linea.length >> 1][1];
  };
  // de lado, sin meterse en las comisuras
  const [a, z] = [Math.min(fuera[0], dentro[0]), Math.max(fuera[0], dentro[0])], m = Math.min(margen, 0.35 * (z - a));
  const xs = x === undefined ? (a + z) / 2 : Math.max(a + m, Math.min(z - m, x));
  return { x: xs, arriba: alto([fuera, ...ARRIBA[l].map(punto), dentro], xs), abajo: alto([fuera, ...ABAJO[l].map(punto), dentro], xs) };
}

/**
 * Deja la mirada donde el iris se ve: la pupila, dentro de la rendija de los párpados. En un ojo entornado un par de grados de más lo esconden entero y
 * queda un ojo en blanco.
 */
export function aLaVista(b: Base, pos: ArrayLike<number>, k: 0 | 1, centro: ArrayLike<number>, radio: number, iris: number, mira: [number, number, number]): [number, number, number] {
  const { x, arriba, abajo } = rendija(b, pos, k, 0.75 * iris, centro[0] + radio * mira[0]);
  const hueco = Math.max(0, arriba - abajo);
  // el párpado de arriba suele tapar un poco el iris y el de abajo lo roza
  const y0 = abajo + Math.min(0.72 * iris, 0.5 * hueco), y1 = arriba - Math.min(0.42 * iris, 0.42 * hueco);
  const y = Math.max(Math.min(y0, y1), Math.min(Math.max(y0, y1), centro[1] + radio * mira[1]));
  const [p, q] = [(x - centro[0]) / radio, (y - centro[1]) / radio], s = Math.hypot(p, q), e = s > 0.6 ? 0.6 / s : 1;
  return [p * e, q * e, Math.sqrt(1 - (p * e) ** 2 - (q * e) ** 2)];
}

/** Mide los dos ojos en la foto que mejor los ve (la más de frente). `pos`: la malla base ya moldeada, para apoyar los párpados en el globo. */
export function medirOjos(b: Base, coefs: ArrayLike<number>, pos: ArrayLike<number>, f: FotoOjo): [OjoMedido, OjoMedido] {
  // los dos ojos tienen el iris igual de grande
  const bordes = ([0, 1] as const).map((k) => bordeIris(f, k));
  const radios = ([0, 1] as const).map((k) => {
    const o = centroOjo(b, k, coefs);
    return (bordes[k].r * proyectar(f.camara, o[0], o[1], o[2] + b.ojos[k].radio)[2]) / f.camara.f;
  });
  const iris = Math.max(0.0265, Math.min(0.0325, (radios[0] + radios[1]) / 2));
  const medio = [0, 1, 2].map((q) => (b.ojos[0].centro[q] + b.ojos[1].centro[q]) / 2);
  const camara = enGrados(dondeEsta(f.camara).map((x, q) => x - medio[q]));
  const globos = ([0, 1] as const).map((k) => {
    const { radio } = b.ojos[k];
    // en la cabeza media los párpados tampoco descansan justo en el globo: eso se descuenta (con el ojo cerrado no: asomaría por el párpado)
    const { arriba, abajo } = rendija(b, pos, k), abierto = Math.max(0, Math.min(1, ((arriba - abajo) / iris - 0.2) / 0.4));
    const media = b.ojos[k].centro, quieto = apoyar(b, b.media, media, radio);
    const centro = apoyar(b, pos, centroOjo(b, k, coefs), radio).map((x, q) => x + abierto * (media[q] - quieto[q])) as [number, number, number];
    // el iris, respecto a sus párpados: si la malla y la foto no casan del todo, se corren los dos y la mirada no cambia
    let du = 0, dv = 0;
    for (const i of PARPADOS[k]) {
      const p = [0, 1, 2].map((q) => [0, 1, 2].reduce((a, w) => a + b.puntosB[i * 3 + w] * pos[b.puntosV[i * 3 + w] * 3 + q], 0));
      const [u, v] = proyectar(f.camara, p[0], p[1], p[2]);
      du += (f.uv[i * 2] - u) / PARPADOS[k].length;
      dv += (f.uv[i * 2 + 1] - v) / PARPADOS[k].length;
    }
    const u = bordes[k].u - du, v = bordes[k].v - dv;
    // dónde corta el rayo de ese píxel al globo: ahí está el centro del iris
    const { R, t, f: F, u0, v0 } = f.camara;
    const d = [(u - u0) / F, (v - v0) / F, 1];
    const l = Math.hypot(d[0], d[1], d[2]);
    const D = [0, 1, 2].map((q) => (R[q] * d[0] + R[3 + q] * d[1] + R[6 + q] * d[2]) / l);
    const C = [0, 1, 2].map((q) => -(R[q] * t[0] + R[3 + q] * t[1] + R[6 + q] * t[2]));
    const e = C.map((x, q) => x - centro[q]);
    const h = e[0] * D[0] + e[1] * D[1] + e[2] * D[2];
    const r2 = radio * radio * 0.92; // el plano del iris queda algo por dentro del globo
    const q2 = h * h - (e[0] * e[0] + e[1] * e[1] + e[2] * e[2] - r2);
    const s = -h - Math.sqrt(Math.max(0, q2));
    return { centro, abierto, mira: enGrados([0, 1, 2].map((q) => e[q] + s * D[q])) };
  });
  // quien se hace una foto mira a la cámara, y los dos ojos miran a la vez: lo medido (un píxel son dos grados) solo lo matiza
  const [h, v] = [0, 1].map((q) => {
    const desvio = frenar((globos[0].mira[q] + globos[1].mira[q]) / 2 - camara[q], DESVIO[q]);
    return frenar(AL_FRENTE * (camara[q] + desvio), GIRO_OJO[q]);
  });
  const uno = (k: 0 | 1): OjoMedido => {
    const { radio } = b.ojos[k], { centro, abierto } = globos[k];
    // si para asomarse tuviera que torcerse mucho, lo que no está en su sitio es el globo: se corre lo que falta
    const m = aLaVista(b, pos, k, centro, radio, iris, hacia(h, v));
    for (const q of [0, 1]) {
      const tope = Math.sin(GIRO_OJO[q] * G), sobra = m[q] - Math.max(-tope, Math.min(tope, m[q]));
      centro[q] += abierto * Math.max(-0.02, Math.min(0.02, radio * sobra));
    }
    const colores = coloresOjo(f, k, bordes[k], proyectar(f.camara, centro[0], centro[1], centro[2] + radio)[2], iris);
    return { centro, radio, iris, mira: abierto ? aLaVista(b, pos, k, centro, radio, iris, hacia(h, v)) : hacia(h, v), pupila: 0.34, luz: new Float32Array(0), ...colores };
  };
  return [uno(0), uno(1)];
}

/** Corre el globo lo justo para que los párpados, ya moldeados, descansen en él. */
function apoyar(b: Base, pos: ArrayLike<number>, c0: [number, number, number], r: number): [number, number, number] {
  const c = [...c0] as [number, number, number];
  const { cuencas } = b.partes;
  for (let it = 0; it < 12; it++) {
    const A = [0, 0, 0], g = [0, 0, 0];
    let n = 0;
    for (let v = 0; v < b.nv; v++) {
      if (cuencas[v] < 0.3) continue;
      const d = [0, 1, 2].map((q) => pos[v * 3 + q] - c0[q]);
      const l = Math.hypot(d[0], d[1], d[2]);
      if (l > r * 1.5 || d[2] < l * 0.6) continue; // solo el filo de delante
      const e = [0, 1, 2].map((q) => pos[v * 3 + q] - c[q]), m = Math.hypot(e[0], e[1], e[2]) || 1;
      const falta = m - r;
      const w = falta < 0 ? 1 : 0.35; // meterse en el globo es peor que no llegar
      for (let q = 0; q < 3; q++) {
        g[q] += (w * falta * e[q]) / m;
        A[q] += w * (e[q] / m) ** 2;
      }
      n++;
    }
    if (n < 8) return c0;
    for (let q = 0; q < 3; q++) c[q] += (g[q] + 0.05 * n * (c0[q] - c[q])) / (A[q] + 0.05 * n);
  }
  return c;
}

/** El color del iris por anillos y el de lo blanco, sin lo que tapan los párpados ni los brillos. */
function coloresOjo(f: FotoOjo, k: 0 | 1, { u: cu, v: cv }: { u: number; v: number }, dist: number, iris: number): Pick<OjoMedido, 'dentro' | 'fuera' | 'blanco'> {
  const r = (f.camara.f * iris) / dist;
  const dentroDe = entreParpados(f, k);
  const grupos: number[][][] = [[], [], []];
  const R = Math.ceil(r * 2.6);
  for (let y = -R; y <= R; y++)
    for (let x = -R; x <= R; x++) {
      const X = Math.round(cu + x), Y = Math.round(cv + y);
      if (X < 0 || Y < 0 || X >= f.foto.width || Y >= f.foto.height) continue;
      // un margen por dentro del párpado: las pestañas y la sombra ensucian
      if (!dentroDe(X, Y) || !dentroDe(X, Y - r * 0.18) || !dentroDe(X, Y + r * 0.1)) continue;
      const d = Math.hypot(X - cu, Y - cv) / r;
      const g = d > 0.45 && d < 0.68 ? 0 : d >= 0.68 && d < 0.88 ? 1 : d > 1.2 ? 2 : -1;
      if (g < 0) continue;
      const o = (Y * f.foto.width + X) * 4;
      grupos[g].push([f.foto.data[o], f.foto.data[o + 1], f.foto.data[o + 2]]);
    }
  const tipico = (p: number[][], q: number, si: [number, number, number]): [number, number, number] => {
    if (p.length < 4) return si;
    // el percentil por claridad: los reflejos (lo más claro) y las pestañas (lo más oscuro) fuera
    p.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
    const a = p.slice(Math.floor(p.length * (q - 0.15)), Math.ceil(p.length * (q + 0.15)));
    return [0, 1, 2].map((e) => a.reduce((s, x) => s + x[e], 0) / a.length) as [number, number, number];
  };
  // el brillo de la córnea aclara y la foto tiñe: algo más oscuro y con menos color
  const apaga = (c: [number, number, number]): [number, number, number] => {
    const g = 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
    return c.map((x) => 0.84 * (0.8 * x + 0.2 * g)) as [number, number, number];
  };
  const dentro = apaga(tipico(grupos[0], 0.5, [96, 68, 48]));
  const fuera = apaga(tipico(grupos[1], 0.45, [74, 52, 40]));
  // lo blanco nunca es blanco: se queda como sale en la foto, algo más claro porque el sombreado de los párpados se vuelve a poner después
  let blanco = tipico(grupos[2], 0.72, [186, 162, 152]);
  const m = (blanco[0] + blanco[1] + blanco[2]) / 3 || 1;
  const claro = Math.max(165, Math.min(204, m * 1.22));
  blanco = blanco.map((x) => Math.min(214, claro * (1 + (x / m - 1) * 0.45))) as [number, number, number];
  return { dentro, fuera, blanco };
}

/** Números al azar pero siempre los mismos. */
function azar(semilla: number): () => number {
  let s = semilla >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** hasta dónde llega el dibujo del globo, en radianes desde el eje */
export const TOPE_OJO = (100 * Math.PI) / 180;

/**
 * La imagen de un ojo visto de frente. La mitad de dentro es el iris (en línea con la distancia al eje, para que tenga sitio de sobra) y la de fuera lo
 * blanco (por ángulo, del borde del iris a TOPE_OJO).
 */
export function dibujarOjo(o: OjoMedido, lado = 512, semilla = 7): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = lado;
  const g = c.getContext('2d')!;
  const im = g.createImageData(lado, lado);
  const r = azar(semilla);
  const angIris = Math.asin(Math.min(0.95, o.iris / o.radio));
  // las fibras del iris: ruido a lo largo del ángulo, con varias finuras, y que cambia algo de dentro afuera
  const NF = 1440;
  const vetas = (capas: [number, number][]): Float32Array => {
    const f = new Float32Array(NF);
    for (const [n, a] of capas) {
      const v = Array.from({ length: n }, () => r() * 2 - 1);
      for (let i = 0; i < NF; i++) {
        const x = (i / NF) * n, k = Math.floor(x), t = x - k;
        f[i] += a * (v[k % n] * (1 - t) + v[(k + 1) % n] * t);
      }
    }
    return f;
  };
  const dentro = vetas([[26, 0.22], [70, 0.36], [180, 0.42], [420, 0.3]]), fuera = vetas([[20, 0.26], [54, 0.34], [150, 0.42], [380, 0.34]]);
  const ruido = Array.from({ length: 64 * 64 }, () => r());
  const manchas = (x: number, y: number): number => {
    const X = ((x % 64) + 64) % 64, Y = ((y % 64) + 64) % 64;
    const i = Math.floor(X), j = Math.floor(Y), a = X - i, b = Y - j;
    const q = (p: number, s: number): number => ruido[((j + s) % 64) * 64 + ((i + p) % 64)];
    return (1 - b) * ((1 - a) * q(0, 0) + a * q(1, 0)) + b * ((1 - a) * q(0, 1) + a * q(1, 1));
  };
  const sv = (a: number, b: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let y = 0; y < lado; y++)
    for (let x = 0; x < lado; x++) {
      const dx = (x + 0.5) / lado - 0.5, dy = (y + 0.5) / lado - 0.5;
      const ro = Math.hypot(dx, dy) * 2;
      const gi = Math.atan2(dy, dx);
      const s: number[] = [0, 0, 0];
      if (ro < 0.5) {
        // el iris: fibras, corona clara alrededor de la pupila y aro oscuro en el borde
        const d = ro / 0.5;
        const i = (((Math.floor(((gi + Math.PI) / (2 * Math.PI)) * NF + 2.5 * Math.sin(d * 8)) % NF) + NF) % NF);
        const t = sv(o.pupila, 1, d);
        const fa = dentro[i] * (1 - t) + fuera[i] * t;
        const corona = Math.exp(-(((d - (o.pupila + 0.13 + 0.03 * dentro[i])) / 0.09) ** 2));
        const luz = (1 + 0.42 * fa * (1 - 0.25 * t) + 0.2 * corona) * (1 - 0.66 * sv(0.8, 1, d)) * (0.5 + 0.5 * sv(o.pupila - 0.01, o.pupila + 0.12, d));
        const pup = 1 - sv(o.pupila - 0.03, o.pupila + 0.025, d);
        for (let q = 0; q < 3; q++) s[q] = (o.dentro[q] * (1 - t) + o.fuera[q] * t) * 1.1 * luz * (1 - pup) + 5 * pup;
      } else {
        // lo blanco: un velo del iris en el borde, más rosado hacia los lados y con manchas suaves
        const ang = angIris + ((ro - 0.5) / 0.5) * (TOPE_OJO - angIris);
        const d = ang / angIris;
        const lejos = sv(1.15, 2.5, d);
        const m = 0.5 * (manchas(x * 0.05, y * 0.05) + manchas(x * 0.13 + 9, y * 0.13));
        const velo = 0.55 * Math.exp(-((d - 1) / 0.075));
        const bl = [o.blanco[0] * (1 - 0.02 * lejos), o.blanco[1] * (1 - (0.08 + 0.05 * m) * lejos), o.blanco[2] * (1 - (0.1 + 0.05 * m) * lejos)];
        for (let q = 0; q < 3; q++) s[q] = bl[q] * (1 - velo) + o.fuera[q] * 0.7 * velo;
      }
      for (let q = 0; q < 3; q++) im.data[(y * lado + x) * 4 + q] = s[q];
      im.data[(y * lado + x) * 4 + 3] = 255;
    }
  g.putImageData(im, 0, 0);
  // unas venillas en las esquinas
  g.lineCap = 'round';
  for (let i = 0; i < 30; i++) {
    const lado1 = i % 2 ? 1 : -1;
    let a = (lado1 > 0 ? 0 : Math.PI) + (r() - 0.5) * 1.1, d = lado * 0.42;
    g.strokeStyle = `rgba(160,54,46,${0.05 + 0.1 * r()})`;
    g.lineWidth = lado * (0.001 + 0.002 * r());
    g.beginPath();
    g.moveTo(lado / 2 + d * Math.cos(a), lado / 2 + d * Math.sin(a));
    const hasta = lado * (0.285 + 0.06 * r());
    while (d > hasta) {
      d -= lado * 0.008;
      a += (r() - 0.5) * 0.07;
      g.lineTo(lado / 2 + d * Math.cos(a), lado / 2 + d * Math.sin(a));
    }
    g.stroke();
  }
  return c;
}

/** medio ángulo que ocupa el iris y el radio de la córnea, más curva que el globo */
export const formaOjo = (radio: number, iris: number): { limbo: number; plano: number; cornea: number } => {
  const limbo = Math.sqrt(radio * radio - iris * iris);
  return { limbo, plano: limbo - 0.07 * iris, cornea: iris * 1.34 };
};

/**
 * La malla de un globo, con el bulto de la córnea, en el marco del ojo: mira hacia +Z. Trae sus normales: en el limbo se juntan dos curvas y hay que
 * suavizarlas a mano.
 */
export function mallaOjo(radio: number, iris: number): { pos: Float32Array; nor: Float32Array; idx: Uint32Array } {
  const A = 44, S = 56;
  const { limbo, cornea } = formaOjo(radio, iris);
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const base = Math.sqrt(cornea * cornea - iris * iris);
  const angIris = Math.asin(iris / radio);
  for (let i = 0; i <= A; i++) {
    const k = i / A;
    let s: number, z: number, ns: number, nz: number;
    if (k <= 0.5) {
      // la córnea, por distancia al eje
      s = iris * (k / 0.5);
      z = limbo + Math.sqrt(cornea * cornea - s * s) - base;
      ns = s / cornea;
      nz = Math.sqrt(1 - ns * ns);
    } else {
      const a = angIris + ((k - 0.5) / 0.5) ** 1.4 * (TOPE_OJO - angIris);
      s = radio * Math.sin(a);
      z = radio * Math.cos(a);
      ns = Math.sin(a);
      nz = Math.cos(a);
    }
    // el limbo no es un pico: las dos normales se funden alrededor
    const d = s / iris;
    if (d > 0.82 && d < 1.22 && k < 0.9) {
      const t = (d - 0.82) / 0.4, e = t * t * (3 - 2 * t);
      const c = Math.min(1, s / cornea), g = Math.min(1, s / radio);
      ns = c * (1 - e) + g * e;
      nz = Math.sqrt(1 - ns * ns);
    }
    for (let j = 0; j <= S; j++) {
      const g = (j / S) * 2 * Math.PI;
      pos.push(s * Math.cos(g), s * Math.sin(g), z);
      nor.push(ns * Math.cos(g), ns * Math.sin(g), nz);
      if (i < A && j < S) {
        const p = i * (S + 1) + j;
        idx.push(p, p + S + 1, p + 1, p + 1, p + S + 1, p + S + 2);
      }
    }
  }
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), idx: Uint32Array.from(idx) };
}

/** Los tres ejes del ojo en la cabeza (por columnas): el tercero, hacia donde mira. */
export function ejesOjo(mira: ArrayLike<number>): number[] {
  const l = Math.hypot(mira[0], mira[1], mira[2]) || 1;
  const z = [mira[0] / l, mira[1] / l, mira[2] / l];
  const h = Math.hypot(z[2], z[0]) || 1;
  const x = [z[2] / h, 0, -z[0] / h];
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  return [...x, ...y, ...z];
}

/** Cuánta luz le dejan los párpados, las cejas y la nariz a cada punto del globo (0–1), contando más lo que llega de arriba. `pos`, `idx`: la piel. */
export function luzOjo(o: Pick<OjoMedido, 'centro' | 'radio' | 'iris' | 'mira'>, pos: ArrayLike<number>, idx: ArrayLike<number>): Float32Array {
  const m = mallaOjo(o.radio, o.iris), E = ejesOjo(o.mira);
  const n = m.pos.length / 3;
  const enCabeza = (d: ArrayLike<number>, v: number, c: number[]): number[] => [0, 1, 2].map((q) => c[q] + E[q] * d[v * 3] + E[3 + q] * d[v * 3 + 1] + E[6 + q] * d[v * 3 + 2]);
  const P = Array.from({ length: n }, (_, v) => enCabeza(m.pos, v, o.centro)), N = Array.from({ length: n }, (_, v) => enCabeza(m.nor, v, [0, 0, 0]));
  const R = o.radio * 4;
  const cerca: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const v = idx[t] * 3;
    if (Math.hypot(pos[v] - o.centro[0], pos[v + 1] - o.centro[1], pos[v + 2] - o.centro[2]) < R) cerca.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  const s = new Float32Array(n), w = new Float32Array(n);
  for (const d of direcciones(180)) {
    if (d[2] < -0.1) continue;
    const c = desde(d, 260, o.radio * 1.9, o.centro);
    const r = pintar(c, pos, cerca, 0);
    const peso = 1 + 0.5 * d[1];
    for (let v = 0; v < n; v++) {
      const k = (d[0] * N[v][0] + d[1] * N[v][1] + d[2] * N[v][2]) * peso;
      if (k <= 0) continue;
      const [x, y, z] = proyectar(c, P[v][0], P[v][1], P[v][2]);
      const i = Math.floor(x), j = Math.floor(y);
      w[v] += k;
      if (i < 0 || j < 0 || i >= r.W - 1 || j >= r.H - 1) {
        s[v] += k;
        continue;
      }
      const fx = x - i, fy = y - j, q = j * r.W + i;
      const libre = (o2: number): number => (r.prof[o2] > z - 0.0025 ? 1 : 0);
      s[v] += k * ((1 - fy) * ((1 - fx) * libre(q) + fx * libre(q + 1)) + fy * ((1 - fx) * libre(q + r.W) + fx * libre(q + r.W + 1)));
    }
  }
  return s.map((x, v) => (w[v] ? x / w[v] : 0));
}
