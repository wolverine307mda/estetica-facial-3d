import type { Base } from './base';
import { centro, type Camara } from './camara';
import { camaraDe, type FotoLista, type Mapa } from './mapas';
import { pintar } from './raster';

// El pelo largo: lo que cae desde el nacimiento por delante de las orejas, por el cuello y sobre los hombros. No es un bulto de la cabeza (pelo.ts), sino
// una cortina que la rodea: se guarda en una tabla alrededor del cuello —a cada altura y en cada dirección, si hay pelo, desde dónde y hasta dónde— y de
// ella salen luego los mechones (peinado.ts).
//
// La tabla la rellenan los recortes de las fotos: donde una foto enseña piel, ropa o fondo no hay pelo; donde enseña pelo, sí, y su silueta dice cuánto
// abulta. Lo que ninguna foto ve (la espalda) sigue lo que tiene a los lados.

/** direcciones (0: delante; hacia su izquierda, +X), filas de altura y lo que separa dos filas */
export const GIROS = 72;
const ARRIBA = 0.7, PASO = 0.05;
export const FILAS = 35;
export const alturaDe = (fila: number): number => ARRIBA - fila * PASO;

export interface Melena {
  /** por fila y dirección, 0–1: si hay pelo. Por debajo de las puntas sigue igual que en ellas, para que los mechones no se amontonen */
  hay: Float32Array;
  /** hasta dónde llegan la piel y el pelo desde el eje */
  dentro: Float32Array;
  fuera: Float32Array;
  /** por dirección, a qué altura acaban las puntas */
  fin: Float32Array;
  /** el color que enseñan las fotos (sRGB, 0–255) */
  color: Float32Array;
}

/** El eje de la tabla: pasa por el medio de la cabeza y del cuello, que va más atrás. */
export function ejeZ(y: number): number {
  if (y > 0.1) return -0.03;
  if (y > -0.2) return -0.03 - ((0.1 - y) / 0.3) * 0.15;
  return Math.max(-0.3, -0.18 - (-0.2 - y) * 0.35);
}

/** Dirección (0–2π, desde delante hacia su izquierda) y distancia al eje. */
export function enGiro(x: number, y: number, z: number): [number, number] {
  const d = z - ejeZ(y), a = Math.atan2(x, d);
  return [a < 0 ? a + 2 * Math.PI : a, Math.hypot(x, d)];
}

/** Lee una tabla entre sus casillas. */
export function enTabla(t: ArrayLike<number>, y: number, giro: number, k = 1, q = 0): number {
  const f = Math.max(0, Math.min(FILAS - 1.001, (ARRIBA - y) / PASO)), g = (giro / (2 * Math.PI)) * GIROS - 0.5;
  const j = Math.floor(f), i = Math.floor(g), b = f - j, a = g - i;
  const lee = (n: number, m: number): number => t[(n * GIROS + ((m % GIROS) + GIROS) % GIROS) * k + q];
  return (1 - b) * ((1 - a) * lee(j, i) + a * lee(j, i + 1)) + b * ((1 - a) * lee(j + 1, i) + a * lee(j + 1, i + 1));
}

const suave = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Hasta dónde llega la piel en cada casilla de la tabla. */
export function contorno(pos: ArrayLike<number>, idx: ArrayLike<number>, vale: (v: number) => boolean): Float32Array {
  const s = new Float32Array(GIROS * FILAS);
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
    if (!vale(a) || !vale(b) || !vale(c)) continue;
    const n = 4;
    for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) {
      const u = i / n, w = j / n, p = [0, 1, 2].map((q) => (1 - u - w) * pos[a * 3 + q] + u * pos[b * 3 + q] + w * pos[c * 3 + q]);
      const f = Math.round((ARRIBA - p[1]) / PASO);
      if (f < 0 || f >= FILAS) continue;
      const [g, r] = enGiro(p[0], p[1], p[2]), o = f * GIROS + Math.min(GIROS - 1, Math.floor((g / (2 * Math.PI)) * GIROS));
      if (r > s[o]) s[o] = r;
    }
  }
  // por debajo de los hombros la cabeza se acaba: sigue lo último que había en esa dirección
  for (let f = 1; f < FILAS; f++) for (let g = 0; g < GIROS; g++) if (!s[f * GIROS + g]) s[f * GIROS + g] = s[(f - 1) * GIROS + g];
  return s;
}

/** Rellena lo que no se sabe con lo que tiene alrededor: cada casilla, entre lo suyo (según lo seguro que sea) y la media de sus vecinas. */
function extender(valor: Float32Array, seguro: Float32Array, k: number, vueltas: number, arriba: number, lado: number): Float32Array {
  const n = GIROS * FILAS;
  let s = new Float32Array(n * k);
  const media = new Float64Array(k);
  let total = 1e-9;
  for (let o = 0; o < n; o++) {
    total += seguro[o];
    for (let q = 0; q < k; q++) media[q] += seguro[o] * valor[o * k + q];
  }
  for (let o = 0; o < n; o++) for (let q = 0; q < k; q++) s[o * k + q] = seguro[o] > 0.05 ? valor[o * k + q] : media[q] / total;
  for (let it = 0; it < vueltas; it++) {
    const t = new Float32Array(n * k);
    for (let f = 0; f < FILAS; f++)
      for (let g = 0; g < GIROS; g++) {
        const o = f * GIROS + g, izq = f * GIROS + ((g + GIROS - 1) % GIROS), der = f * GIROS + ((g + 1) % GIROS);
        const sube = f ? o - GIROS : o, baja = f < FILAS - 1 ? o + GIROS : o;
        // el pelo cae: manda más lo que hay encima que lo que hay debajo
        const w = 4 * seguro[o], de = w + 2 * lado + arriba * 1.25;
        for (let q = 0; q < k; q++) t[o * k + q] = (w * valor[o * k + q] + lado * (s[izq * k + q] + s[der * k + q]) + arriba * (s[sube * k + q] + 0.25 * s[baja * k + q])) / de;
      }
    s = t;
  }
  return s;
}

/** cuánto se busca hacia fuera de la piel, y a qué saltos */
const LEJOS = 14, SALTO = 0.028;
/** lo que abulta una melena de la que no se ve la silueta */
const TIPICO = 0.085;

/** Lo que dicen las fotos de cada casilla: si hay pelo, cuánto se separa de la piel y cuánto abulta, cada cosa con lo segura que es; y el color. */
interface Indicios {
  dentro: Float32Array;
  si: Float32Array;
  visto: Float32Array;
  hueco: Float32Array;
  grueso: Float32Array;
  medido: Float32Array;
  color: Float32Array;
  deColor: Float32Array;
}

/**
 * Se talla: alrededor de la piel hay un bloque de puntos, y cada foto quita los que tienen detrás (o delante) algo que no es pelo. A lo largo de la
 * mirada quedan muchos que valdrían: se toman los más pegados a la cabeza, que es donde está el pelo. Pesa más lo que se ve de lado, donde la silueta
 * mide de verdad.
 */
export function buscarMelena(b: Base, pos: ArrayLike<number>, camaras: Camara[], fotos: FotoLista[], mapas: Mapa[]): Indicios {
  const { boca, cuencas } = b.partes, n = GIROS * FILAS;
  const dentro = contorno(pos, b.idx, (v) => boca[v] < 0.5 && cuencas[v] < 0.5);
  /** por punto: lo quitado que está y lo que lo apoya */
  const quita = new Float32Array(n * LEJOS), apoya = new Float32Array(n * LEJOS);
  const deLadoA = new Float32Array(n), cercaVisto = new Uint8Array(n);
  const color = new Float32Array(n * 3), deColor = new Float32Array(n);
  mapas.forEach((m, i) => {
    if (i && mapas[i - 1].foto === m.foto) return;
    const c = camaraDe(m, camaras[m.foto]), f = fotos[m.foto], r = pintar(c, pos, b.idx), P = centro(c), L = m.lado;
    // dónde cae cada punto en la foto (−1: fuera, o tapado por la cabeza)
    const pix = new Int32Array(n * LEJOS).fill(-1), pegado = new Float32Array(L * L).fill(9);
    for (let o = 0; o < n; o++) {
      const y = alturaDe(Math.floor(o / GIROS)), g = (((o % GIROS) + 0.5) / GIROS) * 2 * Math.PI, dx = Math.sin(g), dz = Math.cos(g), ez = ejeZ(y);
      for (let q = 0; q < LEJOS; q++) {
        const d = dentro[o] + 0.02 + q * SALTO, x = d * dx, z = ez + d * dz;
        const Z = c.R[6] * x + c.R[7] * y + c.R[8] * z + c.t[2];
        const u = Math.round((c.f * (c.R[0] * x + c.R[1] * y + c.R[2] * z + c.t[0])) / Z + c.u0), w = Math.round((c.f * (c.R[3] * x + c.R[4] * y + c.R[5] * z + c.t[1])) / Z + c.v0);
        if (u < 4 || w < 4 || u >= L - 4 || w >= L - 4) continue;
        // el borde de la foto no es el borde del pelo
        const X = m.caja.x + ((u + 0.5) * m.caja.lado) / L, Y = m.caja.y + ((w + 0.5) * m.caja.lado) / L;
        if (Math.min(X, Y, f.ancho - X, f.alto - Y) < 0.008 * f.ancho) continue;
        const k = w * L + u;
        if (r.prof[k] < Z - 0.03) continue; // lo tapa la propia cabeza
        pix[o * LEJOS + q] = k;
        // entre casilla y casilla hay unos diez píxeles
        if (m.pelo.m[k] > 100) for (let j = Math.max(0, w - 7); j <= Math.min(L - 1, w + 7); j++) for (let i2 = Math.max(0, u - 7); i2 <= Math.min(L - 1, u + 7); i2++) pegado[j * L + i2] = Math.min(pegado[j * L + i2], q * SALTO);
      }
    }
    for (let o = 0; o < n; o++) {
      const y = alturaDe(Math.floor(o / GIROS)), g = (((o % GIROS) + 0.5) / GIROS) * 2 * Math.PI, dx = Math.sin(g), dz = Math.cos(g), ez = ejeZ(y);
      let pintado = false;
      for (let q = LEJOS - 1; q >= 0; q--) {
        const k = pix[o * LEJOS + q];
        if (k < 0) continue;
        const d = dentro[o] + 0.02 + q * SALTO, x = d * dx, z = ez + d * dz;
        // de una foto a otra el pelo se mueve: un par de píxeles de margen
        const es = Math.max(m.pelo.m[k], m.pelo.m[k - 3], m.pelo.m[k + 3], m.pelo.m[k - 3 * L], m.pelo.m[k + 3 * L]) / 255;
        const rayo = [x - P[0], y - P[1], z - P[2]], l = Math.hypot(...rayo), mira = -(rayo[0] * dx + rayo[2] * dz) / l, deLado = 1 - mira * mira;
        const p = o * LEJOS + q;
        cercaVisto[o] |= q < 4 ? 1 << q : 0;
        quita[p] = Math.max(quita[p], suave(0.5, 0.2, es));
        // delante de la piel no hay duda de que está ahí; al aire, puede estar más cerca o más lejos, salvo que se mire de lado
        const delante = r.prof[k] < Infinity ? Math.max(0, mira) : 0;
        apoya[p] = Math.max(apoya[p], suave(0.4, 0.7, es) * suave(0.12, 0.04, q * SALTO - pegado[k]) * (0.2 + 0.8 * Math.max(suave(0.6, 0.95, deLado), delante)));
        if (es > 0.45) deLadoA[o] = Math.max(deLadoA[o], deLado);
        // (en el borde se cuela el fondo)
        if (!pintado && f.foto && mira > -0.1 && Math.min(m.pelo.m[k], m.pelo.m[k - 4], m.pelo.m[k + 4], m.pelo.m[k - 4 * L], m.pelo.m[k + 4 * L]) > 200) {
          pintado = true;
          const X = m.caja.x + (((k % L) + 0.5) * m.caja.lado) / L, Y = m.caja.y + ((Math.floor(k / L) + 0.5) * m.caja.lado) / L;
          const [a, e] = [Math.max(1, Math.min(f.ancho - 2, Math.round(X))), Math.max(1, Math.min(f.alto - 2, Math.round(Y)))];
          const vale = 0.1 + Math.max(0, mira);
          for (const [h, j] of [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
            const s = ((e + j) * f.ancho + a + h) * 4;
            for (let h2 = 0; h2 < 3; h2++) color[o * 3 + h2] += (vale * f.foto.data[s + h2]) / 5;
          }
          deColor[o] += vale;
        }
      }
    }
  });
  const si = new Float32Array(n), visto = new Float32Array(n), hueco = new Float32Array(n), grueso = new Float32Array(n), medido = new Float32Array(n);
  for (let o = 0; o < n; o++) {
    // hay pelo si queda algún punto apoyado; no lo hay si se han quitado todos los de cerca
    let hay = 0, no = 0, vistos = 0, primero = -1, ultimo = -1;
    for (let q = 0; q < LEJOS; q++) {
      const p = o * LEJOS + q;
      hay = Math.max(hay, apoya[p] * (1 - quita[p]));
      if (cercaVisto[o] & (1 << q) && q < 4) {
        no += quita[p];
        vistos++;
      }
      if (quita[p] < 0.5 && apoya[p] > 0.05) {
        if (primero < 0) primero = q;
        if (ultimo < 0 || ultimo === q - 1) ultimo = q;
      }
    }
    no = (1 - hay) * (vistos ? no / vistos : 0);
    visto[o] = Math.max(hay, no);
    si[o] = hay / (hay + no + 1e-6);
    if (primero < 0 || hay < 0.1) continue;
    hueco[o] = primero ? 0.01 + primero * SALTO : 0;
    grueso[o] = 0.02 + (ultimo + 0.5) * SALTO;
    // si llega hasta donde se busca, no es una medida
    medido[o] = ultimo < LEJOS - 1 ? suave(0.6, 0.97, deLadoA[o]) : 0;
  }
  for (let o = 0; o < n; o++) if (deColor[o]) for (let q = 0; q < 3; q++) color[o * 3 + q] /= deColor[o];
  return { dentro, si, visto, hueco, grueso, medido, color, deColor };
}

/**
 * La melena de esta persona, o null si no la lleva (corto, o recogido). `hay`: por vértice de la base, dónde hay pelo en la cabeza. `seguro`: se
 * sabe que la lleva, aunque en las fotos se vea poca.
 */
export function medirMelena(b: Base, pos: ArrayLike<number>, camaras: Camara[], fotos: FotoLista[], mapas: Mapa[], hay: ArrayLike<number>, seguro = false): Melena | null {
  const n = GIROS * FILAS;
  const { dentro, si, visto, hueco, grueso, medido, color, deColor } = buscarMelena(b, pos, camaras, fotos, mapas);

  // ¿cae pelo por el cuello? La altura que no deja dudas es de los lóbulos para abajo, antes de los hombros
  let cae = 0, mirado = 0;
  for (let f = 0; f < FILAS; f++) {
    const y = alturaDe(f);
    if (y > 0.01 || y < -0.21) continue;
    for (let g = 0; g < GIROS; g++) {
      const o = f * GIROS + g;
      cae += visto[o] * si[o];
      mirado += visto[o];
    }
  }
  if (!mirado || cae / mirado < (seguro ? 0.01 : 0.16)) return null;

  const puntas = medirPuntas(si, visto);

  // arriba, lo que ya se sabe de la cabeza
  for (let v = 0; v < b.nv; v++) {
    const y = pos[v * 3 + 1], f = Math.round((ARRIBA - y) / PASO);
    if (f < 0 || y < 0.3 || hay[v] < 0.6) continue;
    const o = f * GIROS + Math.min(GIROS - 1, Math.floor((enGiro(pos[v * 3], y, pos[v * 3 + 2])[0] / (2 * Math.PI)) * GIROS));
    si[o] = Math.max(si[o], hay[v]);
    visto[o] = Math.max(visto[o], 0.5);
  }
  // por detrás, salvo que una foto diga otra cosa: quien tiene melena a los lados la tiene en la espalda
  for (let f = 0; f < FILAS; f++) for (let g = 0; g < GIROS; g++) {
    const o = f * GIROS + g, espalda = suave(0.62, 0.95, -Math.cos(((g + 0.5) / GIROS) * 2 * Math.PI) * 0.5 + 0.5);
    if (visto[o] < 0.12 * espalda) {
      si[o] = 1;
      visto[o] = 0.04 * espalda;
    }
  }
  // por delante, si no se ha medido de lado, va pegado a la cara: con una foto sola saldría tan hinchado como sobre las orejas
  for (let o = 0; o < n; o++) {
    const lado = Math.acos(Math.cos((((o % GIROS) + 0.5) / GIROS) * 2 * Math.PI)), k = 0.4 * suave(1.35, 0.8, lado);
    if (medido[o] < k) [grueso[o], medido[o]] = [0.045, k];
  }
  const presencia = extender(si, visto, 1, 160, 1, 0.35);
  const abulta = extender(grueso, medido, 1, 240, 1, 1), separa = extender(hueco, medido, 1, 120, 1, 1);
  const tinte = extender(color, deColor.map((x) => Math.min(1, x)), 3, 160, 1, 1);

  const fin = new Float32Array(GIROS).fill(9);
  const sal = new Float32Array(n), fuera = new Float32Array(n);
  for (let g = 0; g < GIROS; g++) {
    let desde = -1, hasta = -1;
    for (let f = 0; f < FILAS; f++) {
      if (presencia[f * GIROS + g] < 0.5) continue;
      // un hueco corto es la oreja, que asoma; uno largo, que ahí no hay pelo
      if (desde >= 0 && f - hasta > 9) break;
      if (desde < 0) desde = f;
      hasta = f;
    }
    if (desde < 0) continue;
    const p = presencia[hasta * GIROS + g], q = hasta < FILAS - 1 ? presencia[(hasta + 1) * GIROS + g] : 0;
    const detras = Math.cos(((g + 0.5) / GIROS) * 2 * Math.PI) < -0.2;
    const visible = alturaDe(hasta + Math.max(0, Math.min(1, (p - 0.5) / Math.max(0.05, p - q))));
    fin[g] = !puntas ? visible : detras ? puntas[g] : Math.max(visible, puntas[g]);
    for (let f = 0; f < FILAS; f++) sal[f * GIROS + g] = f > hasta || alturaDe(f) < fin[g] ? 1 : suave(0.3, 0.6, presencia[f * GIROS + g]);
    // de las orejas para atrás una cortina no tiene agujeros: lo que parecía uno es el hombro o el cuello de otra foto
    if (detras) for (let f = desde; f < FILAS; f++) sal[f * GIROS + g] = 1;
  }
  const seMide = medido.reduce((a, x) => a + x, 0) > 4;
  for (let o = 0; o < n; o++) {
    fuera[o] = dentro[o] + Math.max(0.035, Math.min(0.34, seMide ? abulta[o] : TIPICO));
    // la cortina no tiene por qué ir pegada al cuello, pero tampoco es una lámina
    if (seMide) dentro[o] = Math.min(dentro[o] + separa[o], fuera[o] - 0.04);
  }
  // por fuera cae liso: no marca la oreja ni el hueco de debajo
  const lisa = alisar(fuera, 12);
  for (let o = 0; o < n; o++) lisa[o] = Math.max(lisa[o], dentro[o] + 0.03);
  return { hay: sal, dentro, fuera: lisa, fin: alisarGiro(fin), color: tinte };
}

/**
 * Hasta dónde llega el pelo en cada dirección. Se mide donde una foto enseña las puntas y, debajo, otra cosa; en las demás (la espalda) vale lo de las
 * que tiene más cerca: quien lleva media melena a los lados la lleva también detrás. Null si en ninguna se ven las puntas (la foto se acaba antes).
 */
function medirPuntas(si: Float32Array, visto: Float32Array): Float32Array | null {
  const punta = new Float32Array(GIROS), vale = new Float32Array(GIROS);
  for (let g = 0; g < GIROS; g++) {
    let ultima = -1, corta = -1;
    for (let f = 8; f < FILAS; f++) {
      const o = f * GIROS + g;
      if (visto[o] < 0.4) continue;
      if (si[o] > 0.5) [ultima, corta] = [f, -1];
      else if (si[o] < 0.35 && corta < 0) corta = f;
    }
    if (ultima < 0 || corta < 0 || corta - ultima > 5 || alturaDe(ultima) > 0.05) continue;
    punta[g] = alturaDe((ultima + corta) / 2);
    vale[g] = 1 / (corta - ultima);
  }
  if (vale.reduce((a, x) => a + x, 0) < 1) return null;
  return punta.map((_, g) => {
    let s = 0, w = 1e-12;
    for (let h = 0; h < GIROS; h++) {
      const d = Math.min(Math.abs(g - h), GIROS - Math.abs(g - h)) * (360 / GIROS), p = vale[h] * Math.exp(-((d / 45) ** 2));
      w += p;
      s += p * punta[h];
    }
    return s / w;
  });
}

function alisar(t: Float32Array, veces: number): Float32Array {
  for (let it = 0; it < veces; it++)
    t = t.map((x, o) => {
      const f = Math.floor(o / GIROS), g = o % GIROS;
      return 0.4 * x + 0.15 * (t[f * GIROS + ((g + 1) % GIROS)] + t[f * GIROS + ((g + GIROS - 1) % GIROS)] + t[Math.max(0, f - 1) * GIROS + g] + t[Math.min(FILAS - 1, f + 1) * GIROS + g]);
    });
  return t;
}

/** las puntas, sin dientes de una dirección a la siguiente (9: en esa no hay pelo) */
function alisarGiro(t: Float32Array): Float32Array {
  for (let it = 0; it < 2; it++)
    t = t.map((x, g) => {
      const v = [t[(g + GIROS - 1) % GIROS], t[(g + 1) % GIROS]].filter((y) => y < 9);
      return x < 9 && v.length ? 0.5 * x + (0.5 * v.reduce((a, y) => a + y, 0)) / v.length : x;
    });
  return t;
}

/**
 * La sombra de la melena: cuánta luz de alrededor le deja a un punto de la piel (0–1). Se mira en unas cuantas direcciones si sale al aire o da con pelo.
 */
export function sombraDeMelena(m: Melena, p: ArrayLike<number>, n: ArrayLike<number>): number {
  let tapa = 0, total = 0;
  for (const [a, e] of CIELO) {
    // un abanico alrededor de la normal
    const t = Math.abs(n[1]) < 0.9 ? [n[2], 0, -n[0]] : [1, 0, 0], l = Math.hypot(...t) || 1;
    const u = t.map((x) => x / l), w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const d = [0, 1, 2].map((q) => Math.cos(e) * n[q] + Math.sin(e) * (Math.cos(a) * u[q] + Math.sin(a) * w[q]));
    const vale = Math.cos(e);
    total += vale;
    for (const s of [0.03, 0.08, 0.16, 0.28]) {
      const x = p[0] + s * d[0], y = p[1] + s * d[1], z = p[2] + s * d[2];
      if (y < alturaDe(FILAS - 1) || y > 0.45) continue;
      const [g, r] = enGiro(x, y, z);
      if (enTabla(m.hay, y, g) < 0.5 || y < m.fin[Math.min(GIROS - 1, Math.floor((g / (2 * Math.PI)) * GIROS))]) continue;
      if (r > enTabla(m.dentro, y, g) - 0.02 && r < enTabla(m.fuera, y, g)) {
        tapa += vale * (1 - s * 1.6);
        break;
      }
    }
  }
  return 1 - tapa / total;
}
const CIELO: [number, number][] = [[0, 0], ...[0, 1, 2, 3, 4].map((k) => [(k * 2 * Math.PI) / 5, 0.7] as [number, number]), ...[0, 1, 2, 3, 4, 5].map((k) => [((k + 0.5) * Math.PI) / 3, 1.25] as [number, number])];
