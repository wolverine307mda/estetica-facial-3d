import { lejosDe, trozos } from './camino';
import { centro, type Camara } from './camara';
import type { Melena } from './melena';
import { buscarNudo, conSuerte, peinarMelena, peinarRecogido, type Peinado } from './peinado';
import { vecindad, type Piel, type Pixeles } from './piel';

// El pelo de verdad: pelos sueltos que nacen en la cabeza, la barba, las cejas y los párpados, encima de la piel que ya lleva pintada la foto. La foto
// pone el color y el dibujo de los mechones; estos ponen el grosor, el borde deshilachado y el brillo que se mueve al girar.
//
// Hacia dónde va cada pelo se lee en las fotos (en cada trocito, la dirección en la que el dibujo cambia menos) y, donde no se ve o no está claro, se
// sigue cómo crece en casi todo el mundo: desde el remolino de la coronilla hacia fuera; la barba, hacia abajo; las cejas, hacia las sienes.

/** Cada pelo es una curva de tres puntos, o varias seguidas si es largo. Todo seguido, un pelo detrás de otro. */
export interface Mechones {
  n: number;
  /** raíz, punto de control y punta (3 × 3 por pelo) */
  curva: Float32Array;
  /** normal de la piel donde nace (−127…127) */
  nor: Int8Array;
  /** color en la raíz y en la punta (sRGB, 3 + 3 por pelo) */
  color: Uint8Array;
  /** grosor (unidades de la cabeza) */
  ancho: Float32Array;
  /** si la curva viene de otra o sigue en otra, y el número del pelo (peinado.ts). Las cabezas de antes de la 1.7 no lo llevan: todos sueltos */
  tramo?: Uint8Array;
}

export interface DatosMechones {
  /** la malla final, sin partir por las costuras */
  pos: ArrayLike<number>;
  nor: ArrayLike<number>;
  idx: ArrayLike<number>;
  /** por vértice, su sitio en la porcelana */
  canon: ArrayLike<number>;
  uv: ArrayLike<number>;
  idxUv: ArrayLike<number>;
  /** por vértice: pelo de la cabeza y cuánto levanta; dónde puede haber barba y ceja; cuánta luz llega */
  hay: ArrayLike<number>;
  alto: ArrayLike<number>;
  barba: ArrayLike<number>;
  ceja: ArrayLike<number>;
  oreja: ArrayLike<number>;
  luz: ArrayLike<number>;
  /** por vértice, 0–1: piel lisa (sin barba, cejas, labios ni pelo): con ella se compara la barba */
  lisa: ArrayLike<number>;
  piel: Piel;
  fotos: { camara: Camara; foto: Pixeles }[];
  /** por ojo: el filo del párpado de arriba, de la comisura de fuera a la de dentro, y el centro del globo */
  ojos: { arriba: number[][]; centro: number[] }[];
  /** el pelo que cae por debajo de la cabeza, si lo lleva largo y suelto */
  melena?: Melena | null;
  /** cómo lo lleva; si no se dice, se mira en las fotos */
  peinado?: Peinado;
  /** cuántos pelos en total, como mucho */
  tope?: number;
}

/** Un mechón: dónde nace, dónde acaba, cuánto se tuerce, cuánto brilla y cuánto se levanta. */
interface Guia {
  p: number[];
  fin: number[];
  giro: number;
  luz: number;
  alza: number;
}

/** Números al azar pero siempre los mismos: el mismo paciente sale siempre igual. */
function azar(semilla: number): () => number {
  let s = semilla >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const suave = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const luma = (r: number, g: number, b: number): number => 0.3 * r + 0.55 * g + 0.15 * b;

/**
 * Cómo cambia la imagen alrededor de cada píxel (el «tensor de estructura»: Jxx, Jxy, Jyy), promediado en `radio` píxeles. El pelo corre por donde
 * cambia menos.
 */
function estructura(f: Pixeles, radio: number): Float32Array {
  const W = f.width, H = f.height;
  const l = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) l[i] = luma(f.data[i * 4], f.data[i * 4 + 1], f.data[i * 4 + 2]);
  const J = new Float32Array(W * H * 3);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const o = y * W + x;
      const gx = l[o + 1 - W] + 2 * l[o + 1] + l[o + 1 + W] - l[o - 1 - W] - 2 * l[o - 1] - l[o - 1 + W];
      const gy = l[o + W - 1] + 2 * l[o + W] + l[o + W + 1] - l[o - W - 1] - 2 * l[o - W] - l[o - W + 1];
      // los bordes fuertes (la raya del pelo, la ropa) que no tapen lo fino
      const k = 1 / (40 + Math.hypot(gx, gy));
      J[o * 3] = gx * gx * k;
      J[o * 3 + 1] = gx * gy * k;
      J[o * 3 + 2] = gy * gy * k;
    }
  const r = Math.max(1, Math.round(radio)), k = 1 / (2 * r + 1);
  const t = new Float32Array(Math.max(W, H) * 3);
  const pasa = (ini: number, paso: number, n: number): void => {
    for (let q = 0; q < 3; q++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += J[ini + Math.min(n - 1, Math.max(0, i)) * paso + q];
      for (let i = 0; i < n; i++) {
        t[i * 3 + q] = s * k;
        s += J[ini + Math.min(n - 1, i + r + 1) * paso + q] - J[ini + Math.max(0, i - r) * paso + q];
      }
    }
    for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) J[ini + i * paso + q] = t[i * 3 + q];
  };
  for (let v = 0; v < 2; v++) {
    for (let y = 0; y < H; y++) pasa(y * W * 3, 3, W);
    for (let x = 0; x < W; x++) pasa(x * 3, W * 3, H);
  }
  return J;
}

/** Hacia dónde crece el pelo en cada vértice si nadie dice otra cosa (en el plano de la piel, sin normalizar). */
function costumbre(x: number, y: number, z: number, n: number[], C: number[], enCabeza: boolean, enCeja: boolean, largo: boolean, nudo: number[] | null): number[] {
  let d: number[];
  const lado = x >= 0 ? 1 : -1;
  if (enCeja) d = [lado, 0.32 - 1.5 * Math.max(0, Math.abs(x) - 0.2), -0.35];
  else if (enCabeza && nudo) d = [nudo[0] - x + 0.5 * x * suave(0, 0.35, z), nudo[1] - y, nudo[2] - z]; // recogido: todo hacia el nudo, abriéndose algo por delante
  else if (enCabeza && largo) d = [1.1 * Math.max(-1, Math.min(1, x / 0.16)) * (0.2 + 0.8 * suave(-0.5, 0.05, z)), -1, -0.5 * suave(-0.2, 0.3, z)]; // con raya en medio: a los lados, algo hacia atrás, y abajo
  else if (enCabeza) {
    // desde el remolino (arriba y algo atrás) hacia fuera
    const p = [x - C[0], y - C[1], z - C[2]], l = Math.hypot(...p) || 1;
    const w = [0.08, 0.83, -0.55];
    const c = (p[0] * w[0] + p[1] * w[1] + p[2] * w[2]) / l;
    d = [0, 1, 2].map((q) => (c * p[q]) / l - w[q]);
    // y cerca del centro, en espiral
    const g = 1.1 * Math.exp(-((Math.acos(Math.min(1, Math.abs(c))) / 0.45) ** 2)), x2 = [n[1] * d[2] - n[2] * d[1], n[2] * d[0] - n[0] * d[2], n[0] * d[1] - n[1] * d[0]];
    d = d.map((a, q) => Math.cos(g) * a + Math.sin(g) * x2[q]);
  } else d = y > -0.13 && Math.abs(x) < 0.2 && z > 0.35 ? [lado * 0.8, -0.7, 0] : [lado * 0.05, -1, 0.3]; // bigote, a los lados; lo demás, abajo
  const h = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
  return d.map((a, q) => a - h * n[q]);
}

/** Cuánto van los pelos en paralelo en trozos de un par de centímetros (0–1), en lo que enseña bien cada foto de la cabeza. */
function paralelo(D: DatosMechones, nor: ArrayLike<number>): number {
  let s = 0, n = 0;
  D.fotos.forEach(({ camara: c, foto }, k) => {
    const P = centro(c), J = estructura(foto, (0.04 * c.f) / Math.hypot(P[0], P[1] - 0.15, P[2] - 0.3)), { R, t, f, u0, v0 } = c;
    for (let v = 0; v < nor.length / 3; v++) {
      if (D.hay[v] < 0.85 || D.piel.ven[k][v] < 0.35) continue;
      const x = D.pos[v * 3], y = D.pos[v * 3 + 1], z = D.pos[v * 3 + 2], d = R[6] * x + R[7] * y + R[8] * z + t[2];
      const u = Math.round((f * (R[0] * x + R[1] * y + R[2] * z + t[0])) / d + u0), h = Math.round((f * (R[3] * x + R[4] * y + R[5] * z + t[1])) / d + v0);
      if (u < 2 || h < 2 || u >= foto.width - 2 || h >= foto.height - 2) continue;
      const o = (h * foto.width + u) * 3;
      s += Math.hypot(J[o] - J[o + 2], 2 * J[o + 1]) / (J[o] + J[o + 2] + 1e-3);
      n++;
    }
  });
  return n > 60 ? s / n : 0;
}

export function hacerMechones(D: DatosMechones): Mechones {
  const { pos, nor, idx, hay, alto, piel } = D;
  const nv = pos.length / 3;
  const { ini, vec } = vecindad(nv, idx);
  const r = azar(20261216);

  // —— el color de cada vértice en el atlas y el de la piel y el pelo de esta persona ——
  const L = piel.lado;
  const tono = new Float32Array(nv * 3), vistoUv = new Float32Array(nv), aspero = new Float32Array(nv), fino = new Float32Array(nv);
  for (let i = 0; i < idx.length; i++) {
    const v = idx[i], u = D.idxUv[i];
    const x = Math.max(1, Math.min(L - 2, Math.round(D.uv[u * 2] * L - 0.5))), y = Math.max(1, Math.min(L - 2, Math.round(D.uv[u * 2 + 1] * L - 0.5)));
    let a = 0, b = 0, c = 0;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const o = ((y + j) * L + x + k) * 4;
      a += piel.color[o];
      b += piel.color[o + 1];
      c += piel.color[o + 2];
    }
    tono[v * 3] = a / 9;
    tono[v * 3 + 1] = b / 9;
    tono[v * 3 + 2] = c / 9;
    vistoUv[v] = piel.color[(y * L + x) * 4 + 3] / 255;
    let h = 0;
    for (let j = -6; j <= 6; j += 2) for (let k = -6; k <= 6; k += 2) h += Math.abs(piel.relieve[Math.max(0, Math.min(L - 1, y + j)) * L + Math.max(0, Math.min(L - 1, x + k))] - 128);
    aspero[v] = h / 49 / 127;
    // lo mismo pero respecto a lo de al lado: un sitio claro junto a otro oscuro no es áspero
    let media = 0, dif = 0;
    for (let j = -4; j <= 4; j++) for (let k = -4; k <= 4; k++) media += piel.relieve[Math.max(0, Math.min(L - 1, y + j)) * L + Math.max(0, Math.min(L - 1, x + k))] / 81;
    for (let j = -4; j <= 4; j++) for (let k = -4; k <= 4; k++) dif += Math.abs(piel.relieve[Math.max(0, Math.min(L - 1, y + j)) * L + Math.max(0, Math.min(L - 1, x + k))] - media);
    fino[v] = dif / 81 / 127;
  }
  const deQue = (si: (v: number) => boolean, p: number): [number, number, number] | null => {
    const l: [number, number][] = [];
    for (let v = 0; v < nv; v++) if (vistoUv[v] > 0.6 && si(v)) l.push([luma(tono[v * 3], tono[v * 3 + 1], tono[v * 3 + 2]), v]);
    if (l.length < 40) return null;
    l.sort((a, b) => a[0] - b[0]);
    const t = l.slice(Math.floor(l.length * Math.max(0, p - 0.12)), Math.ceil(l.length * Math.min(1, p + 0.12)));
    return [0, 1, 2].map((q) => t.reduce((s, x) => s + tono[x[1] * 3 + q], 0) / t.length) as [number, number, number];
  };
  const clara = deQue((v) => hay[v] < 0.05 && D.barba[v] < 0.05 && D.ceja[v] < 0.05 && pos[v * 3 + 2] > 0.2, 0.5) ?? [190, 140, 115];
  const lPiel = luma(...clara);
  const deCeja = deQue((v) => D.ceja[v] > 0.7, 0.2) ?? [52, 38, 30];
  const deCabeza = deQue((v) => hay[v] > 0.85, 0.3) ?? deCeja;
  const lCeja = luma(...deCeja);
  // cuánto pelo hay: lo que se aparta de la piel hacia el color de las cejas
  const pelada = (v: number): number => (lPiel - luma(tono[v * 3], tono[v * 3 + 1], tono[v * 3 + 2])) / Math.max(25, lPiel - lCeja);
  // en la barba se compara con la piel lisa que tiene cerca: con la luz de un lado, media cara queda más oscura que la otra y parecería tenerla. Y lo
  // que mira al suelo, debajo de la mandíbula, siempre está en sombra
  const lisas: number[] = [];
  for (let v = 0; v < nv; v++) if (vistoUv[v] > 0.6 && D.lisa[v] > 0.8 && D.barba[v] < 0.05 && D.luz[v] > 0.7 && pos[v * 3 + 2] > 0.1) lisas.push(v);
  const salto = Math.max(1, Math.floor(lisas.length / 500));
  const muestra = lisas.filter((_, i) => i % salto === 0).map((v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], luma(tono[v * 3], tono[v * 3 + 1], tono[v * 3 + 2])]);
  const barbuda = Float32Array.from({ length: nv }, (_, v) => {
    if (D.barba[v] < 0.01) return 0;
    let s = 0.02 * lPiel, k = 0.02;
    for (const [x, y, z, l] of muestra) {
      const w = Math.exp(-((pos[v * 3] - x) ** 2 + (pos[v * 3 + 1] - y) ** 2 + (pos[v * 3 + 2] - z) ** 2) / 0.034);
      s += w * l;
      k += w;
    }
    const suya = s / k;
    return ((1 - 0.45 * suave(-0.35, -0.9, nor[v * 3 + 1])) * (suya - luma(tono[v * 3], tono[v * 3 + 1], tono[v * 3 + 2]))) / Math.max(25, suya * (1 - lCeja / lPiel));
  });
  const lCabeza = luma(...deCabeza);
  let cara = new Float32Array(nv), cejas = new Float32Array(nv), tupido = new Float32Array(nv);
  for (let v = 0; v < nv; v++) {
    // a la sombra la piel también se oscurece: donde no llega luz hace falta más
    cara[v] = D.barba[v] * suave(0.34, 0.72, barbuda[v] * (0.55 + 0.45 * suave(0.1, 0.5, D.luz[v])));
    cejas[v] = D.ceja[v] * suave(0.5, 0.85, pelada(v));
    // donde no lo enseña ninguna foto, como si lo fuera
    const t = (lPiel - luma(tono[v * 3], tono[v * 3 + 1], tono[v * 3 + 2])) / Math.max(25, lPiel - lCabeza);
    tupido[v] = 1 - vistoUv[v] * (1 - suave(0.5, 0.95, t));
  }
  const alisa = (x: Float32Array<ArrayBuffer>, veces: number): Float32Array<ArrayBuffer> => {
    for (let it = 0; it < veces; it++)
      x = x.map((a, v) => {
        let s = 0;
        for (let e = ini[v]; e < ini[v + 1]; e++) s += x[vec[e]];
        return 0.5 * a + (0.5 * s) / Math.max(1, ini[v + 1] - ini[v]);
      });
    return x;
  };
  cara = alisa(cara, 5);
  cejas = alisa(cejas, 1);
  tupido = alisa(tupido, 6);
  // barba de verdad es la que oscurece mucho y además tiene dibujo de pelos. Una barba de un día o una sombra oscurecen poco y salen lisas: para eso
  // basta la foto, y ponerles pelos encima le dejaría barba a quien va afeitado
  let area = 0, conBarba = 0, deFrente = 0, enFrente = 0, clarisima = new Float32Array(nv);
  for (let v = 0; v < nv; v++) {
    // (debajo de la barbilla no prueba nada: está siempre a la sombra, y quien tiene barba la tiene también en la cara)
    const enCara = suave(-0.6, -0.25, nor[v * 3 + 1]) * vistoUv[v] * D.barba[v];
    clarisima[v] = enCara * suave(0.5, 0.9, barbuda[v]) * suave(0.07, 0.18, aspero[v]);
    area += enCara;
    conBarba += clarisima[v];
    // la barbilla y el bigote: a los lados, la sombra de una melena engaña
    const centro = suave(0.17, 0.12, Math.abs(D.canon[v * 3])) * suave(0.1, 0.4, nor[v * 3 + 2]);
    deFrente += centro * enCara;
    enFrente += centro * clarisima[v];
  }
  const laHay = suave(0.14, 0.24, enFrente / Math.max(1, deFrente));
  // quien solo lleva bigote o perilla tiene poca, pero en su sitio no hay duda
  const deVerdad = suave(0.03, 0.1, conBarba / Math.max(1, area));
  clarisima = alisa(clarisima, 14);
  // y en un trozo con cuerpo (de 1 a 3 cm²) que en algún sitio sea cerrado: lo demás es un pliegue, una sombra o la barba de un día bajo la barbilla
  const { area: mide, pico } = trozos(clarisima, 0.3, idx, pos, ini, vec);
  clarisima = clarisima.map((x, v) => x * suave(0.0027, 0.008, mide[v]) * suave(0.55, 0.75, pico[v]));
  // por el cuello solo le baja a quien la lleva cerrada
  const cerrada = suave(0.22, 0.32, conBarba / Math.max(1, area));
  cara = cara.map((x, v) => x * laHay * Math.max(deVerdad, suave(0.35, 0.6, clarisima[v])) * (cerrada + (1 - cerrada) * suave(-0.75, -0.4, nor[v * 3 + 1]) * suave(-0.3, -0.22, D.canon[v * 3 + 1])));

  // lo rapado: a los lados y en la nuca, entre el pelo y la barba, donde la foto enseña pelos cortísimos sobre la piel (patillas, degradados)
  const cerca: number[] = [];
  for (let v = 0; v < nv; v++) if (hay[v] > 0.6) cerca.push(v);
  const lejos = lejosDe(pos, ini, vec, cerca, 0.5);
  let rapado = new Float32Array(nv);
  for (let v = 0; v < nv; v++)
    rapado[v] = vistoUv[v] * suave(0.4, 0.25, lejos[v]) * suave(0.27, 0.17, D.canon[v * 3 + 2]) * suave(0, 0.09, D.canon[v * 3 + 1]) * Math.max(suave(0.03, 0.26, pelada(v)) * suave(0.03, 0.06, fino[v]), suave(0.055, 0.1, fino[v])) * (1 - suave(0.1, 0.4, D.oreja[v])) * suave(0.1, 0.35, D.luz[v]) * Math.max(laHay, suave(0.26, 0.36, D.canon[v * 3 + 1])); // por debajo del alto de la oreja, solo a quien lleva barba
  rapado = alisa(rapado, 1).map((x, v) => x * (1 - Math.max(suave(0.45, 0.95, hay[v]), suave(0.5, 0.95, cara[v]))));

  // —— hacia dónde ——
  const C = [0, 0, 0];
  let nC = 0;
  for (let v = 0; v < nv; v++) if (hay[v] > 0.5) {
    for (let q = 0; q < 3; q++) C[q] += pos[v * 3 + q];
    nC++;
  }
  for (let q = 0; q < 3; q++) C[q] = nC ? C[q] / nC : [0, 0.35, -0.15][q];
  C[0] = 0;
  // —— ¿corto o recogido? Tirante hacia atrás, los pelos van en paralelo mucho trecho ——
  const recogido = !D.melena && (D.peinado === 'recogido' || (!D.peinado && paralelo(D, nor) > 0.46));
  const nudo = recogido ? buscarNudo(pos, hay, alto) : null, K = nudo && [0, 1, 2].map((q) => pos[nudo.v * 3 + q]);
  let T = new Float32Array(nv * 6); // xx, xy, xz, yy, yz, zz
  const suma = (t: Float32Array, v: number, d: number[], w: number): void => {
    const l = Math.hypot(d[0], d[1], d[2]);
    if (l < 1e-6) return;
    const [a, b, c] = d.map((x) => x / l);
    t[v * 6] += w * a * a;
    t[v * 6 + 1] += w * a * b;
    t[v * 6 + 2] += w * a * c;
    t[v * 6 + 3] += w * b * b;
    t[v * 6 + 4] += w * b * c;
    t[v * 6 + 5] += w * c * c;
  };
  const peludo = (v: number): number => Math.max(hay[v], cara[v], cejas[v], rapado[v]);
  D.fotos.forEach(({ camara: c, foto }, k) => {
    const P = centro(c);
    const J = estructura(foto, (0.016 * c.f) / Math.hypot(P[0], P[1] - 0.15, P[2] - 0.3));
    const { R, t, f, u0, v0 } = c;
    for (let v = 0; v < nv; v++) {
      const w = piel.ven[k][v];
      if (w < 0.1 || peludo(v) < 0.15) continue;
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      const d = R[6] * x + R[7] * y + R[8] * z + t[2];
      const u = Math.round((f * (R[0] * x + R[1] * y + R[2] * z + t[0])) / d + u0), h = Math.round((f * (R[3] * x + R[4] * y + R[5] * z + t[1])) / d + v0);
      if (u < 2 || h < 2 || u >= foto.width - 2 || h >= foto.height - 2) continue;
      const o = (h * foto.width + u) * 3;
      const a = J[o], b = J[o + 1], e = J[o + 2];
      const dif = Math.hypot(a - e, 2 * b), coh = dif / (a + e + 1e-3);
      // la dirección en la que menos cambia
      const g = 0.5 * Math.atan2(2 * b, a - e) + Math.PI / 2;
      const ex = Math.cos(g), ey = Math.sin(g);
      const n = [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]];
      const X = [R[0], R[1], R[2]], Y = [R[3], R[4], R[5]], Z = [x - P[0], y - P[1], z - P[2]].map((q) => q / d);
      const zn = Z[0] * n[0] + Z[1] * n[1] + Z[2] * n[2];
      if (zn > -0.15) continue;
      const plano = [0, 1, 2].map((q) => ex * X[q] + ey * Y[q]);
      const s = -(plano[0] * n[0] + plano[1] * n[1] + plano[2] * n[2]) / zn;
      suma(T, v, plano.map((q, i) => q + s * Z[i]), w * suave(0.05, 0.5, coh) * 1.6);
    }
  });
  for (let it = 0; it < 5; it++) {
    const s = new Float32Array(nv * 6);
    for (let v = 0; v < nv; v++) {
      const g = Math.max(1, ini[v + 1] - ini[v]);
      for (let q = 0; q < 6; q++) {
        let a = 0;
        for (let e = ini[v]; e < ini[v + 1]; e++) a += T[vec[e] * 6 + q];
        s[v * 6 + q] = 0.4 * T[v * 6 + q] + (0.6 * a) / g;
      }
    }
    T = s;
  }
  let dir = new Float32Array(nv * 3);
  for (let v = 0; v < nv; v++) {
    const n = [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]];
    const d0 = costumbre(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], n, C, hay[v] > Math.max(cara[v], cejas[v]), cejas[v] > cara[v] && cejas[v] > hay[v], !!D.melena, K);
    suma(T, v, d0, 0.14);
    // la dirección que manda, por el método de la potencia, empezando por la de costumbre
    let d = d0.map((x) => x + 1e-4);
    const t = T.subarray(v * 6, v * 6 + 6);
    for (let it = 0; it < 8; it++) {
      d = [t[0] * d[0] + t[1] * d[1] + t[2] * d[2], t[1] * d[0] + t[3] * d[1] + t[4] * d[2], t[2] * d[0] + t[4] * d[1] + t[5] * d[2]];
      const l = Math.hypot(d[0], d[1], d[2]) || 1;
      d = d.map((x) => x / l);
    }
    if (d[0] * d0[0] + d[1] * d0[1] + d[2] * d0[2] < 0) d = d.map((x) => -x);
    for (let q = 0; q < 3; q++) dir[v * 3 + q] = d[q];
  }
  const alPlano = (v: number, x: Float32Array): void => {
    const h = x[v * 3] * nor[v * 3] + x[v * 3 + 1] * nor[v * 3 + 1] + x[v * 3 + 2] * nor[v * 3 + 2];
    let l = 0;
    for (let q = 0; q < 3; q++) l += (x[v * 3 + q] -= h * nor[v * 3 + q]) ** 2;
    l = Math.sqrt(l) || 1;
    for (let q = 0; q < 3; q++) x[v * 3 + q] /= l;
  };
  for (let it = 0; it < 6; it++) {
    const s = new Float32Array(nv * 3);
    for (let v = 0; v < nv; v++) {
      for (let q = 0; q < 3; q++) s[v * 3 + q] = 1.5 * dir[v * 3 + q];
      for (let e = ini[v]; e < ini[v + 1]; e++) for (let q = 0; q < 3; q++) s[v * 3 + q] += dir[vec[e] * 3 + q] * 0.5;
      alPlano(v, s);
    }
    dir = s;
  }

  // —— andar por la superficie ——
  const pega = (p: number[], v: number): number => {
    for (let i = 0; i < 40; i++) {
      let mejor = v, m = (p[0] - pos[v * 3]) ** 2 + (p[1] - pos[v * 3 + 1]) ** 2 + (p[2] - pos[v * 3 + 2]) ** 2;
      for (let e = ini[v]; e < ini[v + 1]; e++) {
        const u = vec[e] * 3, d = (p[0] - pos[u]) ** 2 + (p[1] - pos[u + 1]) ** 2 + (p[2] - pos[u + 2]) ** 2;
        if (d < m) [mejor, m] = [vec[e], d];
      }
      if (mejor === v) break;
      v = mejor;
    }
    let s = 0, k = 0;
    const uno = (u: number): void => {
      const x = p[0] - pos[u * 3], y = p[1] - pos[u * 3 + 1], z = p[2] - pos[u * 3 + 2];
      const w = Math.exp(-(x * x + y * y + z * z) / 0.0004) + 1e-9;
      s += w * (x * nor[u * 3] + y * nor[u * 3 + 1] + z * nor[u * 3 + 2]);
      k += w;
    };
    uno(v);
    for (let e = ini[v]; e < ini[v + 1]; e++) uno(vec[e]);
    for (let q = 0; q < 3; q++) p[q] -= (nor[v * 3 + q] * s) / k;
    return v;
  };

  // —— a repartir: cuántos pelos por trozo de piel ——
  const tope = D.tope ?? 60000;
  const curva: number[] = [], normal: number[] = [], color: number[] = [], ancho: number[] = [], tramo: number[] = [];
  const area3 = (t: number): number => {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
    return Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
  };
  /** puntos al azar de la piel, más donde hay más densidad */
  const sembrador = (densidad: (v: number) => number): { total: number; nace: () => { p: number[]; v: number } } => {
    const acum: number[] = [], tri: number[] = [];
    let total = 0;
    for (let t = 0; t < idx.length; t += 3) {
      const d = (densidad(idx[t]) + densidad(idx[t + 1]) + densidad(idx[t + 2])) / 3;
      if (d < 0.03) continue;
      total += d * area3(t);
      acum.push(total);
      tri.push(t);
    }
    const nace = (): { p: number[]; v: number } => {
      const x = r() * total;
      let a = 0, b = acum.length - 1;
      while (a < b) {
        const m = (a + b) >> 1;
        if (acum[m] < x) a = m + 1;
        else b = m;
      }
      const t = tri[a];
      let u = r(), w = r();
      if (u + w > 1) [u, w] = [1 - u, 1 - w];
      const p = [0, 1, 2].map((q) => (1 - u - w) * pos[idx[t] * 3 + q] + u * pos[idx[t + 1] * 3 + q] + w * pos[idx[t + 2] * 3 + q]);
      return { p, v: idx[t + (u > 0.5 ? 1 : w > 0.5 ? 2 : 0)] };
    };
    return { total, nace };
  };
  const siembra = (que: 'pelo' | 'barba' | 'ceja' | 'rapado', densidad: (v: number) => number, porUnidad2: number, max: number): void => {
    const { total, nace } = sembrador(densidad);
    if (!total) return;
    const n = Math.min(max, Math.round(total * porUnidad2));
    // largo, cuánto se despega de la piel y grosor según dónde nace
    const medidas = (v: number): { largo: number; sube: number; grueso: number } => {
      if (que === 'pelo') {
        // por los lados siempre va más corto que por arriba
        const h = alto[v], t = tupido[v] * (1 - 0.5 * suave(C[1] + 0.42, C[1] + 0.18, pos[v * 3 + 1]));
        return { largo: 0.012 + (0.25 + 1.3 * t) * h, sube: 0.003 + (0.03 + 0.16 * t) * h, grueso: 0.00042 + 0.0007 * t };
      }
      if (que === 'barba') return { largo: 0.01 + 0.027 * cara[v] ** 2, sube: 0.0025 + 0.0075 * cara[v] ** 2, grueso: 0.00085 };
      if (que === 'rapado') return { largo: 0.013 + 0.012 * rapado[v], sube: 0.0024, grueso: 0.0005 };
      return { largo: 0.03, sube: 0.004, grueso: 0.0006 };
    };
    // hasta dónde llega el pelo en las fotos: las puntas no pasan de ahí
    const mancha = que === 'pelo' ? hay : que === 'barba' ? cara : que === 'rapado' ? rapado : cejas;
    const anda = (p0: number[], v0: number, largo: number, giro: number, fin: number): { q: number[][]; v: number[]; entero: number } => {
      const p = [...p0];
      let v = pega(p, v0);
      const PASOS = 6, q = [[...p]], vs = [v];
      let entero = 0;
      const c = Math.cos(giro), s = Math.sin(giro);
      let d = [dir[v * 3], dir[v * 3 + 1], dir[v * 3 + 2]];
      for (let i = 0; i < PASOS; i++) {
        const e = [dir[v * 3], dir[v * 3 + 1], dir[v * 3 + 2]], n = [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]];
        // girado un poco alrededor de la normal, cada pelo el suyo
        const x = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
        d = d.map((a, k) => 0.45 * a + 0.55 * (c * e[k] + s * x[k]));
        const l = Math.hypot(d[0], d[1], d[2]) || 1;
        // al llegar al borde se acorta: lo que queda de pelo se queda en el sitio
        const sigue = mancha[v] > fin ? 1 : 0.12;
        entero += sigue / PASOS;
        for (let k = 0; k < 3; k++) p[k] += ((d[k] / l) * largo * sigue) / PASOS;
        v = pega(p, v);
        q.push([...p]);
        vs.push(v);
      }
      return { q, v: vs, entero };
    };
    // los mechones: cada pelo se arrima en la punta al suyo
    const LADO = que === 'pelo' ? 0.034 : que === 'barba' || que === 'rapado' ? 0.02 : 0.012;
    const guias = new Map<string, Guia[]>();
    const casilla = (p: number[]): string => p.map((x) => Math.floor(x / LADO)).join();
    for (let i = 0, m = Math.min(9000, Math.round(total / (LADO * LADO * 0.5))); i < m; i++) {
      const { p, v } = nace();
      const { largo } = medidas(v);
      const giro = (r() - 0.5) * (que === 'ceja' ? 0.25 : 0.6);
      const { q } = anda(p, v, largo, giro, 0.4);
      const k = casilla(p);
      if (!guias.has(k)) guias.set(k, []);
      guias.get(k)!.push({ p, fin: q[6], giro, luz: 0.7 + 0.5 * r(), alza: que === 'pelo' ? 0.5 + 1.5 * r() ** 2 : 1 });
    }
    const guia = (p: number[]): Guia | null => {
      const c = p.map((x) => Math.floor(x / LADO));
      let mejor = null, m = Infinity;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++)
        for (const g of guias.get([c[0] + a, c[1] + b, c[2] + e].join()) ?? []) {
          const d = (g.p[0] - p[0]) ** 2 + (g.p[1] - p[1]) ** 2 + (g.p[2] - p[2]) ** 2;
          if (d < m) [mejor, m] = [g, d];
        }
      return mejor;
    };
    const suyo = que === 'pelo' || que === 'rapado' ? deCabeza : deCeja;
    const lSuyo = luma(...suyo);
    for (let i = 0; i < n; i++) {
      const { p, v } = nace();
      const M = medidas(v);
      const g = guia(p);
      const largo = M.largo * (0.65 + 0.6 * r());
      const { q, v: vs, entero } = anda(p, v, largo, (g?.giro ?? 0) + (r() - 0.5) * 0.35, que === 'rapado' ? 0 : 0.22 + 0.4 * r());
      if (entero < 0.45) continue; // nace tan al borde que no le queda sitio: sería un palito
      const suelto = r() < 0.05 ? 1.9 : 1; // alguno se escapa
      const n0 = vs[0] * 3, n1 = vs[3] * 3, n2 = vs[6] * 3;
      const s1 = M.sube * (0.5 + 0.9 * r()), s2 = M.sube * (0.35 + 1.15 * r() * r()) * suelto * (g?.alza ?? 1) + s1 * 0.45;
      const hondo = M.sube * 1.2;
      const a = [0, 1, 2].map((k) => q[0][k] - nor[n0 + k] * hondo);
      const c = [0, 1, 2].map((k) => q[6][k] + nor[n2 + k] * s2);
      // el punto de control para que la curva pase por la mitad del camino
      const medio = [0, 1, 2].map((k) => q[3][k] + nor[n1 + k] * s1);
      if (g) {
        const junta = que === 'pelo' ? 0.6 * suave(0.02, 0.12, M.largo) + 0.12 : que === 'rapado' ? 0.1 : 0.3;
        for (let k = 0; k < 3; k++) {
          const tira = junta * (g.fin[k] + nor[n2 + k] * s2 - c[k]);
          c[k] += tira;
          medio[k] += 0.3 * tira;
        }
      }
      const b = [0, 1, 2].map((k) => 2 * medio[k] - 0.5 * (a[k] + c[k]));
      curva.push(...a, ...b, ...c);
      normal.push(...[0, 1, 2].map((k) => Math.round(127 * Math.max(-1, Math.min(1, nor[n1 + k])))));
      ancho.push(M.grueso * (0.7 + 0.6 * r()) * (0.4 + 0.6 * entero));
      tramo.push(conSuerte(r()));
      // el color: el de la foto en ese sitio si ahí es pelo; si lo que se ve es piel entre pelos, el del pelo de esta persona
      const luzG = (g?.luz ?? 1) * (0.65 + 0.7 * r());
      const pinta = (u: number, oscuro: number): void => {
        const l = luma(tono[u * 3], tono[u * 3 + 1], tono[u * 3 + 2]);
        // uno rapado es tan corto que se ve medio mezclado con la piel
        const k = que === 'rapado' ? 0.62 : 1 - suave(lSuyo * 1.15, lSuyo * 1.15 + 0.2 * Math.max(30, lPiel - lSuyo), l);
        // el matiz, casi todo del pelo de esta persona: entre pelo y pelo la foto deja ver piel, y saldrían naranjas
        const claro = Math.max(0.6, Math.min(1.6, l / lSuyo));
        for (let e = 0; e < 3; e++) color.push(Math.max(0, Math.min(255, (k * (0.3 * tono[u * 3 + e] + 0.7 * suyo[e] * claro) + (1 - k) * suyo[e] * 1.1) * luzG * oscuro)));
      };
      pinta(vs[1], que === 'pelo' ? 0.78 - 0.28 * tupido[v] : 0.74);
      pinta(vs[5], 1.04);
    }
  };
  // 1 unidad² ≈ 372 cm²
  // (en el flequillo el borde lo dibuja la foto: pelos sueltos ahí parecerían barba)
  const dondePelo = (v: number): number => {
    const f = suave(0.2, 0.35, D.canon[v * 3 + 2]);
    return suave(0.25 + 0.25 * f, 0.8 + 0.12 * f, hay[v]);
  };
  if (D.melena) peinarMelena({ pos, nor, ini, vec, hay, dir, tono, suyo: deCabeza, melena: D.melena, nace: sembrador(dondePelo).nace, pega, azar: r }, { curva, normal, color, ancho, tramo });
  else if (nudo) {
    const borde = (v: number): number => suave(0.25, 0.45, hay[v]) * suave(0.95, 0.7, hay[v]) * suave(0.1, 0.25, pos[v * 3 + 1]);
    peinarRecogido({ pos, nor, ini, vec, hay, dir, tono, suyo: deCabeza, nace: sembrador(dondePelo).nace, borde: sembrador(borde).nace, pega, azar: r, nudo: nudo.v, mono: D.peinado === 'recogido' }, { curva, normal, color, ancho, tramo });
  } else siembra('pelo', dondePelo, 22000, Math.round(tope * 0.62));
  siembra('barba', (v) => cara[v], 30000, Math.round(tope * 0.3));
  if (!D.melena && !nudo) siembra('rapado', (v) => rapado[v], 42000, Math.round(tope * 0.16));
  siembra('ceja', (v) => cejas[v], 34000, Math.round(tope * 0.05));

  // —— las pestañas ——
  for (const o of D.ojos) {
    const lado = o.centro[0] >= 0 ? 1 : -1;
    {
      const P = o.arriba;
      if (P.length < 4) continue;
      // la curva del filo, a pasos iguales
      const fina: number[][] = [];
      for (let i = 0; i < P.length - 1; i++) {
        const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
        for (let j = 0; j < 12; j++) {
          const t = j / 12;
          fina.push([0, 1, 2].map((q) => 0.5 * (2 * p1[q] + (p2[q] - p0[q]) * t + (2 * p0[q] - 5 * p1[q] + 4 * p2[q] - p3[q]) * t * t + (3 * p1[q] - p0[q] - 3 * p2[q] + p3[q]) * t * t * t)));
        }
      }
      const n = 92;
      for (let i = 0; i < n; i++) {
        // en grupitos de tres o cuatro, como son
        const grupo = Math.floor(i / 3.4), s = 0.03 + 0.8 * ((i + (r() - 0.5) * 0.8) / n), sg = 0.03 + 0.8 * (((grupo + 0.5) * 3.4) / n);
        const x = fina[Math.max(0, Math.min(fina.length - 1, Math.round(s * (fina.length - 1))))];
        let f = [0, 1, 2].map((q) => x[q] - o.centro[q]);
        const l = Math.hypot(...f) || 1;
        f = f.map((a) => a / l);
        // en abanico: las de fuera, hacia la sien; las de dentro, hacia la nariz
        const abre = (0.42 - (0.6 * s + 0.4 * sg)) * lado * 1.2 + (r() - 0.5) * 0.25;
        // más largas hacia fuera, y casi nada junto al lagrimal
        const largo = 0.03 * (0.28 + 0.72 * suave(0.95, 0.4, s)) * (0.6 + 0.75 * r());
        const sube = 0.6 * (0.7 + 0.6 * r());
        const a = [0, 1, 2].map((q) => x[q] + f[q] * 0.0012);
        const b = [a[0] + largo * (0.5 * f[0] + 0.28 * abre), a[1] + largo * (0.5 * f[1] - 0.02 * sube), a[2] + largo * 0.5 * f[2]];
        const c = [a[0] + largo * (0.78 * f[0] + 0.62 * abre), a[1] + largo * (0.6 * f[1] + 0.46 * sube), a[2] + largo * 0.74 * f[2]];
        curva.push(...a, ...b, ...c);
        normal.push(...f.map((q) => Math.round(127 * q)));
        ancho.push(0.00072);
        tramo.push(0);
        for (const k of [0.45, 0.6]) for (let e = 0; e < 3; e++) color.push(deCeja[e] * k);
      }
    }
  }
  return { n: ancho.length, curva: Float32Array.from(curva), nor: Int8Array.from(normal), color: Uint8Array.from(color), ancho: Float32Array.from(ancho), tramo: Uint8Array.from(tramo) };
}
