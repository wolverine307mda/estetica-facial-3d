import { alturaDe, enGiro, enTabla, ejeZ, FILAS, GIROS, type Melena } from './melena';

// Los mechones de una melena: cada uno nace en la cabeza, va por ella hacia donde está peinado y, al salir de ella, cae por la cortina que se midió en
// las fotos (melena.ts). Allí no se le deja suelto: lleva un número de orden alrededor de la cabeza y otro de dentro afuera, y a cada altura esos dos
// números dicen dónde está. Así llenan la cortina entera, rodean las orejas que asoman y no se cruzan.

/** Dónde se van dejando los pelos: cada uno es una o varias curvas de tres puntos seguidas. */
export interface Saco {
  curva: number[];
  normal: number[];
  color: number[];
  ancho: number[];
  tramo: number[];
}

/** En `tramo`: si la curva viene de otra, si sigue en otra, y el número del pelo (0–63), para quitar pelos enteros en un equipo flojo. */
export const VIENE = 1, SIGUE = 2;
export const conSuerte = (r: number): number => Math.floor(r * 64) << 2;

export interface DatosPeinado {
  pos: ArrayLike<number>;
  nor: ArrayLike<number>;
  ini: ArrayLike<number>;
  vec: ArrayLike<number>;
  hay: ArrayLike<number>;
  /** por vértice, hacia dónde va el pelo */
  dir: ArrayLike<number>;
  /** por vértice, el color que enseña la foto ahí (sRGB), y el del pelo de esta persona */
  tono: ArrayLike<number>;
  suyo: number[];
  melena: Melena;
  /** lo rizado que se ve en las fotos el pelo que cae (0: liso, 1: rizos) */
  rizo?: number;
  /** un punto al azar de donde crece el pelo */
  nace: () => { p: number[]; v: number };
  /** lleva un punto a la superficie y dice su vértice más cercano */
  pega: (p: number[], v: number) => number;
  azar: () => number;
}

const suave = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const luma = (c: ArrayLike<number>, o = 0): number => 0.3 * c[o] + 0.55 * c[o + 1] + 0.15 * c[o + 2];

/** lo que avanza cada paso por la cabeza y en la caída */
const PASO = 0.07, CAIDA = 0.09;
/** a esta altura ya no va pegado a la cabeza: cuelga */
const CUELGA = 0.6;
/** mechones, y pelos por mechón de media */
const MECHONES = 640, POR_MECHON = 11;

interface Guia {
  camino: { p: number[]; v: number }[];
  /** orden alrededor (0–1) y de dentro afuera (0–1) */
  u: number;
  s: number;
  fase: number;
  luz: number;
  ladeo: number;
  /** cuánto más corto que la melena medida acaba este mechón: el borde de abajo no es un corte recto, va a capas */
  corte: number;
  /** su tono: unos mechones algo más claros y dorados, otros más oscuros y apagados, como el pelo de verdad */
  tinte: number[];
}

export function peinarMelena(D: DatosPeinado, saco: Saco): void {
  const { pos, nor, hay, dir, melena: m, azar: r } = D;
  const campana = (): number => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());
  const rizo = Math.max(0, Math.min(1, D.rizo ?? 0));

  // —— el orden alrededor: a cada altura, qué parte del pelo queda antes de cada dirección ——
  const orden = new Float64Array(FILAS * (GIROS + 1));
  for (let f = 0; f < FILAS; f++) {
    const o = f * (GIROS + 1);
    for (let g = 0; g < GIROS; g++) orden[o + g + 1] = orden[o + g] + 1e-4 + m.hay[f * GIROS + g] * (m.dentro[f * GIROS + g] + m.fuera[f * GIROS + g]);
    for (let g = 0; g <= GIROS; g++) orden[o + g] /= orden[o + GIROS];
  }
  const enFila = (f: number, u: number): number => {
    const o = f * (GIROS + 1);
    let a = 0, b = GIROS;
    while (b - a > 1) {
      const c = (a + b) >> 1;
      if (orden[o + c] <= u) a = c;
      else b = c;
    }
    return ((a + (u - orden[o + a]) / Math.max(1e-9, orden[o + a + 1] - orden[o + a])) / GIROS) * 2 * Math.PI;
  };
  const giroDe = (y: number, u: number): number => {
    const f = Math.max(0, Math.min(FILAS - 1.001, (alturaDe(0) - y) / (alturaDe(0) - alturaDe(1)))), j = Math.floor(f);
    const a = enFila(j, u), b = enFila(j + 1, u);
    return a + (f - j) * (b - a);
  };
  const finDe = (giro: number): number => m.fin[Math.min(GIROS - 1, Math.floor((giro / (2 * Math.PI)) * GIROS))];

  // —— por la cabeza, hasta que cuelga ——
  const andar = (p0: number[], v0: number): { p: number[]; v: number }[] => {
    const p = [...p0];
    let v = D.pega(p, v0), d = [dir[v * 3], dir[v * 3 + 1], dir[v * 3 + 2]];
    const camino = [{ p: [...p], v }];
    for (let i = 0; i < 15 && p[1] > CUELGA; i++) {
      d = d.map((a, k) => 0.5 * a + 0.5 * dir[v * 3 + k]);
      // en el nacimiento de la frente no se sale a la cara: sigue el borde
      const g = [0, 0, 0];
      for (let e = D.ini[v]; e < D.ini[v + 1]; e++) for (let k = 0; k < 3; k++) g[k] += (hay[D.vec[e]] - hay[v]) * (pos[D.vec[e] * 3 + k] - pos[v * 3 + k]);
      const lg = Math.hypot(...g) || 1, borde = suave(0.97, 0.6, hay[v]), contra = Math.min(0, (d[0] * g[0] + d[1] * g[1] + d[2] * g[2]) / lg);
      d = d.map((a, k) => a + borde * (0.25 - contra) * (g[k] / lg));
      const l = Math.hypot(...d) || 1;
      d = d.map((a) => a / l);
      for (let k = 0; k < 3; k++) p[k] += d[k] * PASO;
      v = D.pega(p, v);
      if (hay[v] < 0.2) break;
      camino.push({ p: [...p], v });
    }
    return camino;
  };

  const guias: Guia[] = [];
  for (let i = 0; i < MECHONES; i++) {
    let { p, v } = D.nace();
    // de cada raya salen a los dos lados: ahí hacen falta más raíces
    for (let k = 0; k < 6 && i % 3 === 0 && (Math.abs(p[0]) > 0.14 || p[1] < 0.62); k++) ({ p, v } = D.nace());
    const camino = andar(p, v), ult = camino[camino.length - 1].p;
    const [g] = enGiro(ult[0], Math.min(CUELGA, ult[1]), ult[2]);
    // lo que nace arriba cae por fuera; lo de la nuca y las sienes, por dentro
    const s = Math.max(0.02, Math.min(1, 0.12 + 0.88 * suave(0.2, 0.75, p[1]) + 0.14 * campana()));
    const k = campana() * 0.07;
    guias.push({
      camino,
      u: g / (2 * Math.PI),
      s,
      fase: r() * 2 * Math.PI,
      luz: 0.84 + 0.32 * r(),
      ladeo: campana() * 0.3,
      corte: Math.abs(campana()) * 0.035 + (r() < 0.18 ? 0.04 + 0.09 * r() : 0),
      tinte: [1 + 1.2 * k, 1 + k, 1 + 0.7 * k],
    });
  }
  // salen de la cabeza más apretados por unos sitios que por otros: se reparten por orden, capa a capa, y la cortina queda igual de tupida en todas partes
  const CAPAS = 4;
  const porCapa = [...guias].sort((a, b) => a.s - b.s);
  for (let c = 0; c < CAPAS; c++) {
    const l = porCapa.slice(Math.round((c * guias.length) / CAPAS), Math.round(((c + 1) * guias.length) / CAPAS)).sort((a, b) => a.u - b.u);
    l.forEach((g, i) => (g.u = (i + 0.5) / l.length));
  }

  const pelo = (g: Guia, suelto: boolean): void => {
    const suyo = suelto ? 1 : r(), off = [campana() * 0.02, campana() * 0.02, campana() * 0.02], du = campana() * 0.0075, ds = campana() * 0.07;
    // alguno, rebelde: se separa de la cortina y ondula más (sin ellos la melena parece de una pieza, una peluca)
    const rebelde = !suelto && r() < 0.03 + 0.07 * rizo;
    // ondas largas y suaves en el pelo liso; con rizos, más cortas y más hondas, y cada mechón con las suyas (los pelos de un mechón rizan juntos)
    const brillo = g.luz * (0.82 + 0.36 * r());
    const onda = 0.004 + 0.011 * (0.5 + 0.5 * Math.sin(g.fase * 7)) + rizo * (0.016 + 0.018 * (0.5 + 0.5 * Math.cos(g.fase * 3)));
    const largoOnda = (0.34 + 0.2 * (0.5 + 0.5 * Math.cos(g.fase * 5))) * (1 - 0.6 * rizo);
    const fasePelo = g.fase + campana() * 0.3;
    const P: number[][] = [], N: number[][] = [], C: number[][] = [];
    const pon = (p: number[], n: number[], c: number[]): void => {
      P.push(p);
      N.push(n);
      C.push(c);
    };
    g.camino.forEach(({ p, v }, k) => {
      const q = [0, 1, 2].map((e) => p[e] + off[e] * (1 - 0.04 * k));
      const w = D.pega(q, v), n = [nor[w * 3], nor[w * 3 + 1], nor[w * 3 + 2]], t = k / Math.max(1, g.camino.length - 1);
      // la raíz, metida en la piel; luego, por encima de la de los que nacen más abajo
      const alza = k === 0 ? -0.006 : 0.003 + 0.016 * g.s * t + 0.006 * suyo;
      // el color, el de la foto ahí, salvo que ahí se vea piel entre el pelo
      const l = luma(D.tono, w * 3), ls = luma(D.suyo), piel = suave(ls * 1.25, ls * 1.25 + 45, l), claro = Math.max(0.6, Math.min(1.45, l / Math.max(8, ls)));
      const c = [0, 1, 2].map((e) => (1 - piel) * (0.45 * D.tono[w * 3 + e] + 0.55 * D.suyo[e] * claro) + piel * D.suyo[e]);
      pon(q.map((x, e) => x + n[e] * alza), n, c.map((x) => x * (0.72 + 0.28 * suave(0, 0.35, t))));
    });
    const ult = P[P.length - 1], y0 = ult[1], [g0, r0] = enGiro(ult[0], y0, ult[2]);
    const u = Math.max(0.002, Math.min(0.998, g.u + du)), s = Math.max(0.02, Math.min(1, g.s + ds));
    const meta = giroDe(y0, u);
    let dif = g0 - meta;
    if (dif > Math.PI) dif -= 2 * Math.PI;
    if (dif < -Math.PI) dif += 2 * Math.PI;
    const puntas = finDe(((giroDe(-0.5, u) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
    // las puntas, cada una a su altura: las de dentro algo más cortas
    const hasta = Math.max(alturaDe(FILAS - 1) + 0.02, puntas) + g.corte + Math.abs(campana()) * 0.03 + 0.05 * (1 - s) + (puntas < -0.75 ? 0.2 * r() : 0);
    if (puntas < 8) {
      const pasos = Math.max(1, Math.round((y0 - hasta) / CAIDA)), alto = (y0 - hasta) / pasos;
      for (let k = 1; k <= pasos && y0 - hasta > 0.04; k++) {
        const y = y0 - k * alto, t = k / pasos, pega = Math.exp(-(((y0 - y) / 0.2) ** 2));
        // hacia la punta, los pelos de un mechón se juntan: las puntas acaban en pico, no en un borde liso
        const gi = giroDe(y, g.u + (u - g.u) * (1 - 0.78 * t)) + dif * pega;
        const a = enTabla(m.dentro, y, gi), b = enTabla(m.fuera, y, gi), hueco = b - a;
        let ra = a + 0.012 + (hueco - 0.016) * (s + (g.s - s) * 0.55 * t);
        if (rebelde) ra += (0.008 + 0.014 * suyo) * t * Math.sqrt(t);
        ra += (Math.max(r0, a + 0.008) - ra) * pega;
        const fase = (y / largoOnda) * 2 * Math.PI + fasePelo, A = onda * (0.25 + 0.75 * t) * (rebelde ? 2.6 : 1);
        ra = Math.max(a + 0.008, ra + A * 0.7 * Math.cos(fase));
        const gf = gi + (A * Math.sin(fase) + 0.004 * (suyo - 0.5)) / Math.max(0.2, ra);
        const sn = Math.sin(gf), cs = Math.cos(gf);
        // lo de dentro está a la sombra de lo de fuera
        const hondo = 0.55 + 0.6 * suave(0, 0.75, s);
        const c = [0, 1, 2].map((e) => (0.65 * enTabla(m.color, y, gi, 3, e) + 0.35 * D.suyo[e]) * hondo * g.tinte[e]);
        pon([ra * sn, y, ejeZ(y) + ra * cs], [sn + g.ladeo * cs, 0.12, cs - g.ladeo * sn], c);
      }
    }
    if (P.length < 3) return;
    curvas(saco, P, N, C.map((c) => c.map((x) => x * brillo)), 0.0019 * (0.7 + 0.6 * r()) * (rebelde ? 0.7 : 1), r());
  };

  // —— el fondo: tiras anchas y oscuras por dentro, para que entre pelo y pelo no se vea el cuello ——
  for (const [cuantas, s] of [[260, 0.08], [300, 0.35]])
    for (let i = 0; i < cuantas; i++) {
      const u = (i + r()) / cuantas, fin = finDe(((giroDe(-0.5, u) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
      if (fin > 8) continue;
      const P: number[][] = [], N: number[][] = [], C: number[][] = [], hasta = Math.max(fin, -0.85) + 0.05 + 0.1 * r();
      for (let y = 0.3 - 0.2 * r(); y > hasta; y -= CAIDA) {
        const gi = giroDe(y, u);
        // en el canto de delante se verían
        if (Math.min(enTabla(m.hay, y, gi), enTabla(m.hay, y, gi - 0.12), enTabla(m.hay, y, gi + 0.12)) < 0.8) {
          if (P.length) break;
          continue;
        }
        const a = enTabla(m.dentro, y, gi), ra = a + 0.01 + (enTabla(m.fuera, y, gi) - a) * s * suave(0.45, 0.1, y);
        P.push([ra * Math.sin(gi), y, ejeZ(y) + ra * Math.cos(gi)]);
        N.push([Math.sin(gi), 0.1, Math.cos(gi)]);
        C.push([0, 1, 2].map((e) => (0.5 * enTabla(m.color, y, gi, 3, e) + 0.5 * D.suyo[e]) * 0.62));
      }
      if (P.length > 2) curvas(saco, P, N, C, 0.014, 0);
    }
  for (const g of guias) {
    for (let i = 0; i < POR_MECHON; i++) pelo(g, r() < 0.03);
  }
}

/** Cómo lleva el pelo. Si no se dice, se mira en las fotos: lo que cae por el cuello es suelto; lo que va tirante y en paralelo, recogido. */
export type Peinado = 'corto' | 'recogido' | 'suelto';

/** Dónde se recoge el pelo: detrás, o arriba si las siluetas enseñan que arriba abulta mucho más que a los lados (un moño alto). */
export function buscarNudo(pos: ArrayLike<number>, hay: ArrayLike<number>, alto: ArrayLike<number>): { v: number; arriba: boolean } {
  let a = 0, na = 1e-9, l = 0, nl = 1e-9;
  for (let v = 0; v < hay.length; v++) {
    if (hay[v] < 0.8) continue;
    const x = Math.abs(pos[v * 3]), y = pos[v * 3 + 1];
    if (y > 0.85 && x < 0.2) [a, na] = [a + alto[v], na + 1];
    else if (y > 0.35 && y < 0.6 && x > 0.3) [l, nl] = [l + alto[v], nl + 1];
  }
  const arriba = a / na - l / nl > 0.12, e = arriba ? 1.05 : 0.12;
  let mejor = 0, m = -Infinity;
  for (let v = 0; v < hay.length; v++) {
    if (hay[v] < 0.6) continue;
    const d = Math.sin(e) * (pos[v * 3 + 1] - 0.35) - Math.cos(e) * (pos[v * 3 + 2] + 0.1) - 0.8 * Math.abs(pos[v * 3]);
    if (d > m) [mejor, m] = [v, d];
  }
  return { v: mejor, arriba };
}

/**
 * El pelo recogido: tirante desde el nacimiento hasta el nudo, pegado a la cabeza y en mechones largos; y, si se sabe que lo lleva así, el moño.
 */
export function peinarRecogido(D: Omit<DatosPeinado, 'melena'> & { nudo: number; borde: () => { p: number[]; v: number }; mono: boolean }, saco: Saco): void {
  const { pos, nor, hay, dir, azar: r } = D;
  const campana = (): number => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());
  const K = [0, 1, 2].map((q) => pos[D.nudo * 3 + q]), kn = [0, 1, 2].map((q) => nor[D.nudo * 3 + q]);
  const teje = (p0: number[], v0: number): { p: number[]; v: number }[] => {
    const p = [...p0];
    let v = D.pega(p, v0), d = [dir[v * 3], dir[v * 3 + 1], dir[v * 3 + 2]];
    const camino = [{ p: [...p], v }];
    for (let i = 0; i < 26; i++) {
      const falta = K.map((x, q) => x - p[q]), lejos = Math.hypot(...falta);
      if (lejos < 0.09) break;
      // cerca del nudo tira él; lejos, hacia donde enseña la foto que va peinado
      const n = [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]], h = falta[0] * n[0] + falta[1] * n[1] + falta[2] * n[2], k = falta.map((x, q) => x - h * n[q]), lk = Math.hypot(...k) || 1;
      const tira = Math.max(suave(0.75, 0.2, lejos), 0.25);
      d = d.map((x, q) => 0.45 * x + 0.55 * ((1 - tira) * dir[v * 3 + q] + (tira * k[q]) / lk));
      const l = Math.hypot(...d) || 1;
      for (let q = 0; q < 3; q++) p[q] += ((d[q] / l) * Math.min(PASO, 0.8 * lejos));
      const u = D.pega(p, v);
      if (hay[u] < 0.2) break;
      v = u;
      camino.push({ p: [...p], v });
    }
    return camino;
  };
  const ls = luma(D.suyo);
  const pelo = (camino: { p: number[]; v: number }[], brillo0: number, fase: number): void => {
    if (camino.length < 3) return;
    const off = [campana() * 0.016, campana() * 0.016, campana() * 0.016], suelto = r() < 0.04, alto = r(), brillo = brillo0 * (0.8 + 0.4 * r());
    const P: number[][] = [], N: number[][] = [], C: number[][] = [];
    camino.forEach(({ p, v }, k) => {
      const t = k / (camino.length - 1), q = [0, 1, 2].map((e) => p[e] + off[e] * (1 - 0.75 * t)), w = D.pega(q, v), n = [nor[w * 3], nor[w * 3 + 1], nor[w * 3 + 2]];
      const alza = k === 0 ? -0.006 : 0.002 + 0.008 * alto + 0.01 * t + (suelto ? 0.02 * Math.sin(Math.PI * t) : 0) + 0.003 * Math.sin(fase + 5 * t);
      const l = luma(D.tono, w * 3), piel = suave(ls * 1.25, ls * 1.25 + 45, l), claro = Math.max(0.6, Math.min(1.45, l / Math.max(8, ls)));
      const c = [0, 1, 2].map((e) => (1 - piel) * (0.45 * D.tono[w * 3 + e] + 0.55 * D.suyo[e] * claro) + piel * D.suyo[e]);
      P.push(q.map((x, e) => x + n[e] * alza));
      N.push(n);
      C.push(c.map((x) => Math.min(255, x * brillo * (0.78 + 0.22 * suave(0, 0.2, t)))));
    });
    curvas(saco, P, N, C, 0.0017 * (0.7 + 0.6 * r()), r());
  };
  for (let i = 0; i < 1500; i++) {
    // casi todo se ve desde el nacimiento: al fondo ya llegan los de delante
    const { p, v } = i % 2 ? D.borde() : D.nace();
    const camino = teje(p, v), luz = 0.84 + 0.32 * r(), fase = r() * 6.28;
    for (let j = 0; j < 7; j++) pelo(camino, luz, fase);
  }
  if (!D.mono) return;
  // el moño: vueltas de mechón alrededor del nudo, achatadas contra la cabeza
  const R0 = 0.135, T = Math.abs(kn[1]) < 0.9 ? [kn[2], 0, -kn[0]] : [1, 0, 0], lt = Math.hypot(...T) || 1, a = T.map((x) => x / lt);
  const b = [kn[1] * a[2] - kn[2] * a[1], kn[2] * a[0] - kn[0] * a[2], kn[0] * a[1] - kn[1] * a[0]];
  for (let i = 0; i < 1500; i++) {
    const g0 = r() * 2 * Math.PI, e0 = Math.acos(1 - 1.15 * r()), radio = R0 * (0.94 + 0.1 * r()), gira = 1.5 + r(), sube = 0.5 * campana(), luz = (0.75 + 0.5 * r()) * (0.7 + 0.3 * Math.sin(3 * g0 + 9 * e0));
    const P: number[][] = [], N: number[][] = [], C: number[][] = [];
    for (let k = 0; k <= 6; k++) {
      const g = g0 + (gira * k) / 6, e = Math.max(0.05, Math.min(1.75, e0 + 0.35 * Math.sin(g * 1.5 + sube) * (k / 6)));
      const n = [0, 1, 2].map((q) => Math.cos(e) * kn[q] + Math.sin(e) * (Math.cos(g) * a[q] + Math.sin(g) * b[q]));
      P.push([0, 1, 2].map((q) => K[q] + 0.045 * kn[q] + radio * (n[q] - 0.25 * Math.cos(e) * kn[q])));
      N.push(n);
      C.push(D.suyo.map((x) => Math.max(0, x * luz * (0.75 + 0.35 * Math.cos(e)))));
    }
    curvas(saco, P, N, C, 0.003, r());
  }
}

/** Un pelo de muchos puntos en curvas de tres: cada una acaba donde empieza la siguiente y con su misma dirección. */
export function curvas(saco: Saco, P: number[][], N: number[][], C: number[][], ancho: number, suerte: number): void {
  const n = P.length, num = conSuerte(Math.min(0.999, suerte)), medio = (A: number[][], i: number): number[] => A[i].map((x, q) => (x + A[i + 1][q]) / 2);
  for (let i = 1; i < n - 1; i++) {
    const a = i === 1 ? P[0] : medio(P, i - 1), c = i === n - 2 ? P[n - 1] : medio(P, i);
    saco.curva.push(...a, ...P[i], ...c);
    const l = Math.hypot(...N[i]) || 1;
    saco.normal.push(...N[i].map((x) => Math.round((127 * x) / l)));
    for (const x of i === 1 ? C[0] : medio(C, i - 1)) saco.color.push(Math.max(0, Math.min(255, x)));
    for (const x of i === n - 2 ? C[n - 1] : medio(C, i)) saco.color.push(Math.max(0, Math.min(255, x)));
    // nace fino, se afina en el último tercio, y sobre los hombros, donde se abren, cada uno tapa algo más
    saco.ancho.push(ancho * Math.max(1, 2 * Math.hypot(P[i][0], P[i][2] - ejeZ(P[i][1]))) * Math.min(1, 0.35 + (0.65 * (n - 2 - i)) / Math.max(1, (n - 2) * 0.35)) * (i === 1 ? 0.6 : 1));
    saco.tramo.push(num + (i > 1 ? VIENE : 0) + (i < n - 2 ? SIGUE : 0));
  }
}
