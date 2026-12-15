import { aplicar, inversa, producto, semejanza, traspuesta, type V3 } from './algebra';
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
  /** el contorno de la cara en el atlas (u, v seguidos) */
  ovalo: number[];
  /** de cara (0) o de lado, en grados (+ hacia el lado izquierdo de la cara) */
  giro: number;
}

export interface CaraPaciente {
  v: 2;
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
  texturas: VistaTextura[];
  cols: number;
  filas: number;
  /** el atlas con los trozos de piel, en JPEG (data:) */
  atlas: string;
}

export const LADO_ATLAS = 512;
/** lo más que puede separarse la reconstrucción de un punto de su ancla para fiarse de esa ancla */
export const SESGO_MAX = 0.06;
/** cuánto puede moverse un punto como mucho (unidades de la cabeza, ≈ 3,6 cm): una mala detección no rompe la cara */
const MAX_DESPLAZ = 0.2;
/** los giros de los que se cogen fotos de la piel, por orden de importancia */
const GIROS = [0, -25, 25, -50, 50]; // como mucho 6: el sombreador mezcla hasta 6 vistas

/** De las vistas capturadas, la cara lista para pintar (menos el atlas, que se dibuja con los recortes). */
export function componer(capturas: Captura[], cab: AnclasCabeza): { cara: Omit<CaraPaciente, 'atlas'>; recortes: Recorte[] } {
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
      if (!c || elegidas.includes(f) || capturas[f].conImagen === false) return;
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
  const cols = Math.min(3, elegidas.length);
  const filas = Math.ceil(elegidas.length / cols);
  const recortes: Recorte[] = [];
  const texturas: VistaTextura[] = elegidas.map((f, k) => {
    const cap = capturas[f];
    const c = camaras[f]!;
    // un cuadrado alrededor de la cara, con margen
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) {
      x0 = Math.min(x0, cap.uv[i * 2]);
      x1 = Math.max(x1, cap.uv[i * 2]);
      y0 = Math.min(y0, cap.uv[i * 2 + 1]);
      y1 = Math.max(y1, cap.uv[i * 2 + 1]);
    }
    const lado = Math.max(x1 - x0, y1 - y0) * 1.3;
    const rx = (x0 + x1) / 2 - lado / 2;
    const ry = (y0 + y1) / 2 - lado / 2;
    const col = k % cols;
    const fila = Math.floor(k / cols);
    recortes.push({ vista: f, x: rx, y: ry, lado, col, fila });
    // píxel → atlas: u = (col + (px − rx) / lado) / cols, v = (fila + (py − ry) / lado) / filas; y px = (s R q + t).x, py = −(s R q + t).y
    const au = 1 / (lado * cols);
    const av = 1 / (lado * filas);
    const A = [
      c.s * c.R[0] * au, c.s * c.R[1] * au, c.s * c.R[2] * au, (col + (c.t[0] - rx) / lado) / cols,
      -c.s * c.R[3] * av, -c.s * c.R[4] * av, -c.s * c.R[5] * av, (fila + (-c.t[1] - ry) / lado) / filas,
    ];
    const F = rec.focal * Math.max(cap.ancho, cap.alto);
    const persp = F
      ? [(c.s * c.R[6]) / F, (c.s * c.R[7]) / F, (c.s * c.R[8]) / F, c.cerca0 / F, (col + (cap.ancho / 2 - rx) / lado) / cols, (fila + (cap.alto / 2 - ry) / lado) / filas]
      : undefined;
    // el contorno, un poco más ancho que el de MediaPipe (llega a la frente y bajo la barbilla), en el atlas
    let cx = 0, cy = 0;
    for (const i of OVALO) {
      cx += cap.uv[i * 2] / OVALO.length;
      cy += cap.uv[i * 2 + 1] / OVALO.length;
    }
    const ovalo: number[] = [];
    for (const i of OVALO) {
      const px = cx + (cap.uv[i * 2] - cx) * 1.04;
      const py = cy + (cap.uv[i * 2 + 1] - cy) * 1.04;
      ovalo.push((col + (px - rx) / lado) / cols, (fila + (py - ry) / lado) / filas);
    }
    return { A, persp, hacia: c.hacia, ovalo, giro: Math.round(c.giro) };
  });
  return {
    cara: {
      v: 2,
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
 * Cada vista pesa más cuanto más de frente mira la piel a su cámara, y nada fuera del contorno de la cara (con el borde difuminado).
 */
export function piel(
  q: ArrayLike<number>,
  nor: ArrayLike<number>,
  cara: Pick<CaraPaciente, 'texturas' | 'cols' | 'filas'>,
  /** los puntos de la cara (x, y, z seguidos): la piel no pasa de su lado */
  puntos: ArrayLike<number>,
): PielVertices {
  const nv = q.length / 3;
  const uv = new Float32Array(nv * 12);
  const pesos = new Float32Array(nv * 8);
  const Wpx = cara.cols * LADO_ATLAS;
  const Hpx = cara.filas * LADO_ATLAS;
  const difumina = LADO_ATLAS * 0.06;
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
      const dentro = dentroDifuminado(u * Wpx, v * Hpx, t.ovalo, Wpx, Hpx, difumina);
      if (dentro <= 0) return;
      const m = hueco ? 1 : Math.min(1, (mira - 0.08) / 0.3);
      w[k] = dentro * m * (hueco ? Math.max(0.05, mira) : mira) ** 4;
      alfa = Math.max(alfa, dentro * m);
      suma += w[k];
    });
    // el cuello queda detrás de la barbilla y cae dentro del contorno de la foto, pero ahí lo que se ve es la barba: lejos de la cara, nada
    if (alfa > 0) {
      let d2 = Infinity;
      for (let i = 0; i < puntos.length; i += 3) d2 = Math.min(d2, (x - puntos[i]) ** 2 + (y - puntos[i + 1]) ** 2 + (z - puntos[i + 2]) ** 2);
      alfa *= Math.max(0, Math.min(1, (0.115 - Math.sqrt(d2)) / 0.035));
    }
    for (let k = 0; k < 6; k++) pesos[j * 8 + k] = suma > 0 && k < cara.texturas.length ? w[k] / suma : 0;
    pesos[j * 8 + 6] = alfa;
  }
  return { uv, pesos };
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

export const CLAVE_CARA = 'estetica-facial-cara-v2';
/** las de antes: medidas contra otras anclas y sin la forma del contorno ni de la nariz. No se pueden convertir: hay que repetir la captura */
export const CLAVE_CARA_VIEJA = 'estetica-facial-cara-v1';

export function leerCara(guardado: string | null): CaraPaciente | null {
  if (!guardado) return null;
  try {
    const c = JSON.parse(guardado) as CaraPaciente;
    const ok =
      c?.v === 2 &&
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
