import { zonaDe } from '../zonas-malla';
import type { Base } from './base';
import type { Camara } from './camara';
import { luzAlrededor } from './cielo';
import type { Destino } from './cuadrar';
import { camaraDe, type Mapa } from './mapas';
import { interpolar, normales, pintar, seVen } from './raster';

// Las orejas sin el relieve de la red: MediaPipe no las marca y, vistas de lado, no se recortan contra el fondo, así que la cabeza media las pone hasta un
// centímetro fuera de sitio. Lo que sí se ve en cualquier foto son sus bordes. Se dibuja la oreja de la malla, se apuntan su canto y sus surcos con la
// dirección de cada uno, y se busca dónde, de qué tamaño y con qué giro casan mejor con los bordes de la foto. Solo cuenta hacia dónde va cada
// borde, no si es claro u oscuro: con piel, con pelo detrás y con cualquier luz sale igual.
// La base de la nariz se busca igual: los puntos de MediaPipe la dejan unos milímetros baja y, al ponerle la foto, salían los orificios dos veces.

/** lo que mide una unidad de la cabeza, en milímetros */
const MM = 193;
/** hasta dónde se busca, en milímetros (adelante y atrás, arriba y abajo) */
const LEJOS = [15, 12];
/** la parte de la oreja y de la nariz que tiene que verse para buscarlas */
const VISTA = 0.45, VISTA_NARIZ = 0.6;

interface Ajuste {
  dx: number;
  dy: number;
  /** ancho y alto, en veces */
  sx: number;
  sy: number;
  giro: number;
}

/** Lo que es igual en todas las cabezas: cuánta luz de alrededor le llega a cada punto (los surcos), qué hay justo delante de la oreja, qué es nariz y qué la rodea (0–1). */
interface Comun {
  luz: Float32Array;
  delante: Float32Array;
  nariz: Float32Array;
  junto: Float32Array;
}
const comunes = new WeakMap<Base, Comun>();
function comunDe(b: Base): Comun {
  let s = comunes.get(b);
  if (s) return s;
  const luz = luzAlrededor(b.media, normales(b.media, b.idx), b.idx, 64, 360);
  // el trago y el arranque del lóbulo no cuentan como oreja en la cabeza base, pero su surco es de los que mejor se ven
  const orejas = [1, -1].map((lado) => Array.from({ length: b.nv }, (_, v) => v).filter((v) => b.partes.oreja[v] > 0.5 && b.media[v * 3] * lado > 0));
  const delante = new Float32Array(b.nv);
  orejas.forEach((V, q) => {
    const z = V.map((v) => b.media[v * 3 + 2]).sort((a, c) => a - c)[Math.floor(V.length * 0.7)];
    for (let v = 0; v < b.nv; v++) {
      if (b.partes.oreja[v] > 0.5 || b.media[v * 3] * (q ? -1 : 1) <= 0 || b.media[v * 3 + 2] < z) continue;
      const cerca = V.some((o) => Math.hypot(b.media[v * 3] - b.media[o * 3], b.media[v * 3 + 1] - b.media[o * 3 + 1], b.media[v * 3 + 2] - b.media[o * 3 + 2]) < 12 / MM);
      if (cerca) delante[v] = 1;
    }
  });
  // la nariz, de media altura para abajo, y la piel de alrededor: ahí están el surco de las aletas y la base
  const { canon: p, canonN: n } = b;
  const V = Array.from({ length: b.nv }, (_, v) => v).filter((v) => b.partes.boca[v] < 0.3 && zonaDe(p[v * 3], p[v * 3 + 1], p[v * 3 + 2], n[v * 3], n[v * 3 + 1], n[v * 3 + 2]) === 'nariz');
  const ys = V.map((v) => b.media[v * 3 + 1]).sort((a, c) => a - c), tope = ys[0] + 0.62 * (ys[ys.length - 1] - ys[0]);
  const nariz = new Float32Array(b.nv), junto = new Float32Array(b.nv);
  const N = V.filter((v) => b.media[v * 3 + 1] < tope);
  for (const v of N) nariz[v] = 1;
  for (let v = 0; v < b.nv; v++)
    if (!nariz[v] && b.media[v * 3 + 1] < tope && b.media[v * 3 + 2] > 0 && N.some((o) => Math.hypot(b.media[v * 3] - b.media[o * 3], b.media[v * 3 + 1] - b.media[o * 3 + 1], b.media[v * 3 + 2] - b.media[o * 3 + 2]) < 8 / MM)) junto[v] = 1;
  comunes.set(b, (s = { luz, delante, nariz, junto }));
  return s;
}

/** un cuadrado de la imagen, desenfocado */
function suavizar(a: Float32Array, S: number, s: number): Float32Array {
  const r = Math.max(1, Math.round(s * 2.5));
  const k = Float32Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s)));
  const t = k.reduce((p, q) => p + q, 0);
  const b = new Float32Array(S * S), c = new Float32Array(S * S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) v += k[i + r] * a[y * S + Math.max(0, Math.min(S - 1, x + i))];
      b[y * S + x] = v / t;
    }
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) v += k[i + r] * b[Math.max(0, Math.min(S - 1, y + i)) * S + x];
      c[y * S + x] = v / t;
    }
  return c;
}

/**
 * Dónde caen en un recorte sin relieve los vértices de las orejas y de la nariz que se ven (píxeles del recorte), con la confianza de cada uno. `pos`
 * es la cabeza como está ahora y `camara` la de la foto; `foto`, lo que mide.
 */
export function ponerOrejas(b: Base, pos: ArrayLike<number>, camara: Camara, m: Mapa, foto: { ancho: number; alto: number }, conNariz = true): Destino {
  const sal: Destino = { foto: m.foto, x: new Float32Array(b.nv), y: new Float32Array(b.nv), w: new Float32Array(b.nv) };
  if (!m.claro) return sal;
  const c = camaraDe(m, camara);
  const trama = pintar(c, pos, b.idx), ve = seVen(trama, 0.02);
  const comun = comunDe(b);
  const luz = interpolar(trama, b.idx, comun.luz, 1), de = interpolar(trama, b.idx, b.partes.oreja, 1), al = interpolar(trama, b.idx, comun.delante, 1);
  const na = interpolar(trama, b.idx, comun.nariz, 1), ju = interpolar(trama, b.idx, comun.junto, 1);
  // a un lado, al otro y, en medio, la nariz
  for (const lado of conNariz ? [1, -1, 0] : [1, -1]) {
    const V: number[] = [];
    for (let v = 0; v < b.nv; v++) if (lado ? b.partes.oreja[v] > 0.5 && b.media[v * 3] * lado > 0 : comun.nariz[v] > 0.5) V.push(v);
    const vistos = V.filter((v) => ve[v] > 0.5);
    if (vistos.length < (lado ? VISTA : VISTA_NARIZ) * V.length) continue;
    const s = lado ? buscar(trama, luz, de, al, V, c, m, foto) : buscar(trama, luz, na, ju, V, c, m, foto, true);
    if (!s) continue;
    const { A, cx, cy, mm, nota } = s;
    const co = Math.cos(A.giro), si = Math.sin(A.giro);
    const fe = m.calidad * Math.max(0, Math.min(1, (nota - 0.2) / 0.2));
    if (fe <= 0) continue;
    for (const v of vistos) {
      const x = (trama.uv[v * 3] - cx) * A.sx, y = (trama.uv[v * 3 + 1] - cy) * A.sy;
      sal.x[v] = cx + A.dx * mm + co * x - si * y;
      sal.y[v] = cy + A.dy * mm + si * x + co * y;
      sal.w[v] = fe;
    }
  }
  return sal;
}

function buscar(trama: ReturnType<typeof pintar>, luz: Float32Array, de: Float32Array, al: Float32Array, V: number[], c: Camara, m: Mapa, foto: { ancho: number; alto: number }, nariz = false) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z = 0;
  for (const v of V) {
    x0 = Math.min(x0, trama.uv[v * 3]);
    x1 = Math.max(x1, trama.uv[v * 3]);
    y0 = Math.min(y0, trama.uv[v * 3 + 1]);
    y1 = Math.max(y1, trama.uv[v * 3 + 1]);
    z += trama.uv[v * 3 + 2] / V.length;
  }
  const mm = c.f / z / MM; // píxeles del recorte por milímetro
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const S = 2 * Math.round(60 * mm), ox = Math.round(cx) - S / 2, oy = Math.round(cy) - S / 2; // un cuadro de 12 cm alrededor
  const { lado } = m, { W } = trama, claro = m.claro!;
  if (S < 40) return null;

  // los bordes de la foto: hacia dónde va cada uno, con la fuerza medida contra lo que hay alrededor
  const Y = new Float32Array(S * S), dentro = new Uint8Array(S * S);
  const k = m.caja.lado / lado;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const X = Math.max(0, Math.min(lado - 1, x + ox)), Z = Math.max(0, Math.min(lado - 1, y + oy));
      Y[y * S + x] = claro[Z * lado + X];
      const u = m.caja.x + (x + ox + 0.5) * k, v = m.caja.y + (y + oy + 0.5) * k;
      dentro[y * S + x] = X === x + ox && Z === y + oy && Math.min(u, v, foto.ancho - u, foto.alto - v) > 3 * k ? 1 : 0;
    }
  const B = suavizar(Y, S, mm);
  const ux = new Float32Array(S * S), uy = new Float32Array(S * S), g2 = new Float32Array(S * S);
  for (let y = 1; y < S - 1; y++)
    for (let x = 1; x < S - 1; x++) {
      const o = y * S + x;
      if (!dentro[o]) continue;
      ux[o] = B[o + 1] - B[o - 1];
      uy[o] = B[o + S] - B[o - S];
      g2[o] = ux[o] ** 2 + uy[o] ** 2;
    }
  const media = suavizar(g2, S, 6 * mm);
  for (let o = 0; o < S * S; o++) {
    const f = 1 / Math.sqrt(g2[o] + 0.5 * media[o] + 1e-6);
    ux[o] *= f;
    uy[o] *= f;
  }

  // los de la oreja (o la nariz) de la malla: su canto por delante de lo que tiene detrás, y los surcos de dentro y los del trago, que pesan menos
  const es = new Float32Array(S * S), zona = new Uint8Array(S * S), sombra = new Float32Array(S * S), prof = new Float32Array(S * S).fill(Infinity);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const X = x + ox, Z = y + oy;
      if (X < 0 || Z < 0 || X >= W || Z >= trama.H || trama.tri[Z * W + X] < 0) continue;
      const i = Z * W + X, o = y * S + x;
      es[o] = de[i] > 0.5 ? 1 : 0;
      zona[o] = de[i] > 0.5 || al[i] > 0.5 ? 1 : 0;
      sombra[o] = Math.log(0.1 + luz[i]);
      prof[o] = trama.prof[i];
    }
  const be = suavizar(es, S, mm), bs = suavizar(sombra, S, mm);
  const P: number[] = []; // x, y (desde el centro), normal y peso
  for (let y = 3; y < S - 3; y++)
    for (let x = 3; x < S - 3; x++) {
      const o = y * S + x;
      if (!zona[o]) continue;
      const canto = es[o] > 0 && [1, -1, S, -S].some((d) => !es[o + d] && prof[o + d] - prof[o] > 0.012);
      const a = canto ? be : bs;
      const gx = a[o + 1] - a[o - 1], gy = a[o + S] - a[o - S], l = Math.hypot(gx, gy);
      const w = canto ? 1 : Math.min(1, l * mm / 0.35);
      if (l < 1e-6 || (!canto && (w < 0.35 || !zona[o + 2] || !zona[o - 2] || !zona[o + 2 * S] || !zona[o - 2 * S]))) continue;
      P.push(x + ox - cx, y + oy - cy, gx / l, gy / l, canto ? 1 : 0.4 * w);
    }
  if (P.length < 5 * 30) return null;

  // a favor, el borde que va como el suyo; en contra, el que lo cruza
  const casa = (x: number, y: number, nx: number, ny: number): number => {
    const X = Math.round(x), Z = Math.round(y);
    if (X < 0 || Z < 0 || X >= S || Z >= S) return 0;
    const o = Z * S + X;
    return Math.abs(ux[o] * nx + uy[o] * ny) - 0.5 * Math.abs(uy[o] * nx - ux[o] * ny);
  };
  const nota = (A: Ajuste, cada: number): number => {
    const co = Math.cos(A.giro), si = Math.sin(A.giro);
    let s = 0, t = 0;
    for (let i = 0; i < P.length; i += 5 * cada) {
      const px = P[i] * A.sx, py = P[i + 1] * A.sy, w = P[i + 4];
      const x = cx - ox + A.dx * mm + co * px - si * py, y = cy - oy + A.dy * mm + si * px + co * py;
      const nx = co * P[i + 2] - si * P[i + 3], ny = si * P[i + 2] + co * P[i + 3];
      t += w;
      s += w * casa(x, y, nx, ny);
      // el canto es el borde de más afuera: si unos milímetros más allá hay otro igual, este es el surco de dentro (la normal mira hacia la oreja)
      if (w === 1) s -= 0.5 * Math.max(0, casa(x - 3 * mm * nx, y - 3 * mm * ny, nx, ny), casa(x - 4.5 * mm * nx, y - 4.5 * mm * ny, nx, ny));
    }
    const raro = nariz ? (A.dx / 6) ** 2 + (A.dy / 8) ** 2 + (Math.log(A.sx) / 0.22) ** 2 + (Math.log(A.sy) / 0.16) ** 2 + (A.giro / 0.06) ** 2
      : (A.dx / 12) ** 2 + (A.dy / 10) ** 2 + (Math.log(A.sx) / 0.22) ** 2 + (Math.log(A.sy) / 0.14) ** 2 + (A.giro / 0.2) ** 2;
    return s / t - 0.12 * raro;
  };
  let A: Ajuste = { dx: 0, dy: 0, sx: 1, sy: 1, giro: 0 }, mejor = -Infinity;
  for (const s of [0.87, 0.93, 1, 1.07, 1.15])
    for (const giro of nariz ? [0] : [-0.2, -0.1, 0, 0.1, 0.2])
      for (let dx = nariz ? -5 : -LEJOS[0]; dx <= (nariz ? 5 : LEJOS[0]); dx++)
        for (let dy = nariz ? -7 : -LEJOS[1]; dy <= (nariz ? 7 : LEJOS[1]); dy++) {
          const q = { dx, dy, sx: s, sy: s, giro }, n = nota(q, 3);
          if (n > mejor) [A, mejor] = [q, n];
        }
  mejor = nota(A, 1);
  const paso = { dx: 1, dy: 1, sx: 0.04, sy: 0.04, giro: 0.05 };
  for (let it = 0; it < 80 && paso.dx > 0.05; it++) {
    const antes = A;
    for (const q of Object.keys(paso) as (keyof Ajuste)[])
      for (const g of [-1, 1]) {
        const p = { ...antes, [q]: antes[q] + g * paso[q] }, n = nota(p, 1);
        if (n > mejor) [A, mejor] = [p, n];
      }
    if (A === antes) for (const q of Object.keys(paso) as (keyof Ajuste)[]) paso[q] /= 2;
  }

  if (nariz) return { A, cx, cy, mm, nota: mejor };

  // con pelo por encima no hay oreja que ver: lo que ha casado es un mechón
  const co = Math.cos(A.giro), si = Math.sin(A.giro);
  let pelo = 0, n = 0;
  for (let i = 0; i < P.length; i += 5) {
    if (P[i + 4] < 1) continue;
    const px = P[i] * A.sx * 0.85, py = P[i + 1] * A.sy * 0.85;
    const X = Math.round(cx + A.dx * mm + co * px - si * py), Z = Math.round(cy + A.dy * mm + si * px + co * py);
    if (X < 0 || Z < 0 || X >= lado || Z >= lado) continue;
    n++;
    if (m.pelo.m[Z * lado + X] > 110) pelo++;
  }
  if (!n || pelo / n > 0.5) return null;
  return { A, cx, cy, mm, nota: mejor };
}
