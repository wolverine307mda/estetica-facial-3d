import { lejosDe } from './camino';
import { centro, type Camara } from './camara';
import { cholesky } from './lineal';
import { pintar, seVen, tapadoPorOreja } from './raster';

// La piel: una sola imagen (atlas) para toda la cabeza, hecha con las fotos.
//
// Tres problemas, cada uno con su arreglo:
//   · cada foto trae su luz: se calcula de dónde viene —armónicos esféricos ajustados a las normales de la piel— y se quita una parte, para que la
//     cabeza se pueda iluminar de otra forma sin dejarla plana;
//   · y su color: manda la foto de frente; las demás se igualan a ella en los sitios que ven las dos, y esa corrección se extiende con suavidad al
//     resto. Como el tono ya casa, cada píxel puede salir de una sola foto, la que mejor lo ve: ni costuras ni cejas dobles;
//   · lo que no ve ninguna foto se rellena desde lo que tiene alrededor, siguiendo la superficie.
// Los pesos y las correcciones van por vértice (y alisados sobre la malla), así que no hay dientes; el color, píxel a píxel.

export interface Pixeles {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

export interface FotoPiel {
  camara: Camara;
  foto: Pixeles;
  /** 0–255 por píxel: cuánto es de la persona (cara, cuello, orejas, pelo); la ropa y el fondo, 0. Del tamaño de la foto */
  persona?: ArrayLike<number> | null;
  /** por vértice, 0–1: cuánto de él tapa el pelo suelto en esta foto */
  tapa?: ArrayLike<number>;
  /** cuánto vale esta foto (nitidez, 0–1) */
  calidad?: number;
}

export interface MallaPiel {
  pos: ArrayLike<number>;
  nor: ArrayLike<number>;
  idx: ArrayLike<number>;
  /** coordenadas del atlas (0–1, v hacia abajo) y sus triángulos, en el mismo orden que idx */
  uv: ArrayLike<number>;
  idxUv: ArrayLike<number>;
  /** por vértice, 0–1: cuánto es piel lisa (sin barba, cejas, labios, ojos ni pelo): de ahí se mide la luz */
  lisa: ArrayLike<number>;
  /** por vértice, 0–1: pelo. El relleno no mezcla pelo con piel */
  pelo?: ArrayLike<number>;
  /** por vértice, 0–1: cuello y hombros */
  cuello?: ArrayLike<number>;
  /** por vértice, 0–1: dónde crece el pelo, lo haya o no */
  cuero?: ArrayLike<number>;
  /** por vértice, 0–1: las orejas. De frente se ven de canto: su dibujo sale de las fotos de lado */
  oreja?: ArrayLike<number>;
  /** por vértice, 0–1: la luz de alrededor que le llega (cielo.ts) */
  luz?: ArrayLike<number>;
  /** por vértice, 0–1: dónde solo se quiere el tono, sin el dibujo de la foto (el filo de los párpados) */
  sinDetalle?: ArrayLike<number>;
  /** por vértice, un color impuesto y cuánto (RGB lineal y 0–1): lo que ninguna foto enseña bien, como el interior de la boca */
  fijo?: ArrayLike<number>;
  /** por vértice, el del otro lado de la cara: lo que solo se ha visto de un lado se copia al otro */
  espejo?: ArrayLike<number>;
  /** por vértice, 0–1: dónde puede haber barba (con las patillas): la que se ve cerrada sigue por donde no llega ninguna foto */
  barba?: ArrayLike<number>;
  /** por vértice, su sitio en la porcelana */
  canon?: ArrayLike<number>;
}

export interface Piel {
  lado: number;
  /** RGBA; alfa = cuánto se ha visto de verdad, en este lado o en el otro (0: rellenado) */
  color: Uint8ClampedArray;
  /** relieve fino sacado de la foto (poros, pelos, arrugas): 128 = liso */
  relieve: Uint8ClampedArray;
  /** por vértice: peso de la foto que mejor lo ve (0–1) */
  visto: Float32Array;
  /** por vértice, la barba que se le ha supuesto donde no llega ninguna foto (0–1) */
  seguida: Float32Array;
  /** por foto y vértice, cuánto se ve ahí y de fiar (0–1) */
  ven: Float32Array[];
  /** la luz que se le ha quitado a cada foto (9 coeficientes) y su color */
  luces: { sh: number[]; tinte: number[] }[];
}

// sRGB ↔ lineal
const LIN = Float32Array.from({ length: 256 }, (_, i) => ((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))(i / 255));
const aSrgb = (l: number): number => 255 * (l <= 0.0031308 ? Math.max(0, l) * 12.92 : 1.055 * Math.min(1, l) ** (1 / 2.4) - 0.055);

/** los 9 primeros armónicos esféricos reales, sin constantes (van en los coeficientes) */
function armonicos(x: number, y: number, z: number, s: Float64Array): void {
  s[0] = 1;
  s[1] = x;
  s[2] = y;
  s[3] = z;
  s[4] = x * y;
  s[5] = x * z;
  s[6] = y * z;
  s[7] = x * x - y * y;
  s[8] = 3 * z * z - 1;
}
export function luzEn(sh: ArrayLike<number>, x: number, y: number, z: number): number {
  return sh[0] + sh[1] * x + sh[2] * y + sh[3] * z + sh[4] * x * y + sh[5] * x * z + sh[6] * y * z + sh[7] * (x * x - y * y) + sh[8] * (3 * z * z - 1);
}

/** vecinos de cada vértice, en lista comprimida */
export function vecindad(nv: number, idx: ArrayLike<number>): { ini: Int32Array; vec: Int32Array } {
  const pares = new Set<number>();
  for (let t = 0; t < idx.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = idx[t + e], b = idx[t + ((e + 1) % 3)];
      pares.add(a * nv + b);
      pares.add(b * nv + a);
    }
  const ini = new Int32Array(nv + 1);
  for (const p of pares) ini[Math.floor(p / nv) + 1]++;
  for (let i = 0; i < nv; i++) ini[i + 1] += ini[i];
  const vec = new Int32Array(pares.size);
  const pon = ini.slice();
  for (const p of pares) vec[pon[Math.floor(p / nv)]++] = p % nv;
  return { ini, vec };
}

/** desenfoque de caja repetido (≈ gaussiano) de una imagen de m canales, en su sitio */
function desenfocar(d: Float32Array, W: number, H: number, m: number, r: number, veces = 3): void {
  if (r < 1) return;
  const fila = new Float32Array(Math.max(W, H) * m);
  const k = 1 / (2 * r + 1);
  const s = new Float64Array(m);
  const pasada = (ini: number, paso: number, n: number): void => {
    s.fill(0);
    for (let i = -r; i <= r; i++) for (let q = 0; q < m; q++) s[q] += d[ini + Math.min(n - 1, Math.max(0, i)) * paso + q];
    for (let i = 0; i < n; i++) {
      const a = ini + Math.max(0, i - r) * paso, b = ini + Math.min(n - 1, i + r + 1) * paso;
      for (let q = 0; q < m; q++) {
        fila[i * m + q] = s[q] * k;
        s[q] += d[b + q] - d[a + q];
      }
    }
    for (let i = 0; i < n; i++) for (let q = 0; q < m; q++) d[ini + i * paso + q] = fila[i * m + q];
  };
  for (let v = 0; v < veces; v++) {
    for (let y = 0; y < H; y++) pasada(y * W * m, m, W);
    for (let x = 0; x < W; x++) pasada(x * m, W * m, H);
  }
}

/** Una foto en lineal, con su versión difusa. Lo de fuera de la persona no mancha el desenfoque. */
interface Bandas {
  W: number;
  H: number;
  /** la foto entera, lineal (RGB), y cuánto es de la persona sin duda: el borde del pelo, donde se cuela el fondo, fuera */
  base: Float32Array;
  masc: Float32Array;
  bajo: Float32Array;
}

function bandas(f: FotoPiel, pxUnidad: number): Bandas {
  const W = f.foto.width, H = f.foto.height, n = W * H;
  const base = new Float32Array(n * 3), masc = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    masc[i] = f.persona ? f.persona[i] / 255 : 1;
    for (let q = 0; q < 3; q++) base[i * 3 + q] = LIN[f.foto.data[i * 4 + q]];
  }
  // caja de radio r tres veces: σ ≈ √(r(r+1))
  const radio = (sigma: number): number => Math.max(1, Math.round(Math.sqrt(sigma * sigma + 0.25) - 0.5));
  const t = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const m = masc[i] + 1e-4;
    for (let q = 0; q < 3; q++) t[i * 4 + q] = base[i * 3 + q] * m;
    t[i * 4 + 3] = m;
  }
  desenfocar(t, W, H, 4, radio(0.03 * pxUnidad));
  const bajo = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) bajo[i * 3 + q] = t[i * 4 + q] / t[i * 4 + 3];
  desenfocar(masc, W, H, 1, radio(0.011 * pxUnidad));
  for (let i = 0; i < n; i++) masc[i] = suave(0.78, 0.97, masc[i]);
  return { W, H, base, masc, bajo };
}

/** lectura bilineal de m canales */
function leer(d: Float32Array, W: number, H: number, m: number, x: number, y: number, s: Float32Array, o = 0): void {
  const x0 = Math.max(0, Math.min(W - 2, Math.floor(x))), y0 = Math.max(0, Math.min(H - 2, Math.floor(y)));
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
  const i = (y0 * W + x0) * m, j = i + W * m;
  const a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, e = fx * fy;
  for (let q = 0; q < m; q++) s[o + q] = a * d[i + q] + b * d[i + m + q] + c * d[j + q] + e * d[j + m + q];
}

/** lectura fina de los tres colores (Catmull-Rom): al agrandar la foto no la emborrona */
function leerFino(d: Float32Array, W: number, H: number, x: number, y: number, s: Float32Array): void {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  if (x0 < 1 || y0 < 1 || x0 >= W - 2 || y0 >= H - 2) {
    leer(d, W, H, 3, x, y, s);
    return;
  }
  const fx = x - x0, fy = y - y0;
  const X0 = ((-0.5 * fx + 1) * fx - 0.5) * fx, X1 = (1.5 * fx - 2.5) * fx * fx + 1, X2 = ((-1.5 * fx + 2) * fx + 0.5) * fx, X3 = (0.5 * fx - 0.5) * fx * fx;
  const Y0 = ((-0.5 * fy + 1) * fy - 0.5) * fy, Y1 = (1.5 * fy - 2.5) * fy * fy + 1, Y2 = ((-1.5 * fy + 2) * fy + 0.5) * fy, Y3 = (0.5 * fy - 0.5) * fy * fy;
  for (let q = 0; q < 3; q++) {
    let t = 0, min = Infinity, max = -Infinity;
    for (let j = 0; j < 4; j++) {
      const o = ((y0 - 1 + j) * W + x0 - 1) * 3 + q;
      const a = d[o], b = d[o + 3], c = d[o + 6], e = d[o + 9];
      t += (j === 0 ? Y0 : j === 1 ? Y1 : j === 2 ? Y2 : Y3) * (X0 * a + X1 * b + X2 * c + X3 * e);
      if (j === 1 || j === 2) {
        min = Math.min(min, b, c);
        max = Math.max(max, b, c);
      }
    }
    // algo de margen para que afile, pero sin cercos
    const g = 0.25 * (max - min);
    s[q] = Math.max(0, min - g, Math.min(max + g, t));
  }
}

const suave = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Dónde van las patillas: la tira de delante de la oreja, entre el pelo y la barba (0–1, con el sitio en la porcelana). */
export function patilla(x: number, y: number, z: number): number {
  const delante = 0.075 + 0.25 * Math.max(0, y - 0.45);
  return Math.abs(x) < 0.28 ? 0 : suave(delante + 0.025, delante - 0.025, z) * suave(-0.16, -0.1, z + 2 * Math.max(0, y - 0.4)) * suave(0.2, 0.28, y) * suave(0.72, 0.6, y);
}

export interface OpcionesPiel {
  lado?: number;
  /** cuánta de la luz de las fotos se quita (0–1): toda deja la cara plana; nada, y al girarla la sombra va pegada */
  quitarLuz?: number;
  /** la foto de frente: manda en todo lo que ve bien, y las demás se igualan a ella */
  frente?: number;
}

export function hornear(m: MallaPiel, fotos: FotoPiel[], op: OpcionesPiel = {}): Piel {
  const L = op.lado ?? 2048;
  const quitar = op.quitarLuz ?? 0.55;
  const { pos, nor, idx } = m;
  const nv = pos.length / 3;
  const K = fotos.length;
  const { ini, vec } = vecindad(nv, idx);
  const B = fotos.map((f) => {
    const C = centro(f.camara);
    return bandas(f, f.camara.f / Math.hypot(C[0], C[1] - 0.15, C[2] - 0.3));
  });

  // —— 1. cuánto ve cada foto cada vértice: `ven`, si se fía de su color; `peso`, si conviene cogerlo de ahí ——
  const ven: Float32Array[] = [], peso: Float32Array[] = [];
  fotos.forEach((f, n) => {
    // la profundidad, en pequeño: sobra para saber qué tapa a qué
    const k = Math.min(1, 900 / Math.max(f.camara.ancho, f.camara.alto));
    const c = { ...f.camara, f: f.camara.f * k, u0: (f.camara.u0 + 0.5) * k - 0.5, v0: (f.camara.v0 + 0.5) * k - 0.5, ancho: Math.round(f.camara.ancho * k), alto: Math.round(f.camara.alto * k) };
    const r = pintar(c, pos, idx);
    const ve = seVen(r, 0.018);
    const C = centro(f.camara);
    const w = new Float32Array(nv), p = new Float32Array(nv);
    const W = f.foto.width, H = f.foto.height;
    const mk = new Float32Array(1);
    // el pelo de al lado de la oreja sale manchado con el color de ella; y la mejilla que se ve de refilón, también
    const deOreja = m.oreja && m.pelo ? tapadoPorOreja(r, idx, m.oreja, (0.035 * c.f) / Math.hypot(C[0], C[1] - 0.15, C[2])) : null;
    for (let v = 0; v < nv; v++) {
      const dx = C[0] - pos[v * 3], dy = C[1] - pos[v * 3 + 1], dz = C[2] - pos[v * 3 + 2];
      const l = Math.hypot(dx, dy, dz);
      const mira = (dx * nor[v * 3] + dy * nor[v * 3 + 1] + dz * nor[v * 3 + 2]) / l;
      if (mira <= 0.06 || !ve[v]) continue;
      const x = (r.uv[v * 3] + 0.5) / k - 0.5, y = (r.uv[v * 3 + 1] + 0.5) / k - 0.5;
      const borde = Math.min(x, y, W - 1 - x, H - 1 - y) / (0.03 * W);
      if (borde <= 0) continue;
      leer(B[n].masc, W, H, 1, x, y, mk);
      let vale = ve[v] * Math.min(1, borde) * mk[0] * (1 - (f.tapa?.[v] ?? 0));
      if (deOreja && m.oreja![v] < 0.4 && deOreja[Math.round(r.uv[v * 3 + 1]) * r.W + Math.round(r.uv[v * 3])]) vale *= (1 - suave(0.1, 0.4, m.pelo![v])) * suave(0.3, 0.6, mira);
      w[v] = vale * suave(0.1, 0.42, mira);
      // la de frente manda, menos donde mira tan de refilón que su dibujo saldría estirado: ahí, la de lado
      const deLado = suave(0.06, 0.4, mira) * mira * mira, o = m.oreja?.[v] ?? 0;
      const deFrente = (K > 1 ? 2.5 * suave(0.3, 0.68, mira) + 0.02 * suave(0.1, 0.3, mira) : suave(0.12, 0.5, mira)) * (0.55 + 0.45 * mira);
      p[v] = vale * (f.calidad ?? 1) * (n === op.frente ? deFrente + (0.12 * deLado - deFrente) * o : deLado);
    }
    ven.push(w);
    peso.push(p);
  });
  // comidos por el borde (lo de al lado de algo tapado tampoco se fía) y alisados sobre la malla
  // (la de frente, solo en el cuello, donde se imprimiría la sombra de la barbilla: en la cara lo tapado es el interior de la boca y de la nariz, y su
  // borde es justo lo que hay que enseñar)
  for (const w of [...ven, ...peso]) {
    const soloCuello = op.frente !== undefined && w === peso[op.frente];
    for (let it = 0; it < 2; it++) {
      const s = w.slice();
      for (let v = 0; v < nv; v++) if (!soloCuello || (m.cuello?.[v] ?? 0) > 0.3) for (let e = ini[v]; e < ini[v + 1]; e++) if (s[vec[e]] < w[v]) w[v] = Math.min(w[v], s[vec[e]] * 1.6);
    }
    for (let it = 0; it < 4; it++) {
      const s = w.slice();
      for (let v = 0; v < nv; v++) {
        if (!s[v]) continue; // lo que no se ve sigue sin verse
        let t = 0;
        for (let e = ini[v]; e < ini[v + 1]; e++) t += s[vec[e]];
        w[v] = 0.5 * s[v] + (0.5 * t) / Math.max(1, ini[v + 1] - ini[v]);
      }
    }
  }
  const visto = new Float32Array(nv);
  for (let v = 0; v < nv; v++) for (let k = 0; k < K; k++) visto[v] = Math.max(visto[v], ven[k][v]);

  // —— 2. la luz de cada foto: se quita una parte, y del pelo casi nada (ahí no se sabe qué es luz y qué es mechón) ——
  const colores = fotos.map((f, k) => {
    // el tono difuso en cada vértice que ve
    const c = new Float32Array(nv * 3);
    for (let v = 0; v < nv; v++) {
      if (!ven[k][v] && !peso[k][v]) continue;
      const p = proy(f.camara, pos, v);
      leer(B[k].bajo, B[k].W, B[k].H, 3, p[0], p[1], c, v * 3);
    }
    return c;
  });
  const luces = medirLuces(nor, ven, colores, m.lisa);
  // la de frente se queda con su color (solo se ajusta la exposición): las demás ya se igualarán a ella
  if (op.frente !== undefined) {
    const t = luces[op.frente].tinte, e = 0.3 * t[0] + 0.55 * t[1] + 0.15 * t[2];
    luces[op.frente].tinte = [e, e, e];
  }
  const matiz = colores.map((c, k) => colorDeLuz(nor, ven[k], c, m.lisa));
  const gana = luces.map((l, k) => {
    const g = new Float32Array(nv * 3);
    for (let v = 0; v < nv; v++) {
      const x = -quitar * (1 - 0.8 * (m.pelo?.[v] ?? 0)) * Math.log(Math.max(0.3, Math.min(2.5, luzEn(l.sh, nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]))));
      const [r, b] = matiz[k](nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]);
      for (let q = 0; q < 3; q++) g[v * 3 + q] = x + Math.log(luces[k].tinte[q]) - [0.8 * r, 0, 0.8 * b][q];
    }
    return g;
  });

  // —— 3. las demás fotos, igualadas a la de frente: donde se ven las dos se mide la diferencia de tono y se extiende con suavidad por toda la cabeza ——
  const orden = [op.frente ?? 0];
  const hecha = new Float32Array(nv * 3), cuanta = new Float32Array(nv);
  const suma = (k: number): void => {
    for (let v = 0; v < nv; v++) {
      const w = ven[k][v];
      if (!w) continue;
      for (let q = 0; q < 3; q++) hecha[v * 3 + q] += w * colores[k][v * 3 + q] * Math.exp(gana[k][v * 3 + q]);
      cuanta[v] += w;
    }
  };
  suma(orden[0]);
  while (orden.length < K) {
    // la siguiente, la que más comparte con las que ya están
    let mejor = -1, valor = -1;
    for (let k = 0; k < K; k++) {
      if (orden.includes(k)) continue;
      let c = 0;
      for (let v = 0; v < nv; v++) c += Math.min(1, cuanta[v]) * ven[k][v];
      if (c > valor) [mejor, valor] = [k, c];
    }
    const k = mejor, d = new Float32Array(nv * 3), w = new Float32Array(nv);
    for (let v = 0; v < nv; v++) {
      w[v] = Math.min(1, 2 * Math.min(cuanta[v], ven[k][v]));
      if (w[v] < 0.02) {
        w[v] = 0;
        continue;
      }
      for (let q = 0; q < 3; q++) d[v * 3 + q] = Math.max(-1, Math.min(1, Math.log((hecha[v * 3 + q] / cuanta[v] + 0.004) / (colores[k][v * 3 + q] * Math.exp(gana[k][v * 3 + q]) + 0.004))));
    }
    const e = extender(d, w, ini, vec);
    for (let i = 0; i < e.length; i++) gana[k][i] += e[i];
    suma(k);
    orden.push(k);
  }

  // —— 4. el tono de cada vértice, y el relleno de lo no visto ——
  const dePiel = igualar(m, peso, colores, gana, ini, vec, op.frente);
  coser(m, fotos, B, peso, gana, ini, vec);
  const luma = (c: ArrayLike<number>): number => 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
  const tono = new Float32Array(nv * 3), cuanto = new Float32Array(nv), detalle = new Float32Array(nv);
  for (let v = 0; v < nv; v++) {
    let s = 0, max = 0;
    for (let k = 0; k < K; k++) {
      const w = peso[k][v];
      if (!w) continue;
      for (let q = 0; q < 3; q++) tono[v * 3 + q] += w * colores[k][v * 3 + q] * Math.exp(gana[k][v * 3 + q]);
      s += w;
      max = Math.max(max, w);
    }
    if (s) for (let q = 0; q < 3; q++) tono[v * 3 + q] /= s;
    // con una sola foto no hay otra que enseñe los lados: lo que se ve muy de refilón es una raya de piel en sombra estirada, y vale más el relleno
    cuanto[v] = K > 1 ? suave(0.004, 0.07, max) : suave(0.03, 0.3, max);
    detalle[v] = cuanto[v] * (1 - (m.sinDetalle?.[v] ?? 0));
  }
  const otro = m.espejo ? reflejar(m.espejo, pos, tono, cuanto, ini, vec) : null;
  const seguida = rellenar(m, tono, cuanto, visto, ini, vec);
  // los agujeros que nadie ve (la nariz por dentro, detrás del lóbulo) son oscuros y rojizos, no del color de lo de alrededor
  if (m.luz)
    for (let v = 0; v < nv; v++) {
      const k = (1 - cuanto[v]) * (1 - suave(0.22, 0.7, m.luz[v]));
      for (let q = 0; q < 3; q++) tono[v * 3 + q] *= 1 - k * [0.78, 0.9, 0.92][q];
    }
  if (m.fijo) for (let v = 0; v < nv; v++) for (let q = 0; q < 3; q++) tono[v * 3 + q] += (m.fijo[v * 4 + q] - tono[v * 3 + q]) * m.fijo[v * 4 + 3];

  // —— 5. el atlas ——
  const color = new Uint8ClampedArray(L * L * 4);
  const relieve = new Uint8ClampedArray(L * L).fill(128);
  const px = new Float32Array(3), bj = new Float32Array(3), mk = new Float32Array(1);
  const w1 = new Float64Array(K), sal = new Float64Array(3), lin = [0, 0, 0], suya = [0, 0, 0];
  const hecho = new Uint8Array(L * L);
  let alto = 0;
  /** lo que enseñan las fotos en un punto del triángulo (i, j, h): deja el color en `sal` y el dibujo en `alto`, y dice cuánto se fía */
  const mirar = (i: number, j: number, h: number, a: number, b: number, c: number): number => {
    // el tono ya está igualado: cada píxel sale de una sola foto (la que mejor lo ve) y solo se funden en una franja estrecha
    let max = 0;
    for (let k = 0; k < K; k++) {
      const w = peso[k];
      w1[k] = Math.max(0, a * w[i] + b * w[j] + c * w[h]);
      max = Math.max(max, w1[k]);
    }
    const cu = max > 1e-5 ? Math.max(0, a * detalle[i] + b * detalle[j] + c * detalle[h]) : 0;
    let s1 = 0, fia = 0;
    alto = 0;
    sal.fill(0);
    if (cu <= 0.002) return 0;
    const P0 = a * pos[i * 3] + b * pos[j * 3] + c * pos[h * 3], P1 = a * pos[i * 3 + 1] + b * pos[j * 3 + 1] + c * pos[h * 3 + 1], P2 = a * pos[i * 3 + 2] + b * pos[j * 3 + 2] + c * pos[h * 3 + 2];
    for (let k = 0; k < K; k++) {
      const r = w1[k] / max;
      if (r < 0.55) continue;
      const { R, t: tt, f, u0, v0 } = fotos[k].camara;
      const Z = R[6] * P0 + R[7] * P1 + R[8] * P2 + tt[2];
      const u = (f * (R[0] * P0 + R[1] * P1 + R[2] * P2 + tt[0])) / Z + u0, v = (f * (R[3] * P0 + R[4] * P1 + R[5] * P2 + tt[1])) / Z + v0;
      const d = B[k], G = gana[k];
      leer(d.masc, d.W, d.H, 1, u, v, mk);
      const w = r ** 10 * (mk[0] + 1e-3);
      leerFino(d.base, d.W, d.H, u, v, px);
      leer(d.bajo, d.W, d.H, 3, u, v, bj);
      for (let q = 0; q < 3; q++) sal[q] += w * px[q] * Math.exp(a * G[i * 3 + q] + b * G[j * 3 + q] + c * G[h * 3 + q]);
      alto += w * Math.log((px[0] + px[1] + px[2] + 0.03) / (bj[0] + bj[1] + bj[2] + 0.03));
      fia += w * mk[0];
      s1 += w;
    }
    if (!s1) return 0;
    for (let q = 0; q < 3; q++) sal[q] /= s1;
    alto /= s1;
    return (cu * fia) / s1;
  };
  // lo que no enseña ninguna foto llevaría piel lisa como un plástico: se le ponen poros, tan marcados como los de la que sí se ve
  const grano = new Int8Array(L * L);
  const { uv, idxUv } = m;
  for (let t = 0; t < idx.length; t += 3) {
    const i = idx[t], j = idx[t + 1], h = idx[t + 2];
    const x0 = uv[idxUv[t] * 2] * L - 0.5, y0 = uv[idxUv[t] * 2 + 1] * L - 0.5;
    const x1 = uv[idxUv[t + 1] * 2] * L - 0.5, y1 = uv[idxUv[t + 1] * 2 + 1] * L - 0.5;
    const x2 = uv[idxUv[t + 2] * 2] * L - 0.5, y2 = uv[idxUv[t + 2] * 2 + 1] * L - 0.5;
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-9) continue;
    const ax = Math.max(0, Math.floor(Math.min(x0, x1, x2))), bx = Math.min(L - 1, Math.ceil(Math.max(x0, x1, x2)));
    const ay = Math.max(0, Math.floor(Math.min(y0, y1, y2))), by = Math.min(L - 1, Math.ceil(Math.max(y0, y1, y2)));
    const MARGEN = -0.75 / Math.max(1, Math.sqrt(Math.abs(area))); // medio píxel por fuera: que no asome el fondo en las costuras
    for (let y = ay; y <= by; y++)
      for (let x = ax; x <= bx; x++) {
        const a = ((x1 - x) * (y2 - y) - (x2 - x) * (y1 - y)) / area;
        const b = ((x2 - x) * (y0 - y) - (x0 - x) * (y2 - y)) / area;
        const c = 1 - a - b;
        if (a < MARGEN || b < MARGEN || c < MARGEN) continue;
        const o = y * L + x;
        const dentro = a >= 0 && b >= 0 && c >= 0;
        if (hecho[o] === 2 || (hecho[o] && !dentro)) continue;
        hecho[o] = dentro ? 2 : 1;
        let si = mirar(i, j, h, a, b, c);
        let dibujo = alto * si;
        for (let q = 0; q < 3; q++) {
          const base = a * tono[i * 3 + q] + b * tono[j * 3 + q] + c * tono[h * 3 + q];
          lin[q] = base + si * (sal[q] - base);
        }
        // lo que falta, del otro lado de la cara
        if (otro && m.espejo && si < 0.98) {
          const g = Math.min(1, 2 * (a * otro.cuanto[i] + b * otro.cuanto[j] + c * otro.cuanto[h]));
          const s2 = g > 0.01 ? (1 - si) * g * mirar(m.espejo[i], m.espejo[j], m.espejo[h], a, b, c) : 0;
          if (s2 > 0.002) {
            for (let q = 0; q < 3; q++) {
              const base = a * tono[i * 3 + q] + b * tono[j * 3 + q] + c * tono[h * 3 + q];
              lin[q] += s2 * (sal[q] * Math.exp(a * otro.dif[i * 3 + q] + b * otro.dif[j * 3 + q] + c * otro.dif[h * 3 + q]) - base);
            }
            dibujo += alto * s2;
            si += s2;
          }
        }
        const deCuello = m.cuello ? a * m.cuello[i] + b * m.cuello[j] + c * m.cuello[h] : 0;
        if (dePiel && deCuello > 0.02) {
          // el cuello recoge el color de la ropa y de las paredes: se le quita buena parte de lo que se aparta del de la piel (solo el matiz)
          for (let q = 0; q < 3; q++) suya[q] = a * dePiel[i * 3 + q] + b * dePiel[j * 3 + q] + c * dePiel[h * 3 + q];
          const l = luma(lin), lp = luma(suya), w = 0.65 * Math.min(1, deCuello) * suave(0.25, 0.55, l / lp);
          for (let q = 0; q < 3; q++) lin[q] += w * ((suya[q] * l) / lp - lin[q]);
        }
        for (let q = 0; q < 3; q++) color[o * 4 + q] = aSrgb(lin[q]);
        color[o * 4 + 3] = 255 * si;
        relieve[o] = 128 + 127 * Math.max(-1, Math.min(1, dibujo));
        const sinPelo = Math.max(0, Math.min(1, 1 - (a * (m.pelo?.[i] ?? 0) + b * (m.pelo?.[j] ?? 0) + c * (m.pelo?.[h] ?? 0))));
        const falta = (1 - si) * sinPelo * (1 - Math.max(0, a * (m.fijo?.[i * 4 + 3] ?? 0) + b * (m.fijo?.[j * 4 + 3] ?? 0) + c * (m.fijo?.[h * 4 + 3] ?? 0)));
        if (falta > 0.02) grano[o] = 127 * falta * poros(a * pos[i * 3] + b * pos[j * 3] + c * pos[h * 3], a * pos[i * 3 + 1] + b * pos[j * 3 + 1] + c * pos[h * 3 + 1], a * pos[i * 3 + 2] + b * pos[j * 3 + 2] + c * pos[h * 3 + 2]);
      }
  }
  const k = medirGrano(m, fotos, B, ven) / GRANO_POROS / 127;
  for (let o = 0; o < grano.length; o++) {
    if (!grano[o]) continue;
    const g = grano[o] * k;
    relieve[o] += 127 * g;
    for (let q = 0; q < 3; q++) color[o * 4 + q] *= 1 + 0.45 * g; // 0,45: de luz a sRGB
  }
  dilatar(color, relieve, hecho, L, 6);
  return { lado: L, color, relieve, visto, seguida, ven, luces };
}

/**
 * El pelo, el cuello y los lados de la cara salen con la luz que tuvieran (un lado en sombra, el otro contra la ventana): se llevan a medias al tono
 * típico de cada uno. Solo lo difuso: los mechones, los lunares y las manchas siguen igual. Lo que enseña la foto de frente no se toca. Devuelve el
 * tono típico de la piel en cada vértice.
 */
function igualar(m: MallaPiel, peso: Float32Array[], colores: Float32Array[], gana: Float32Array[], ini: Int32Array, vec: Int32Array, frente?: number): Float32Array | null {
  const nv = m.nor.length / 3;
  const t = new Float32Array(nv * 3), n = new Float32Array(nv);
  for (let v = 0; v < nv; v++) {
    for (let k = 0; k < peso.length; k++) {
      const w = peso[k][v];
      if (!w) continue;
      for (let q = 0; q < 3; q++) t[v * 3 + q] += w * colores[k][v * 3 + q] * Math.exp(gana[k][v * 3 + q]);
      n[v] += w;
    }
    if (n[v]) for (let q = 0; q < 3; q++) t[v * 3 + q] /= n[v];
  }
  const mediana = (si: (v: number) => boolean): number[] | null => {
    const l: number[] = [];
    for (let v = 0; v < nv; v++) if (n[v] > 0.15 && si(v)) l.push(v);
    if (l.length < 60) return null;
    return [0, 1, 2].map((q) => l.map((v) => t[v * 3 + q]).sort((a, b) => a - b)[l.length >> 1]);
  };
  // cuánto de lo que se ve en cada sitio sale de la foto de frente
  const cuota = (v: number): number => (frente === undefined || !n[v] ? 1 : suave(0.25, 0.8, peso[frente][v] / n[v]));
  const pelo = mediana((v) => (m.pelo?.[v] ?? 0) > 0.85), piel = mediana((v) => m.lisa[v] > 0.6 && cuota(v) > 0.5) ?? mediana((v) => m.lisa[v] > 0.6);
  // una cabeza rapada es más gris que la cara: por detrás se iguala con lo que de ella se ve bien por delante
  const craneo = mediana((v) => (m.cuero?.[v] ?? 0) > 0.7 && (m.pelo?.[v] ?? 0) < 0.15 && (m.cuello?.[v] ?? 0) < 0.1);
  const tipica = piel && Float32Array.from({ length: nv * 3 }, (_, i) => piel[i % 3] + (craneo ? (m.cuero?.[Math.floor(i / 3)] ?? 0) * (craneo[i % 3] - piel[i % 3]) : 0));
  // junto a lo que no se ha visto se iguala casi del todo: si no, se nota dónde acaba la foto y empieza el relleno
  const ciegos: number[] = [];
  for (let v = 0; v < nv; v++) if (n[v] < 0.15 && (m.pelo?.[v] ?? 0) > 0.5) ciegos.push(v);
  const lejos = lejosDe(m.pos, ini, vec, ciegos, 0.5);
  const e = new Float32Array(nv * 3);
  for (let v = 0; v < nv; v++) {
    if (!n[v]) continue;
    const p = m.pelo?.[v] ?? 0, c = (m.cuello?.[v] ?? 0) * (1 - p);
    const que = p > c ? pelo : tipica?.subarray(v * 3, v * 3 + 3);
    const l = t[v * 3 + 1];
    if (!que || Math.max(p, c) < 0.05) continue;
    // en el cuello, lo que es barba o sombra cerrada se queda como está
    const si = p > c ? suave(0.5, 0.95, p) : c * suave(0.3, 0.6, l / que[1]);
    const claro = Math.max(-0.9, Math.min(0.9, Math.log((que[1] + 0.003) / (l + 0.003))));
    for (let q = 0; q < 3; q++) e[v * 3 + q] = si * ((p > c ? 0.5 + 0.45 * suave(0.42, 0.08, lejos[v]) : 0.7) * claro + (p > c ? 0.7 : 0.85) * Math.max(-0.6, Math.min(0.6, Math.log((que[q] + 0.003) / (t[v * 3 + q] + 0.003)) - claro)));
  }
  // los lados de la cara: se mide en la piel lisa y se extiende a la oreja y a la barba, que llevan la misma luz pero otro color
  if (piel && frente !== undefined && peso.length > 1) {
    const d = new Float32Array(nv * 3), w = new Float32Array(nv);
    // junto al pelo, no: un degradado o una patilla rapada son grises de verdad, no por la luz
    const conPelo: number[] = [];
    for (let v = 0; v < nv; v++) if ((m.pelo?.[v] ?? 0) > 0.25) conPelo.push(v);
    const alPelo = lejosDe(m.pos, ini, vec, conPelo, 0.4);
    for (let v = 0; v < nv; v++) {
      if (!n[v]) continue;
      const f = cuota(v), l = (1 - f) * suave(0.2, 0.8, m.lisa[v]) * suave(0.1, 0.2, alPelo[v]);
      w[v] = f + l;
      if (w[v] < 0.02 || !l) continue;
      const claro = Math.max(-0.6, Math.min(0.6, Math.log((piel[1] + 0.003) / (t[v * 3 + 1] + 0.003))));
      for (let q = 0; q < 3; q++) d[v * 3 + q] = (l / w[v]) * (0.6 * claro + 0.85 * Math.max(-0.5, Math.min(0.5, Math.log((piel[q] + 0.003) / (t[v * 3 + q] + 0.003)) - claro)));
    }
    const x = extender(d, w, ini, vec);
    for (let v = 0; v < nv; v++) {
      const k = (1 - (m.pelo?.[v] ?? 0)) * (1 - (m.cuello?.[v] ?? 0));
      for (let q = 0; q < 3; q++) e[v * 3 + q] += k * x[v * 3 + q];
    }
  }
  // suave: que la corrección no dibuje nada por sí misma
  let x = e;
  for (let it = 0; it < 14; it++) {
    const y = new Float32Array(nv * 3);
    for (let v = 0; v < nv; v++) {
      const g = Math.max(1, ini[v + 1] - ini[v]);
      for (let q = 0; q < 3; q++) {
        let a = 0;
        for (let i = ini[v]; i < ini[v + 1]; i++) a += x[vec[i] * 3 + q];
        y[v * 3 + q] = 0.4 * x[v * 3 + q] + (0.6 * a) / g;
      }
    }
    x = y;
  }
  for (const g of gana) for (let i = 0; i < g.length; i++) g[i] += x[i];
  return tipica;
}

/**
 * Las costuras. A los lados de la nariz o en la mandíbula la foto de frente llega a la línea en sombra y la de lado, a plena luz: con el tono difuso ya
 * igualado aún se ve dónde empalman. Ahí se compara lo que enseña cada una en un corrillo de piel de unos milímetros y todas ceden hacia el término
 * medio; al alejarse de la línea, la corrección se deshace.
 */
function coser(m: MallaPiel, fotos: FotoPiel[], B: Bandas[], peso: Float32Array[], gana: Float32Array[], ini: Int32Array, vec: Int32Array): void {
  const nv = m.nor.length / 3, K = fotos.length;
  if (K < 2) return;
  const d = fotos.map(() => new Float32Array(nv * 3)), w = new Float32Array(nv);
  const px = new Float32Array(3), lee = (k: number, v: number): Float32Array => {
    const p = proy(fotos[k].camara, m.pos, v);
    leer(B[k].base, B[k].W, B[k].H, 3, p[0], p[1], px);
    return px;
  };
  for (let v = 0; v < nv; v++) {
    const max = peso.reduce((a, p) => Math.max(a, p[v]), 0);
    const quien = max > 0.01 ? peso.map((p, k) => [k, p[v] / max]).filter(([, r]) => r > 0.4) : [];
    if (quien.length < 2) continue;
    let dibujo = 0;
    const tonos = quien.map(([k]) => {
      const s = [0, 0, 0];
      let n = 0, min = Infinity, mas = 0;
      for (let e = ini[v] - 1; e < ini[v + 1]; e++) {
        const u = e < ini[v] ? v : vec[e];
        if (!peso[k][u]) continue;
        const c = lee(k, u), f = e < ini[v] ? 2 : 1;
        for (let q = 0; q < 3; q++) s[q] += f * c[q];
        n += f;
        min = Math.min(min, c[1]);
        mas = Math.max(mas, c[1]);
      }
      dibujo = Math.max(dibujo, Math.log((mas + 0.01) / (min + 0.01)));
      return s.map((x, q) => Math.log(x / n + 0.004) + gana[k][v * 3 + q]);
    });
    const a = quien.map(([, r]) => r * r), sa = a.reduce((x, y) => x + y, 0), segunda = quien.map(([, r]) => r).sort((x, y) => y - x)[1];
    // en el pelo, en los ojos y donde hay dibujo (una ceja corrida un milímetro ya parece otro tono) no se toca
    w[v] = suave(0.45, 0.9, segunda) * (1 - (m.pelo?.[v] ?? 0)) * (1 - Math.max(0, Math.min(1, m.fijo?.[v * 4 + 3] ?? 0))) * suave(0.9, 0.4, dibujo);
    for (let q = 0; q < 3; q++) {
      const c = tonos.reduce((s, t, i) => s + a[i] * t[q], 0) / sa;
      quien.forEach(([k], i) => (d[k][v * 3 + q] = Math.max(-0.5, Math.min(0.5, c - tonos[i][q]))));
    }
  }
  // se deshace en unos cuatro vértices: cosa de un centímetro
  const FRENO = 0.19, DATO = 6;
  d.forEach((dk, k) => {
    const x = new Float32Array(nv * 3);
    for (let it = 0; it < 40; it++)
      for (let i = 0; i < nv; i++) {
        const v = it % 2 ? nv - 1 - i : i, p = DATO * w[v], t = ini[v + 1] - ini[v] + p + FRENO;
        for (let q = 0; q < 3; q++) {
          let s = p * dk[v * 3 + q];
          for (let e = ini[v]; e < ini[v + 1]; e++) s += x[vec[e] * 3 + q];
          x[v * 3 + q] = s / t;
        }
      }
    for (let i = 0; i < x.length; i++) gana[k][i] += x[i];
  });
}

/**
 * De qué color es la luz según por dónde llega (una ventana a un lado y una bombilla al otro dejan media cara azulada y media naranja): una recta
 * por cada eje, en logaritmos, sobre la piel lisa. Devuelve lo que se desvía el rojo y el azul respecto al verde, con media 0.
 */
function colorDeLuz(nor: ArrayLike<number>, ve: Float32Array, c: Float32Array, lisa: ArrayLike<number>): (x: number, y: number, z: number) => [number, number] {
  const A = new Float64Array(16), b = [new Float64Array(4), new Float64Array(4)];
  let n = 0;
  for (let v = 0; v < ve.length; v++) {
    const w = ve[v] * lisa[v];
    if (w < 0.05 || c[v * 3 + 1] < 0.01) continue;
    const s = [1, nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]];
    const y = [Math.log((c[v * 3] + 0.004) / (c[v * 3 + 1] + 0.004)), Math.log((c[v * 3 + 2] + 0.004) / (c[v * 3 + 1] + 0.004))];
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j <= i; j++) A[i * 4 + j] += w * s[i] * s[j];
      for (let e = 0; e < 2; e++) b[e][i] += w * s[i] * y[e];
    }
    n += w;
  }
  if (n < 50) return () => [0, 0];
  const medias = [1, 2, 3].map((i) => A[i * 4] / n);
  for (let i = 1; i < 4; i++) A[i * 5] += 0.03 * n;
  const x = b.map((e) => cholesky(A.slice(), e, 4));
  return (nx, ny, nz) => {
    const d = [nx - medias[0], ny - medias[1], nz - medias[2]];
    return x.map((e) => (e ? Math.max(-0.5, Math.min(0.5, e[1] * d[0] + e[2] * d[1] + e[3] * d[2])) : 0)) as [number, number];
  };
}

/** Extiende un dato (3 por vértice) que solo se sabe en algunos sitios (`w`) al resto de la malla, sin saltos; lejos, tiende a la media. */
function extender(d: Float32Array, w: Float32Array, ini: Int32Array, vec: Int32Array): Float32Array {
  const nv = w.length;
  const media = [0, 0, 0];
  let n = 0;
  for (let v = 0; v < nv; v++) {
    for (let q = 0; q < 3; q++) media[q] += w[v] * d[v * 3 + q];
    n += w[v];
  }
  const x = new Float32Array(nv * 3);
  if (n < 1) return x;
  for (let q = 0; q < 3; q++) media[q] /= n;
  for (let v = 0; v < nv; v++) for (let q = 0; q < 3; q++) x[v * 3 + q] = w[v] * d[v * 3 + q] + (1 - w[v]) * media[q];
  const FRENO = 0.004, DATO = 0.5, MAS = 1.6;
  for (let it = 0; it < 260; it++)
    for (let i = 0; i < nv; i++) {
      const v = it % 2 ? nv - 1 - i : i;
      const g = ini[v + 1] - ini[v];
      let a = 0, b = 0, c = 0;
      for (let e = ini[v]; e < ini[v + 1]; e++) {
        const u = vec[e] * 3;
        a += x[u];
        b += x[u + 1];
        c += x[u + 2];
      }
      const p = DATO * w[v], t = g + p + FRENO;
      x[v * 3] += MAS * ((a + p * d[v * 3] + FRENO * media[0]) / t - x[v * 3]);
      x[v * 3 + 1] += MAS * ((b + p * d[v * 3 + 1] + FRENO * media[1]) / t - x[v * 3 + 1]);
      x[v * 3 + 2] += MAS * ((c + p * d[v * 3 + 2] + FRENO * media[2]) / t - x[v * 3 + 2]);
    }
  return x;
}

function proy(c: Camara, pos: ArrayLike<number>, v: number): [number, number] {
  const { R, t, f, u0, v0 } = c;
  const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
  const d = R[6] * x + R[7] * y + R[8] * z + t[2];
  return [(f * (R[0] * x + R[1] * y + R[2] * z + t[0])) / d + u0, (f * (R[3] * x + R[4] * y + R[5] * z + t[1])) / d + v0];
}

/**
 * La luz de cada foto, como armónicos esféricos sobre la normal (la misma para los tres colores) y un tinte (balance de blancos y
 * exposición). Se parte de que la piel lisa es de un color parejo; después ese color se deja variar despacio por la cara con lo que dicen
 * todas las fotos a la vez.
 */
export function medirLuces(nor: ArrayLike<number>, peso: ArrayLike<number>[], colores: ArrayLike<number>[], lisa: ArrayLike<number>): { sh: number[]; tinte: number[] }[] {
  const nv = nor.length / 3;
  const K = peso.length;
  const luma = (c: ArrayLike<number>, v: number): number => 0.3 * c[v * 3] + 0.55 * c[v * 3 + 1] + 0.15 * c[v * 3 + 2];
  const rho = new Float64Array(nv).fill(1);
  const sh = peso.map(() => [1, 0, 0, 0, 0, 0, 0, 0, 0]);
  const s = new Float64Array(9);
  for (let vuelta = 0; vuelta < 4; vuelta++) {
    for (let k = 0; k < K; k++) {
      // mínimos cuadrados con pesos que se van quitando de encima las manchas, la barba mal marcada y las sombras
      const usa: number[] = [];
      for (let v = 0; v < nv; v++) if (peso[k][v] > 0.02 && lisa[v] > 0.3) usa.push(v);
      if (usa.length < 60) {
        // casi no se ve piel lisa: solo la exposición
        let a = 0, b = 0;
        for (let v = 0; v < nv; v++) if (peso[k][v] > 0.02) { a += luma(colores[k], v); b++; }
        sh[k] = [b ? a / b : 1, 0, 0, 0, 0, 0, 0, 0, 0];
        continue;
      }
      let sol = sh[k];
      for (let it = 0; it < 6; it++) {
        const A = new Float64Array(81), b = new Float64Array(9);
        const media = usa.reduce((x, v) => x + luma(colores[k], v), 0) / usa.length;
        for (const v of usa) {
          const y = luma(colores[k], v);
          armonicos(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2], s);
          const r = it || vuelta ? (y - rho[v] * luzEn(sol, nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2])) / media : 0;
          const w = (Math.min(1, peso[k][v] * 4) * lisa[v]) / (1 + (r / 0.18) ** 2) ** 2;
          for (let i = 0; i < 9; i++) {
            b[i] += w * rho[v] * s[i] * y;
            for (let j = 0; j <= i; j++) A[i * 9 + j] += w * rho[v] * rho[v] * s[i] * s[j];
          }
        }
        // los de segundo orden, con freno: con una foto de frente no se ven todas las direcciones
        for (let i = 1; i < 9; i++) A[i * 9 + i] += usa.length * (i < 4 ? 0.002 : 0.02);
        const x = cholesky(A, b, 9);
        if (!x) break;
        sol = Array.from(x);
      }
      sh[k] = sol;
    }
    if (K > 1 && vuelta < 3) {
      // el color propio de cada punto: lo que queda al quitar la luz, con todas las fotos, y sin alejarse mucho de un tono parejo
      for (let v = 0; v < nv; v++) {
        let a = 0.15, b = 0.15;
        for (let k = 0; k < K; k++) {
          const w = peso[k][v];
          if (!w || lisa[v] <= 0.3) continue;
          a += w * (luma(colores[k], v) / Math.max(0.02, luzEn(sh[k], nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2])));
          b += w;
        }
        rho[v] = Math.max(0.6, Math.min(1.5, a / b));
      }
    }
  }
  // el tinte: cada foto, llevada al color de la piel de la primera que más piel ve; y la luz, a media 1
  const tonos = peso.map((w, k) => {
    const t = [0, 0, 0];
    let n = 0;
    for (let v = 0; v < nv; v++) {
      const p = w[v] * lisa[v];
      if (p < 0.02) continue;
      const g = 1 / Math.max(0.02, luzEn(sh[k], nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]));
      for (let q = 0; q < 3; q++) t[q] += p * colores[k][v * 3 + q] * g;
      n += p;
    }
    return { t: n ? t.map((x) => x / n) : [1, 1, 1], n };
  });
  // la referencia: la media de todas, pesada por la piel que ven; la exposición, la de la piel bien iluminada (luma 0,36 en lineal ≈ sRGB 160)
  const ref = [0, 0, 0];
  let total = 0;
  for (const { t, n } of tonos) {
    for (let q = 0; q < 3; q++) ref[q] += t[q] * n;
    total += n;
  }
  for (let q = 0; q < 3; q++) ref[q] = total ? ref[q] / total : 1;
  const lumaRef = 0.3 * ref[0] + 0.55 * ref[1] + 0.15 * ref[2] || 1;
  // el nivel medio de luz de las fotos, para que la piel salga con la claridad con la que se ve en ellas
  let claro = 0, nc = 0;
  for (let k = 0; k < K; k++) for (let v = 0; v < nv; v++) {
    const p = peso[k][v] * lisa[v];
    if (p < 0.02) continue;
    claro += p * luma(colores[k], v);
    nc += p;
  }
  const nivel = nc ? Math.max(0.2, Math.min(0.5, claro / nc)) : 0.36;
  return sh.map((a, k) => {
    // la luz media sobre lo que ve esta foto, a 1; lo que sobra, al tinte
    let l = 0, n = 0;
    for (let v = 0; v < nv; v++) {
      const p = peso[k][v] * lisa[v];
      if (p < 0.02) continue;
      l += p * luzEn(a, nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]);
      n += p;
    }
    const media = n ? l / n : a[0];
    const tinte = [0, 1, 2].map((q) => ((ref[q] / lumaRef) * nivel) / Math.max(1e-3, tonos[k].t[q] * media));
    return { sh: a.map((x) => x / media), tinte };
  });
}

/**
 * Lo que solo se ha visto de un lado, para el otro: cambia `tono` y `cuanto` y devuelve cuánto se ha copiado en cada vértice y la diferencia de
 * color entre los dos lados (en logaritmos; se mide donde se ven los dos y se extiende), para que no quede un escalón.
 */
function reflejar(espejo: ArrayLike<number>, pos: ArrayLike<number>, tono: Float32Array, cuanto: Float32Array, ini: Int32Array, vec: Int32Array): { cuanto: Float32Array; dif: Float32Array } {
  const nv = cuanto.length;
  const t0 = tono.slice(), c0 = cuanto.slice();
  // solo lo que en el otro lado se ve con holgura: en el borde de lo que enseña una foto la piel sale estirada y con el brillo del contraluz
  const ciegos: number[] = [];
  for (let v = 0; v < nv; v++) if (c0[v] < 0.5) ciegos.push(v);
  const dentro = lejosDe(pos, ini, vec, ciegos, 0.2);
  const copia = Float32Array.from(c0, (c, v) => (1 - c) * suave(0.06, 0.15, dentro[espejo[v]]));
  const d = new Float32Array(nv * 3), w = new Float32Array(nv);
  for (let v = 0; v < nv; v++) {
    const u = espejo[v];
    w[v] = u === v ? 0 : suave(0.6, 1, Math.min(c0[v], c0[u]));
    if (w[v]) for (let q = 0; q < 3; q++) d[v * 3 + q] = Math.max(-0.5, Math.min(0.5, Math.log((t0[v * 3 + q] + 0.01) / (t0[u * 3 + q] + 0.01))));
  }
  const dif = extender(d, w, ini, vec);
  for (let v = 0; v < nv; v++) {
    if (copia[v] < 0.01) continue;
    const u = espejo[v], s = c0[v] + copia[v];
    for (let q = 0; q < 3; q++) tono[v * 3 + q] = (c0[v] * t0[v * 3 + q] + copia[v] * t0[u * 3 + q] * Math.exp(dif[v * 3 + q])) / s;
    cuanto[v] = s;
  }
  return { cuanto: copia, dif };
}

/** Ruido suave (−1 a 1) en el espacio: sobre la piel, y no sobre la imagen, que la estira por detrás. */
function ruido(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const s = (t: number): number => t * t * (3 - 2 * t), a = s(x - i), b = s(y - j), c = s(z - k);
  let n = 0;
  for (let e = 0; e < 8; e++) {
    let h = Math.imul(i + (e & 1), 374761393) + Math.imul(j + ((e >> 1) & 1), 668265263) + Math.imul(k + (e >> 2), 1440662683);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    n += (e & 1 ? a : 1 - a) * (e & 2 ? b : 1 - b) * (e & 4 ? c : 1 - c) * (((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1);
  }
  return n;
}

/** Los poros en un punto de la piel: dos tamaños (1 y 2,5 mm). */
const poros = (x: number, y: number, z: number): number => 0.55 * ruido(x * 185, y * 185, z * 185) + 0.45 * ruido(x * 79 + 9, y * 79, z * 79);

/**
 * Lo marcado que está el grano de la piel en las fotos (en logaritmos): en cada punto liso que se ve bien, lo que se aparta de los cuatro que tiene a
 * un milímetro. Vale el del medio: los lunares y la barba de tres días no son grano.
 */
function medirGrano(m: MallaPiel, fotos: FotoPiel[], B: Bandas[], ven: Float32Array[]): number {
  const l: number[] = [], px = new Float32Array(3);
  fotos.forEach(({ camara }, k) => {
    const paso = (PASO_GRANO * camara.f) / Math.hypot(...centro(camara));
    const claro = (x: number, y: number): number => {
      leer(B[k].base, B[k].W, B[k].H, 3, x, y, px);
      return px[0] + px[1] + px[2] + 0.01;
    };
    for (let v = 0; v < ven[k].length; v++) {
      if (ven[k][v] < 0.6 || m.lisa[v] < 0.8) continue;
      const [x, y] = proy(camara, m.pos, v);
      l.push(Math.abs(Math.log((4 * claro(x, y)) / (claro(x - paso, y) + claro(x + paso, y) + claro(x, y - paso) + claro(x, y + paso)))));
    }
  });
  return l.length ? Math.min(0.03, l.sort((a, b) => a - b)[l.length >> 1]) : 0.005;
}
const PASO_GRANO = 0.006;
/** lo mismo, medido en `poros` */
const GRANO_POROS = 0.145;

/** El tono que le toca a cada vértice por la piel que se ve a su alrededor: la media de toda la bien vista, contando mucho más la más cercana. */
function deCerca(m: MallaPiel, tono: Float32Array, k: Float32Array, visto: Float32Array): Float32Array {
  const { pos } = m, s = tono.slice();
  const vale = Float32Array.from(k, (x, v) => x * visto[v] * (1 - Math.min(1, (m.barba?.[v] ?? 0) + 2 * (m.oreja?.[v] ?? 0) + Math.max(0, m.fijo?.[v * 4 + 3] ?? 0))));
  const buenas = Array.from(vale.keys()).filter((v) => vale[v] > 0.1);
  // con unos cientos, repartidas, sobra
  const salto = Math.max(1, Math.floor(buenas.length / 500)), muestra = buenas.filter((_, i) => i % salto === 0);
  if (muestra.length < 20) return s.map((_, i) => muestra.length ? tono[muestra[0] * 3 + (i % 3)] : 0.3);
  for (let v = 0; v < k.length; v++) {
    if (k[v] > 0.98) continue;
    let a = 0, b = 0, c = 0, n = 0;
    for (const u of muestra) {
      const w = vale[u] / ((pos[u * 3] - pos[v * 3]) ** 2 + (pos[u * 3 + 1] - pos[v * 3 + 1]) ** 2 + (pos[u * 3 + 2] - pos[v * 3 + 2]) ** 2 + 0.004) ** 2;
      a += w * tono[u * 3];
      b += w * tono[u * 3 + 1];
      c += w * tono[u * 3 + 2];
      n += w;
    }
    s[v * 3] = a / n;
    s[v * 3 + 1] = b / n;
    s[v * 3 + 2] = c / n;
  }
  return s;
}

/**
 * Lo que no ha visto ninguna foto toma el color de alrededor, siguiendo la superficie (difusión). Piel y pelo, cada uno por su lado: cada vértice
 * acaba con los dos tonos y se queda la mezcla que le toca, así la nuca pasa de pelo a piel sin escalón. Los huecos pequeños entre lo visto (junto a
 * la oreja) se llenan sin más con lo que los rodea.
 */
function rellenar(m: MallaPiel, tono: Float32Array, cuanto: Float32Array, visto: Float32Array, ini: Int32Array, vec: Int32Array): Float32Array {
  const nv = cuanto.length, { pelo, oreja } = m;
  const seguida = new Float32Array(nv);
  const faltan: number[] = [];
  for (let v = 0; v < nv; v++) if (cuanto[v] < 0.999) faltan.push(v);
  const dos = [0, 1].map((clase) => {
    // cuánto vale cada vértice visto como muestra de esta clase
    const k = new Float32Array(nv);
    const media = [0, 0, 0];
    let n = 0;
    for (let v = 0; v < nv; v++) {
      const p = pelo?.[v] ?? 0;
      k[v] = cuanto[v] * (clase ? suave(0.55, 0.9, p) : 1 - suave(0.1, 0.45, p));
      for (let q = 0; q < 3; q++) media[q] += k[v] * tono[v * 3 + q];
      n += k[v];
    }
    if (n < 1) return null;
    for (let q = 0; q < 3; q++) media[q] /= n;
    // lejos de lo visto: el pelo, como el resto del pelo; la piel, como la que se ve más cerca (una cabeza rapada no es del color de la mejilla)
    const lejos = clase ? Float32Array.from({ length: nv * 3 }, (_, i) => media[i % 3]) : deCerca(m, tono, k, visto);
    const x = new Float32Array(nv * 3);
    for (let v = 0; v < nv; v++) for (let q = 0; q < 3; q++) x[v * 3 + q] = k[v] * tono[v * 3 + q] + (1 - k[v]) * lejos[v * 3 + q];
    for (let it = 0; it < 300; it++)
      for (let i = 0; i < nv; i++) {
        const v = it % 2 ? nv - 1 - i : i;
        if (k[v] > 0.98) continue;
        const g = ini[v + 1] - ini[v];
        let a = 0, b = 0, c = 0;
        for (let e = ini[v]; e < ini[v + 1]; e++) {
          const u = vec[e] * 3;
          a += x[u];
          b += x[u + 1];
          c += x[u + 2];
        }
        const p = k[v], FRENO = 0.003;
        x[v * 3] = p * tono[v * 3] + (1 - p) * ((a + FRENO * lejos[v * 3]) / (g + FRENO));
        x[v * 3 + 1] = p * tono[v * 3 + 1] + (1 - p) * ((b + FRENO * lejos[v * 3 + 1]) / (g + FRENO));
        x[v * 3 + 2] = p * tono[v * 3 + 2] + (1 - p) * ((c + FRENO * lejos[v * 3 + 2]) / (g + FRENO));
      }
    return x;
  });
  const piel = dos[0] ?? dos[1], cabello = dos[1] ?? dos[0];
  if (!piel || !cabello) return seguida;
  // el tono típico del pelo: la mediana de lo que se ha visto bien
  const vistos: number[] = [];
  for (let v = 0; v < nv; v++) if (cuanto[v] > 0.9 && (pelo?.[v] ?? 0) > 0.85) vistos.push(v);
  vistos.sort((a, b) => tono[a * 3 + 1] - tono[b * 3 + 1]);
  const enMedio = vistos.slice(Math.floor(vistos.length * 0.3), Math.ceil(vistos.length * 0.6));
  const tipico = [0, 1, 2].map((q) => (enMedio.length ? enMedio.reduce((s, v) => s + tono[v * 3 + q], 0) / enMedio.length : 0.06));
  // lo de al lado: el tono visto más cerca (tres colores y cuánto pesa), que se apaga con la distancia
  let junto = new Float32Array(nv * 4);
  for (let v = 0; v < nv; v++) {
    const k = cuanto[v] * (1 - suave(0.1, 0.4, oreja?.[v] ?? 0)) * (0.1 + 0.9 * suave(0.02, 0.3, pelo?.[v] ?? 0));
    for (let q = 0; q < 3; q++) junto[v * 4 + q] = k * tono[v * 3 + q];
    junto[v * 4 + 3] = k;
  }
  for (let it = 0; it < 36; it++) {
    const y = new Float32Array(nv * 4);
    for (let v = 0; v < nv; v++) {
      const g = Math.max(1, ini[v + 1] - ini[v]);
      for (let q = 0; q < 4; q++) {
        let a = 0;
        for (let e = ini[v]; e < ini[v + 1]; e++) a += junto[vec[e] * 4 + q];
        y[v * 4 + q] = 0.4 * junto[v * 4 + q] + (0.6 * a) / g;
      }
    }
    junto = y;
  }
  // (solo en lo que queda lejos de lo visto: en un hueco pequeño, como el de encima de la oreja, vale más lo de al lado)
  const apartado = lejosDe(m.pos, ini, vec, Array.from(cuanto.keys()).filter((v) => cuanto[v] > 0.5), 0.2);
  const cerrada = m.barba && m.canon ? seguirBarba(m, m.barba, m.canon, tono, cuanto, tipico) : null;
  for (const v of faltan) {
    // entre pelo ralo lo que asoma es cuero cabelludo en sombra, no piel limpia
    const p = suave(0.04, 0.6, pelo?.[v] ?? 0), k = cuanto[v];
    if (cerrada) seguida[v] = cerrada.cuanto[v] * (1 - k) * suave(0.02, 0.08, apartado[v]);
    const j = junto[v * 4 + 3], c = suave(0.01, 0.12, j) * suave(0.05, 0.3, pelo?.[v] ?? 0);
    for (let q = 0; q < 3; q++) {
      let x = (1 - p) * piel[v * 3 + q] + p * (0.3 * cabello[v * 3 + q] + 0.7 * tipico[q]);
      x += c * (junto[v * 4 + q] / Math.max(1e-6, j) - x);
      if (cerrada) x += seguida[v] * (Math.min(x, cerrada.tono[q]) - x);
      tono[v * 3 + q] = k * tono[v * 3 + q] + (1 - k) * x;
    }
  }
  return seguida;
}

/**
 * Cuánta barba le toca a lo que no se ha visto y de qué color: si donde se acaba lo que enseñan las fotos hay barba cerrada, sigue hasta la patilla,
 * con la raya de la mejilla subiendo desde la altura que lleva ahí. Quien va afeitado, o solo lleva perilla, se queda sin ella.
 */
function seguirBarba(m: MallaPiel, barba: ArrayLike<number>, canon: ArrayLike<number>, tono: Float32Array, cuanto: Float32Array, cabeza: number[]): { cuanto: Float32Array; tono: number[] } | null {
  const nv = cuanto.length;
  const claro = (v: number): number => 0.3 * tono[v * 3] + 0.55 * tono[v * 3 + 1] + 0.15 * tono[v * 3 + 2];
  const lisas: number[] = [], suya: number[] = [];
  for (let v = 0; v < nv; v++) {
    if (cuanto[v] < 0.9) continue;
    if (m.lisa[v] > 0.8) lisas.push(claro(v));
    if (barba[v] > 0.6) suya.push(v);
  }
  if (lisas.length < 40 || suya.length < 40) return null;
  const piel = lisas.sort((a, b) => a - b)[lisas.length >> 1];
  const cerrada = (v: number): boolean => claro(v) < 0.4 * piel;
  // el último trozo de mandíbula que se ve, yendo hacia la oreja
  const z = (v: number): number => canon[v * 3 + 2], y = (v: number): number => canon[v * 3 + 1];
  const deLado = suya.filter((v) => y(v) > -0.12 && y(v) < 0.1 && Math.abs(canon[v * 3]) > 0.15).sort((a, b) => z(a) - z(b));
  if (deLado.length < 20) return null;
  const fin = z(deLado[Math.floor(deLado.length * 0.02)]);
  const ultimo = deLado.filter((v) => z(v) < fin + 0.07), conBarba = ultimo.filter(cerrada).map(y).sort((a, b) => a - b);
  if (conBarba.length < 0.2 * ultimo.length) return null;
  const alta = conBarba[Math.floor(conBarba.length * 0.92)];
  // el color, el de la mitad más oscura: en la otra se cuela piel entre los pelos
  const oscuras = suya.filter(cerrada).sort((a, b) => claro(a) - claro(b));
  const usa = oscuras.slice(Math.floor(oscuras.length * 0.1), Math.ceil(oscuras.length * 0.5));
  // y a medias con el matiz del pelo de la cabeza, que no tiene piel detrás
  const t = [0, 1, 2].map((q) => usa.reduce((a, v) => a + tono[v * 3 + q], 0) / usa.length);
  const luz = (c: number[]): number => 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
  return {
    tono: t.map((x, q) => 0.8 * (0.5 * x + (0.5 * cabeza[q] * luz(t)) / Math.max(1e-4, luz(cabeza)))),
    cuanto: Float32Array.from({ length: nv }, (_, v) => {
      const raya = alta + (0.3 - alta) * Math.max(0, Math.min(1, (fin + 0.06 - z(v)) / Math.max(0.05, fin)));
      const cara = suave(0.1, 0.7, barba[v]) * suave(-0.03, 0.03, raya - y(v)) * suave(-0.05, 0.02, z(v) + 0.3 * Math.max(0, y(v))) * suave(-0.3, -0.18, y(v));
      return Math.max(cara, 0.9 * patilla(canon[v * 3], y(v), z(v)) * (1 - suave(0.1, 0.5, m.oreja?.[v] ?? 0)));
    }),
  };
}

/** Alarga los bordes de cada isla del atlas unos píxeles hacia fuera: al reducir la imagen en la tarjeta no se cuela el fondo. */
function dilatar(color: Uint8ClampedArray, relieve: Uint8ClampedArray, hecho: Uint8Array, L: number, veces: number): void {
  let borde: number[] = [];
  for (let o = 0; o < L * L; o++) {
    if (hecho[o]) continue;
    const x = o % L;
    if ((x > 0 && hecho[o - 1]) || (x < L - 1 && hecho[o + 1]) || hecho[o - L] || hecho[o + L]) borde.push(o);
  }
  for (let it = 0; it < veces && borde.length; it++) {
    const sig: number[] = [];
    const listos: number[] = [];
    for (const o of borde) {
      if (hecho[o]) continue;
      const x = o % L;
      let n = 0, r = 0, g = 0, b = 0, h = 0;
      for (const [vale, u] of [[x > 0, o - 1], [x < L - 1, o + 1], [o >= L, o - L], [o < L * (L - 1), o + L]] as [boolean, number][]) {
        if (!vale || !hecho[u]) continue;
        n++;
        r += color[u * 4];
        g += color[u * 4 + 1];
        b += color[u * 4 + 2];
        h += relieve[u];
      }
      if (!n) continue;
      color[o * 4] = r / n;
      color[o * 4 + 1] = g / n;
      color[o * 4 + 2] = b / n;
      relieve[o] = h / n;
      listos.push(o);
    }
    for (const o of listos) hecho[o] = 1;
    for (const o of listos) {
      const x = o % L;
      if (x > 0 && !hecho[o - 1]) sig.push(o - 1);
      if (x < L - 1 && !hecho[o + 1]) sig.push(o + 1);
      if (o >= L && !hecho[o - L]) sig.push(o - L);
      if (o < L * (L - 1) && !hecho[o + L]) sig.push(o + L);
    }
    borde = sig;
  }
}

/**
 * Las normales del atlas en el marco de la cabeza (RGB = n · 0,5 + 0,5): las de la malla más el relieve finísimo que se ve en la foto —lo oscuro y
 * estrecho es un hueco—. `fuerza`: por vértice, cuánto levanta (unidades de la cabeza). Mikkelsen, «Bump Mapping Unparametrized Surfaces».
 */
export function normalesFinas(m: MallaPiel, piel: Piel, fuerza: ArrayLike<number>): Uint8ClampedArray {
  const { pos, nor, idx, uv, idxUv } = m;
  const L = piel.lado, h = piel.relieve;
  const s = new Uint8ClampedArray(L * L * 4).fill(128);
  for (let o = 0; o < L * L; o++) s[o * 4 + 3] = 255;
  for (let t = 0; t < idx.length; t += 3) {
    const i = idx[t], j = idx[t + 1], k = idx[t + 2];
    const x0 = uv[idxUv[t] * 2] * L - 0.5, y0 = uv[idxUv[t] * 2 + 1] * L - 0.5;
    const x1 = uv[idxUv[t + 1] * 2] * L - 0.5, y1 = uv[idxUv[t + 1] * 2 + 1] * L - 0.5;
    const x2 = uv[idxUv[t + 2] * 2] * L - 0.5, y2 = uv[idxUv[t + 2] * 2 + 1] * L - 0.5;
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-9) continue;
    // cómo se mueve el punto al avanzar un píxel a la derecha y uno hacia abajo
    const e1 = [0, 1, 2].map((q) => pos[j * 3 + q] - pos[i * 3 + q]), e2 = [0, 1, 2].map((q) => pos[k * 3 + q] - pos[i * 3 + q]);
    const S = e1.map((a, q) => (a * (y2 - y0) - e2[q] * (y1 - y0)) / area), T = e1.map((a, q) => (e2[q] * (x1 - x0) - a * (x2 - x0)) / area);
    const ax = Math.max(1, Math.floor(Math.min(x0, x1, x2))), bx = Math.min(L - 2, Math.ceil(Math.max(x0, x1, x2)));
    const ay = Math.max(1, Math.floor(Math.min(y0, y1, y2))), by = Math.min(L - 2, Math.ceil(Math.max(y0, y1, y2)));
    const margen = -2.5 / Math.max(1, Math.sqrt(Math.abs(area)));
    for (let y = ay; y <= by; y++)
      for (let x = ax; x <= bx; x++) {
        const a = ((x1 - x) * (y2 - y) - (x2 - x) * (y1 - y)) / area, b = ((x2 - x) * (y0 - y) - (x0 - x) * (y2 - y)) / area, c = 1 - a - b;
        if (a < margen || b < margen || c < margen) continue;
        const o = y * L + x;
        const dentro = a >= 0 && b >= 0 && c >= 0;
        if (!dentro && (s[o * 4] !== 128 || s[o * 4 + 1] !== 128 || s[o * 4 + 2] !== 128)) continue;
        let n = [0, 1, 2].map((q) => a * nor[i * 3 + q] + b * nor[j * 3 + q] + c * nor[k * 3 + q]);
        const l = Math.hypot(n[0], n[1], n[2]) || 1;
        n = n.map((q) => q / l);
        const f = ((a * fuerza[i] + b * fuerza[j] + c * fuerza[k]) * 1) / 127;
        const hx = ((h[o + 1] - h[o - 1]) / 2) * f, hy = ((h[o + L] - h[o - L]) / 2) * f;
        const r1 = [T[1] * n[2] - T[2] * n[1], T[2] * n[0] - T[0] * n[2], T[0] * n[1] - T[1] * n[0]];
        const r2 = [n[1] * S[2] - n[2] * S[1], n[2] * S[0] - n[0] * S[2], n[0] * S[1] - n[1] * S[0]];
        const det = S[0] * r1[0] + S[1] * r1[1] + S[2] * r1[2];
        const g = [0, 1, 2].map((q) => (hx * r1[q] + hy * r2[q]) / (det || 1e-12));
        // que un píxel raro no dé la vuelta a la normal
        const gl = Math.hypot(g[0], g[1], g[2]), tope = gl > 0.8 ? 0.8 / gl : 1;
        const w = n.map((q, e) => q - g[e] * tope);
        const lw = Math.hypot(w[0], w[1], w[2]) || 1;
        for (let q = 0; q < 3; q++) s[o * 4 + q] = 127.5 + (127.5 * w[q]) / lw;
      }
  }
  return s;
}
