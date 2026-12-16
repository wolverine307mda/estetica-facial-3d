import { aplicar, inversa, producto, semejanza, traspuesta, type V3 } from './algebra';
import { contornoPiel, type Pixeles } from './cuello';
import { PUNTOS_CARA, reconstruir, type Vista } from './reconstruir';

// La cara del paciente sobre la cabeza del modelo. No se cambia la malla por otra: se deforma la de siempre para que sus puntos de la cara
// caigan donde los del paciente, y se le pinta encima la piel de las fotos. Así las zonas, las fronteras y el plan siguen valiendo, porque
// cada vértice sigue siendo el mismo, solo que movido.
//
// Las cuentas en el marco de la cabeza (el del modelo):
//   · anclas: dónde caen los 468 puntos de MediaPipe sobre nuestra cabeza (se sacaron una vez con renders: ver anclar.ts);
//   · xCabeza: nuestra cabeza reconstruida con el mismo método que la del paciente, para que los sesgos del método se cancelen;
//   · X del paciente, llevada sobre xCabeza con la mejor semejanza (el tamaño absoluto no se sabe: se queda el de nuestra cabeza).
// El desplazamiento de cada punto es δ = Xpaciente − xCabeza, y se aplica en su ancla. Para pintar, un punto de la cabeza deformada se
// lleva a donde lo ven las cámaras restando el sesgo β = ancla − xCabeza (interpolado igual que δ).

/** el contorno de la cara de MediaPipe, en orden, empezando por la frente */
export const OVALO = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58,
  132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];

/** lo medido una vez sobre nuestra cabeza (anclas-cabeza.ts) */
export interface AnclasCabeza {
  anclas: ArrayLike<number>;
  xCabeza: ArrayLike<number>;
  /** triángulos de la malla de MediaPipe, mirando hacia fuera */
  triangulos: ArrayLike<number>;
}

/** una vista capturada: sus puntos (en píxeles) y cómo es la imagen */
export interface Captura extends Vista {
  ancho: number;
  alto: number;
  /** cuánto detalle tiene (0–1, más es más nítida): para elegir las fotos de la piel */
  nitidez: number;
  /** si se guardó su imagen (de las vistas de vídeo solo se guarda la mejor de cada ángulo): las que no, solo dan forma */
  conImagen?: boolean;
}

/** de dónde sale cada trozo de la piel: la vista y el cuadrado que se recorta de ella, y dónde va en el atlas */
export interface Recorte {
  vista: number;
  x: number;
  y: number;
  lado: number;
  col: number;
  fila: number;
}

export interface VistaTextura {
  /** punto de la cabeza (sin sesgo) → coordenada en el atlas (u a la derecha, v hacia abajo): 2 filas de 4 */
  A: number[];
  /** la perspectiva de la foto: cuánto se acerca a la cámara un punto de la cabeza, en veces su distancia (x, y, z, constante), y el centro
   *  de la imagen en el atlas (u, v). Sin ella (caras guardadas antes) la proyección es plana */
  persp?: number[];
  /** hacia dónde está la cámara, en el marco de la cabeza */
  hacia: V3;
  /** el contorno de la piel en el atlas (u, v seguidos): el de la cara, alargado por la papada y el cuello hasta la ropa */
  ovalo: number[];
  /** de cara (0) o de lado, en grados (+ hacia el lado izquierdo de la cara) */
  giro: number;
}

/** una foto y cómo la ve su cámara: como VistaTextura, pero en píxeles de la foto */
export interface Mirada extends Pick<VistaTextura, 'A' | 'persp' | 'hacia' | 'giro'> {
  /** cuál de las capturas es */
  vista: number;
}

export interface CaraPaciente {
  v: 3;
  creada: string;
  /** vistas que se usaron para la forma, de las que se capturaron */
  vistas: number;
  capturadas?: number;
  /** el giro (grados) de cada vista capturada; null en las descartadas */
  giros?: (number | null)[];
  /** error medio de la reconstrucción (fracción del tamaño de la cara) */
  error: number;
  /** cuánto se mueve cada punto de MediaPipe (468 × 3) */
  desplaz: number[];
  /** lo que faltaba para casar con el contorno de las fotos (contornos.ts): x, y, z de la cabeza de siempre y cuánto se mueve, seguidos */
  ajuste?: number[];
  texturas: VistaTextura[];
  cols: number;
  filas: number;
  /** el atlas con los trozos de piel, en JPEG (data:) */
  atlas: string;
}

export const LADO_ATLAS = 640;
/** lo más que puede separarse la reconstrucción de un punto de su ancla para fiarse de esa ancla */
export const SESGO_MAX = 0.06;
/** cuánto puede moverse un punto como mucho (unidades de la cabeza, ≈ 3,6 cm): una mala detección no rompe la cara */
const MAX_DESPLAZ = 0.2;
/** los giros de los que se cogen fotos de la piel, por orden de importancia */
const GIROS = [0, -25, 25, -50, 50]; // como mucho 5: con la de la barbilla arriba, las 6 que mezcla el sombreador

/** De las vistas capturadas y sus fotos (en el mismo orden), la cara lista para pintar, menos el atlas, que se dibuja con los recortes. */
export function componer(capturas: Captura[], cab: AnclasCabeza, fotos: (Pixeles | null)[] = []): { cara: Omit<CaraPaciente, 'atlas'>; recortes: Recorte[]; miradas: Mirada[] } {
  const n = PUNTOS_CARA;
  const confianza = confianzaDe(cab);
  const rec = reconstruir(capturas, cab.triangulos, { confianza });
  // la forma del paciente en el marco de la cabeza
  const S = semejanza(rec.X, cab.xCabeza, confianza);
  const desplaz: number[] = new Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = aplicar(S.R, rec.X[i * 3], rec.X[i * 3 + 1], rec.X[i * 3 + 2]);
    let d: V3 = [0, 0, 0];
    for (let k = 0; k < 3; k++) d[k] = S.s * r[k] + S.t[k] - cab.xCabeza[i * 3 + k];
    const l = Math.hypot(...d);
    if (l > MAX_DESPLAZ) d = d.map((v) => (v * MAX_DESPLAZ) / l) as V3;
    for (let k = 0; k < 3; k++) desplaz[i * 3 + k] = d[k];
  }
  // cada cámara vista desde la cabeza: (x, −y, −z) del píxel = s · Rc · q + tc, con q en el marco de la cabeza
  const Si = inversa(S);
  const camaras = rec.camaras.map((c) => {
    if (!c) return null;
    const R = producto(c.R, Si.R);
    const s = c.s * Si.s;
    const tt = aplicar(c.R, Si.t[0], Si.t[1], Si.t[2]);
    const t: V3 = [c.s * tt[0] + c.t[0], c.s * tt[1] + c.t[1], c.s * tt[2] + c.t[2]];
    // la cámara mira por −z: su eje z, en el marco de la cabeza, apunta hacia ella
    const Rt = traspuesta(R);
    const hacia: V3 = [Rt[2], Rt[5], Rt[8]];
    return { s, R, t, cerca0: c.s * tt[2], hacia, giro: (Math.atan2(hacia[0], hacia[2]) * 180) / Math.PI };
  });
  // las vistas para la piel: la más de frente y las más cercanas a los giros de GIROS, sin repetir, prefiriendo las nítidas
  const elegidas: number[] = [];
  for (const g of GIROS) {
    let mejor = -1;
    let min = Infinity;
    camaras.forEach((c, f) => {
      if (!c || elegidas.includes(f) || capturas[f].conImagen === false || capturas[f].arriba) return;
      const lejos = Math.abs(c.giro - g);
      if (lejos > 18 && g !== 0) return;
      const nota = lejos - 6 * capturas[f].nitidez;
      if (nota < min) {
        min = nota;
        mejor = f;
      }
    });
    if (mejor >= 0) elegidas.push(mejor);
  }
  // en píxeles de su foto: x = (s R q + t).x, y = −(s R q + t).y, y lo que se acerca a la cámara en veces su distancia
  const mirada = (f: number): Mirada => {
    const c = camaras[f]!;
    const { ancho, alto } = capturas[f];
    const F = rec.focal * Math.max(ancho, alto);
    const A = [c.s * c.R[0], c.s * c.R[1], c.s * c.R[2], c.t[0], -c.s * c.R[3], -c.s * c.R[4], -c.s * c.R[5], -c.t[1]];
    const persp = F ? [(c.s * c.R[6]) / F, (c.s * c.R[7]) / F, (c.s * c.R[8]) / F, c.cerca0 / F, ancho / 2, alto / 2] : undefined;
    return { A, persp, hacia: c.hacia, giro: c.giro, vista: f };
  };
  // y la de la barbilla arriba, que es la única que ve la papada de frente
  const arriba = capturas.findIndex((c, f) => c.arriba && c.conImagen !== false && camaras[f]);
  if (arriba >= 0) elegidas.push(arriba);
  const cols = Math.min(3, elegidas.length);
  const filas = Math.ceil(elegidas.length / cols);
  const recortes: Recorte[] = [];
  const texturas: VistaTextura[] = elegidas.map((f, k) => {
    const cap = capturas[f];
    const m = mirada(f);
    const borde = contornoPiel(cap, fotos[f], cab.triangulos);
    // un cuadrado alrededor de ella y de la cara, con margen
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of [cap.uv, borde])
      for (let i = 0; i < p.length; i += 2) {
        x0 = Math.min(x0, p[i]);
        x1 = Math.max(x1, p[i]);
        y0 = Math.min(y0, p[i + 1]);
        y1 = Math.max(y1, p[i + 1]);
      }
    const lado = Math.max(x1 - x0, y1 - y0) * 1.2;
    const rx = (x0 + x1) / 2 - lado / 2;
    const ry = (y0 + y1) / 2 - lado / 2;
    const col = k % cols;
    const fila = Math.floor(k / cols);
    recortes.push({ vista: f, x: rx, y: ry, lado, col, fila });
    // píxel → atlas
    const u = (x: number): number => (col + (x - rx) / lado) / cols;
    const v = (y: number): number => (fila + (y - ry) / lado) / filas;
    const A = m.A.map((a, j) => (j === 3 ? u(a) : j === 7 ? v(a) : a / (lado * (j < 4 ? cols : filas))));
    const persp = m.persp && [...m.persp.slice(0, 4), u(m.persp[4]), v(m.persp[5])];
    const ovalo = borde.map((p, i) => Math.round((i % 2 ? v(p) : u(p)) * 1e4) / 1e4);
    return { A, persp, hacia: m.hacia, ovalo, giro: Math.round(m.giro) };
  });
  return {
    cara: {
      v: 3,
      creada: new Date().toISOString(),
      vistas: rec.camaras.filter(Boolean).length,
      capturadas: capturas.length,
      giros: camaras.map((c) => (c ? Math.round(c.giro) : null)),
      error: rec.error,
      desplaz,
      texturas,
      cols,
      filas,
    },
    recortes,
    // para medir el contorno; con la barbilla arriba, el cuello y la papada se estiran: esa no
    miradas: capturas.flatMap((c, f) => (camaras[f] && c.conImagen !== false && !c.arriba ? [mirada(f)] : [])),
  };
}

/** Los atributos de la piel para cada vértice: hasta 6 vistas, con su coordenada en el atlas y su peso, y cuánto se ve la foto (alfa). */
export interface PielVertices {
  /** u, v de las vistas 0–5 (12 por vértice) */
  uv: Float32Array;
  /** pesos de las vistas 0–5, normalizados, y alfa (8 por vértice: w0–w5, alfa, 0) */
  pesos: Float32Array;
}

/** dónde cae en el atlas un punto de la cabeza (u a la derecha, v hacia abajo) */
export function proyectar(t: Pick<VistaTextura, 'A' | 'persp'>, x: number, y: number, z: number): [number, number] {
  const { A, persp: p } = t;
  const u = A[0] * x + A[1] * y + A[2] * z + A[3];
  const v = A[4] * x + A[5] * y + A[6] * z + A[7];
  if (!p) return [u, v];
  const lejos = 1 - (p[0] * x + p[1] * y + p[2] * z + p[3]);
  return [p[4] + (u - p[4]) / lejos, p[5] + (v - p[5]) / lejos];
}

/**
 * q: posición de cada vértice ya deformado y sin sesgo (donde lo ven las cámaras); nor: su normal en la cabeza deformada.
 * Cada vista pesa más cuanto más de frente mira la piel a su cámara, y nada si la tapa otra parte de la cabeza o si cae fuera del contorno
 * de la piel (con el borde difuminado).
 */
export function piel(
  q: ArrayLike<number>,
  nor: ArrayLike<number>,
  cara: Pick<CaraPaciente, 'texturas' | 'cols' | 'filas'>,
  indices: ArrayLike<number>,
): PielVertices {
  const nv = q.length / 3;
  const uv = new Float32Array(nv * 12);
  const pesos = new Float32Array(nv * 8);
  const Wpx = cara.cols * LADO_ATLAS;
  const Hpx = cara.filas * LADO_ATLAS;
  const difumina = LADO_ATLAS * 0.06;
  const ve = cara.texturas.map((t, k) => visibles(t, q, indices, k % cara.cols, Math.floor(k / cara.cols), cara.cols, cara.filas));
  const w = new Float64Array(6);
  for (let j = 0; j < nv; j++) {
    const x = q[j * 3], y = q[j * 3 + 1], z = q[j * 3 + 2];
    // por debajo de la nariz y en el pliegue de las aletas no mira de frente ninguna foto: se coge la que mejor lo vea, o quedaban motas de
    // porcelana en mitad de la cara
    const hueco = Math.abs(x) < 0.16 && y > 0.05 && y < 0.24 && z > 0.36;
    let suma = 0;
    let alfa = 0;
    cara.texturas.forEach((t, k) => {
      const [u, v] = proyectar(t, x, y, z);
      uv[j * 12 + k * 2] = u;
      uv[j * 12 + k * 2 + 1] = v;
      const mira = nor[j * 3] * t.hacia[0] + nor[j * 3 + 1] * t.hacia[1] + nor[j * 3 + 2] * t.hacia[2];
      w[k] = 0;
      if (mira <= (hueco ? -0.6 : 0.08)) return;
      const m = hueco ? 1 : ve[k][j] * Math.min(1, (mira - 0.08) / 0.2);
      if (m <= 0) return;
      const dentro = dentroDifuminado(u * Wpx, v * Hpx, t.ovalo, Wpx, Hpx, difumina);
      if (dentro <= 0) return;
      w[k] = dentro * m * Math.max(0.05, mira) ** 4;
      alfa = Math.max(alfa, dentro * m);
      suma += w[k];
    });
    for (let k = 0; k < 6; k++) pesos[j * 8 + k] = suma > 0 && k < cara.texturas.length ? w[k] / suma : 0;
    pesos[j * 8 + 6] = alfa;
  }
  return { uv, pesos };
}

/**
 * Por debajo de la barbilla no mira de frente casi ninguna foto. Lo que quede sin piel ahí se rellena desde alrededor: las coordenadas del
 * atlas pasan poco a poco de las de un borde del hueco a las del otro (la barba de la barbilla, la piel del cuello), así que se ve seguido.
 * base: la cabeza de siempre, para saber qué vértices son.
 */
export function rellenarPapada(p: PielVertices, base: ArrayLike<number>, indices: ArrayLike<number>): void {
  const nv = base.length / 3;
  const debajo = (j: number): boolean => Math.abs(base[j * 3]) < 0.34 && base[j * 3 + 1] < -0.1 && base[j * 3 + 1] > -0.45 && base[j * 3 + 2] > -0.06;
  const vec = new Map<number, Set<number>>();
  for (let j = 0; j < nv; j++) if (debajo(j) && p.pesos[j * 8 + 6] < 0.92) vec.set(j, new Set());
  for (let t = 0; t < indices.length; t += 3)
    for (let a = 0; a < 3; a++) {
      const s = vec.get(indices[t + a]);
      if (s) for (let b = 0; b < 3; b++) if (b !== a) s.add(indices[t + b]);
    }
  // y en el pie del busto, nada: ahí ya es ropa
  for (let j = 0; j < nv; j++) p.pesos[j * 8 + 6] *= Math.max(0, Math.min(1, (base[j * 3 + 1] + 0.54) / 0.1));
  for (const j of vec.keys()) p.pesos.fill(0, j * 8, j * 8 + 7);
  const hueco = [...vec.keys()];
  const uv = new Float64Array(12);
  const w = new Float64Array(7);
  for (let vuelta = 0; vuelta < 240; vuelta++) {
    // de un lado a otro en vueltas alternas, para que no tire más de un borde
    for (let i = 0; i < hueco.length; i++) {
      const j = hueco[vuelta % 2 ? hueco.length - 1 - i : i];
      uv.fill(0);
      w.fill(0);
      let n = 0;
      for (const b of vec.get(j)!) {
        const alfa = p.pesos[b * 8 + 6];
        if (alfa <= 0 && vec.has(b)) continue; // aún sin rellenar
        n++;
        w[6] += alfa;
        for (let k = 0; k < 6; k++) {
          const q = alfa * p.pesos[b * 8 + k];
          w[k] += q;
          uv[k * 2] += q * p.uv[b * 12 + k * 2];
          uv[k * 2 + 1] += q * p.uv[b * 12 + k * 2 + 1];
        }
      }
      if (!n || !w[6]) continue;
      for (let k = 0; k < 6; k++) {
        p.pesos[j * 8 + k] = w[k] / w[6];
        if (w[k] <= 0) continue;
        p.uv[j * 12 + k * 2] = uv[k * 2] / w[k];
        p.uv[j * 12 + k * 2 + 1] = uv[k * 2 + 1] / w[k];
      }
      p.pesos[j * 8 + 6] = w[6] / n;
    }
  }
}

/** el lado de la rejilla de profundidad de cada foto */
const REJILLA = 256;

/** Qué vértices ve cada foto (0–1): los que no tienen otra parte de la cabeza delante. La barbilla tapa el cuello, y la nariz, la mejilla. */
function visibles(t: VistaTextura, q: ArrayLike<number>, indices: ArrayLike<number>, col: number, fila: number, cols: number, filas: number): Float32Array {
  const nv = q.length / 3;
  const x = new Float32Array(nv);
  const y = new Float32Array(nv);
  const z = new Float32Array(nv);
  for (let j = 0; j < nv; j++) {
    const [u, v] = proyectar(t, q[j * 3], q[j * 3 + 1], q[j * 3 + 2]);
    x[j] = (u * cols - col) * REJILLA;
    y[j] = (v * filas - fila) * REJILLA;
    z[j] = q[j * 3] * t.hacia[0] + q[j * 3 + 1] * t.hacia[1] + q[j * 3 + 2] * t.hacia[2];
  }
  const prof = new Float32Array(REJILLA * REJILLA).fill(-Infinity);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    const x0 = Math.max(0, Math.ceil(Math.min(x[a], x[b], x[c]) - 0.5)), x1 = Math.min(REJILLA - 1, Math.floor(Math.max(x[a], x[b], x[c]) + 0.5));
    const y0 = Math.max(0, Math.ceil(Math.min(y[a], y[b], y[c]) - 0.5)), y1 = Math.min(REJILLA - 1, Math.floor(Math.max(y[a], y[b], y[c]) + 0.5));
    // triángulos del tamaño de un píxel: con su profundidad media basta
    const m = (z[a] + z[b] + z[c]) / 3;
    for (let v = y0; v <= y1; v++) for (let u = x0; u <= x1; u++) if (m > prof[v * REJILLA + u]) prof[v * REJILLA + u] = m;
  }
  const r = new Float32Array(nv);
  for (let j = 0; j < nv; j++) {
    const u = Math.round(x[j]), v = Math.round(y[j]);
    if (u < 0 || v < 0 || u >= REJILLA || v >= REJILLA) continue;
    const detras = prof[v * REJILLA + u] - z[j];
    r[j] = Math.max(0, Math.min(1, (0.06 - detras) / 0.035));
  }
  return r;
}

/** 1 dentro del polígono a más de `d` de su borde, 0 fuera, y en medio, suave (en píxeles del atlas) */
function dentroDifuminado(px: number, py: number, pol: number[], W: number, H: number, d: number): number {
  let dentro = false;
  let min = Infinity;
  const m = pol.length / 2;
  for (let i = 0, j = m - 1; i < m; j = i++) {
    const xi = pol[i * 2] * W, yi = pol[i * 2 + 1] * H;
    const xj = pol[j * 2] * W, yj = pol[j * 2 + 1] * H;
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) dentro = !dentro;
    const ex = xj - xi, ey = yj - yi;
    const t = Math.max(0, Math.min(1, ((px - xi) * ex + (py - yi) * ey) / (ex * ex + ey * ey || 1)));
    min = Math.min(min, Math.hypot(px - xi - t * ex, py - yi - t * ey));
  }
  if (!dentro) return 0;
  const k = Math.min(1, min / d);
  return k * k * (3 - 2 * k);
}

/**
 * Cuánto fiarse de cada punto (0–1). Los del contorno de la cara (mandíbula, sienes) MediaPipe los pone en la silueta de cada imagen,
 * que se mueve al girar la cabeza: no son un punto fijo de la piel. Se nota en que nuestra cabeza reconstruida los pone lejos de su
 * ancla (sesgo grande): esos cuentan poco en la reconstrucción y no empujan la deformación.
 */
export function confianzaDe(cab: AnclasCabeza): Float64Array {
  const c = new Float64Array(PUNTOS_CARA);
  for (let i = 0; i < PUNTOS_CARA; i++) {
    const b = Math.hypot(cab.anclas[i * 3] - cab.xCabeza[i * 3], cab.anclas[i * 3 + 1] - cab.xCabeza[i * 3 + 1], cab.anclas[i * 3 + 2] - cab.xCabeza[i * 3 + 2]);
    c[i] = b < SESGO_MAX ? 1 : b < SESGO_MAX * 2 ? 0.25 : 0.03;
  }
  return c;
}

// —— guardar en el navegador ——

export const CLAVE_CARA = 'estetica-facial-cara-v3';
/** las de antes: medidas contra otras anclas y sin el contorno de las fotos ni el cuello. No se pueden convertir: hay que repetir la captura */
export const CLAVES_VIEJAS = ['estetica-facial-cara-v1', 'estetica-facial-cara-v2'];

export function leerCara(guardado: string | null): CaraPaciente | null {
  if (!guardado) return null;
  try {
    const c = JSON.parse(guardado) as CaraPaciente;
    const ok =
      c?.v === 3 &&
      Array.isArray(c.desplaz) &&
      c.desplaz.length === PUNTOS_CARA * 3 &&
      c.desplaz.every((x) => Number.isFinite(x)) &&
      Array.isArray(c.texturas) &&
      c.texturas.length >= 1 &&
      c.texturas.length <= 6 &&
      c.texturas.every((t) => t.A?.length === 8 && (!t.persp || t.persp.length === 6) && t.hacia?.length === 3 && Array.isArray(t.ovalo)) &&
      typeof c.atlas === 'string' &&
      c.atlas.startsWith('data:image/');
    return ok ? c : null;
  } catch {
    return null;
  }
}
