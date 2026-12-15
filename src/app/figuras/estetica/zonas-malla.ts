import type { ZonaId } from './zonas-ids';

// Las zonas de «Estética facial» sobre la malla de la cabeza (`/figuras/cabeza-v1.bin`), sin three ni Angular: se llama para cada
// vértice al cargar y en los tests. Todo va en el marco canónico del modelo: Y arriba, la cara mira a +Z, el plano de simetría es X = 0,
// 2 unidades de alto (de la base del cuello al vértice) y el origen en el centro de la caja en Y y Z. Una unidad son unos 18 cm.
// Los puntos se sacaron de la malla (perfil medio, mapas de profundidad, cortes y normales); en los simétricos, el del lado +X.

type V3 = [number, number, number];

export const PUNTOS = {
  vertice: [0, 1, -0.063], // lo más alto de la cabeza
  trichion: [0, 0.772, 0.417], // donde empezaría el pelo: la frente se dobla 30° hacia atrás (la escultura es calva)
  glabela: [0, 0.448, 0.477], // lo más saliente entre las cejas respecto a la cuerda nasion–frente
  nasion: [0, 0.351, 0.464], // lo más hundido entre la frente y la nariz
  cejaCabeza: [0.085, 0.409, 0.464], // arranque de la ceja, encima del ala
  cejaPico: [0.223, 0.434, 0.421], // lo más alto del arco
  cejaCola: [0.326, 0.429, 0.276], // final, en la línea ala–canto externo
  cantoInterno: [0.098, 0.321, 0.363], // esquina del ojo junto a la nariz
  cantoExterno: [0.26, 0.347, 0.336], // esquina de fuera
  ojo: [0.179, 0.332, 0.35], // centro de la abertura del ojo
  parpadoSuperior: [0.179, 0.362, 0.385], // borde del párpado superior en el centro
  parpadoInferior: [0.179, 0.301, 0.394], // cresta del párpado inferior en el centro
  pronasale: [0, 0.177, 0.579], // punta de la nariz
  alar: [0.08, 0.129, 0.449], // surco del ala de la nariz con la mejilla
  subnasale: [0, 0.091, 0.497], // donde la columela se junta con el labio
  labioSuperior: [0, 0.037, 0.516], // lo más saliente del labio de arriba (borde del bermellón)
  estomion: [0, -0.012, 0.483], // entre los labios
  labioInferior: [0, -0.047, 0.494], // lo más saliente del labio de abajo
  comisura: [0.118, -0.021, 0.416], // esquina de la boca
  surcoMentolabial: [0, -0.078, 0.459], // lo más hundido entre el labio inferior y la barbilla
  pogonion: [0, -0.22, 0.431], // lo más saliente de la barbilla respecto a la cuerda surco–menton
  menton: [0, -0.25, 0.356], // lo más bajo del contorno de la barbilla
  cervical: [0, -0.247, 0.143], // el ángulo entre la barbilla y el cuello: donde empieza el cuello por delante
  gonion: [0.312, -0.033, 0.05], // ángulo de la mandíbula
  pomulo: [0.265, 0.16, 0.351], // lo más saliente del pómulo mirando en 3/4 (cuadrante de Hinderer)
  bordeCara: [0.379, 0.332, 0.093], // borde lateral de la cara a la altura de los ojos (vista de frente, sin la oreja)
  trago: [0.393, 0.182, -0.085], // delante del hoyo de la concha
  orejaArriba: [0.453, 0.418, -0.202],
  orejaAbajo: [0.336, 0.046, -0.098], // final del lóbulo
  orejaAtras: [0.442, 0.286, -0.278],
} satisfies Record<string, V3>;

/** Alturas de las líneas de los tercios faciales: frente (trichion–glabela), medio (glabela–subnasal) e inferior (subnasal–menton). */
export const TERCIOS = {
  trichion: PUNTOS.trichion[1],
  glabela: PUNTOS.glabela[1],
  subnasale: PUNTOS.subnasale[1],
  menton: PUNTOS.menton[1],
};

/** Las X de las seis líneas verticales de los quintos (de −X a +X): borde de la cara, canto externo, canto interno y sus simétricos. */
export const QUINTOS: number[] = [
  -PUNTOS.bordeCara[0],
  -PUNTOS.cantoExterno[0],
  -PUNTOS.cantoInterno[0],
  PUNTOS.cantoInterno[0],
  PUNTOS.cantoExterno[0],
  PUNTOS.bordeCara[0],
];

// ---------- reglas fijas: lo que tiene un borde claro en la malla

// Borde inferior de la mandíbula (x, y, z), de la barbilla al ángulo: en cada corte x = c, donde la cara se vuelve suelo
// (la tangente del corte pasa a ir el doble hacia atrás que hacia abajo).
const BORDE_MANDIBULA_3D: V3[] = [
  [0.02, -0.243, 0.402],
  [0.04, -0.241, 0.391],
  [0.06, -0.238, 0.372],
  [0.08, -0.23, 0.358],
  [0.1, -0.22, 0.343],
  [0.12, -0.21, 0.322],
  [0.14, -0.197, 0.304],
  [0.16, -0.185, 0.28],
  [0.18, -0.17, 0.256],
  [0.2, -0.151, 0.241],
  [0.22, -0.129, 0.231],
  [0.24, -0.111, 0.205],
  [0.26, -0.093, 0.165],
  PUNTOS.gonion,
];
// Visto de lado (−z, y), que es como se compara: por debajo de esa línea ya no es cara (con −z la tabla va creciendo)
const BORDE_MANDIBULA: [number, number][] = BORDE_MANDIBULA_3D.map(([, y, z]) => [-z, y]);

// La oreja vista de lado: una elipse (centro z/y, ángulo del eje largo, semiejes) y la piel de alrededor (x en función de z, y)
const OREJA = { z: -0.159, y: 0.246, ang: -0.373, largo: 0.213, ancho: 0.109 };
const pielJuntoOreja = (z: number, y: number): number =>
  0.3303 + 0.1097 * z + 0.2673 * y - 0.8255 * z * z - 0.3604 * y * y - 0.9323 * z * y;

// Línea del pelo según el ángulo alrededor de la cabeza (0° de frente, 90° de lado, 180° detrás): [grados, y]
const PELO: [number, number][] = [
  [0, PUNTOS.trichion[1]],
  [25, 0.755],
  [45, 0.68],
  [58, 0.62],
  [70, 0.585],
  [85, 0.54],
  [98, 0.47],
  [110, 0.45],
  [120, 0.26],
  [130, 0.12],
  [155, 0.03],
  [180, -0.02],
];
const EJE_Z = -0.05; // eje vertical de la cabeza (en z) para medir ese ángulo

function tramo(tabla: [number, number][], t: number): number {
  if (t <= tabla[0][0]) return tabla[0][1];
  for (let i = 1; i < tabla.length; i++) {
    const [a, ya] = tabla[i - 1],
      [b, yb] = tabla[i];
    if (t <= b) return ya + ((yb - ya) * (t - a)) / (b - a);
  }
  return tabla[tabla.length - 1][1];
}

// Borde de la mandíbula: para z por delante del ángulo, la y del borde; por detrás, la rama sube del ángulo al lóbulo
function bajoMandibula(y: number, z: number): boolean {
  const g = PUNTOS.gonion,
    l = PUNTOS.orejaAbajo;
  if (z >= g[2]) return y < tramo(BORDE_MANDIBULA, -z);
  if (y < g[1]) return true;
  if (y > l[1] + 0.03) return false;
  // la rama: del ángulo (gonion) al lóbulo; detrás de esa línea es cuello
  const zr = g[2] + ((l[2] - g[2]) * (y - g[1])) / (l[1] - g[1]);
  return z < zr;
}

function enOreja(ax: number, y: number, z: number): boolean {
  const dy = y - OREJA.y,
    dz = z - OREJA.z,
    c = Math.cos(OREJA.ang),
    s = Math.sin(OREJA.ang);
  const a = (dy * c + dz * s) / OREJA.largo,
    b = (-dy * s + dz * c) / OREJA.ancho;
  const r = a * a + b * b;
  if (r > 1.1) return false;
  // dentro de la elipse, lo que sobresale de la piel de alrededor (o el centro, aunque esté hundido: la concha)
  return ax > pielJuntoOreja(z, y) - 0.004 || r < 0.35;
}

// La abertura del ojo (lo que se ve del globo): almendra sobre la línea entre cantos
function enGlobo(ax: number, y: number, z: number): boolean {
  if (z < 0.25) return false;
  const [xi, yi] = PUNTOS.cantoInterno,
    [xe, ye] = PUNTOS.cantoExterno;
  const ex = xe - xi,
    ey = ye - yi,
    l2 = ex * ex + ey * ey;
  const u = ((ax - xi) * ex + (y - yi) * ey) / l2;
  if (u <= 0.02 || u >= 0.98) return false;
  const v = ((y - yi) * ex - (ax - xi) * ey) / Math.sqrt(l2); // + hacia arriba
  const f = Math.pow(Math.sin(Math.PI * u), 0.7) * (u > 0.5 ? 1 - 0.6 * (u - 0.5) : 1); // la parte de fuera es más baja
  return v < 0.024 * f && v > -0.004 * f;
}

function enNariz(ax: number, y: number, z: number): boolean {
  const [, yn] = PUNTOS.nasion,
    ys = PUNTOS.subnasale[1],
    ya = PUNTOS.alar[1];
  if (y < ys - 0.004 || y > yn + 0.01 || z < 0.4) return false;
  // ancho: el ala hasta un poco por encima de su surco, luego el dorso se estrecha hasta el nasion
  const alto = ya + 0.06;
  const w =
    y <= alto
      ? PUNTOS.alar[0] + 0.004
      : PUNTOS.alar[0] +
        0.004 +
        ((0.045 - PUNTOS.alar[0] - 0.004) * (y - alto)) / (yn + 0.01 - alto);
  return ax < w;
}

// Bermellón: una lente entre las comisuras, de la línea del labio de arriba a la del de abajo
function enLabios(ax: number, y: number, z: number): boolean {
  const [xc, yc] = PUNTOS.comisura;
  if (ax >= xc || z < 0.38) return false;
  const k = Math.sqrt(1 - (ax / xc) * (ax / xc));
  const arriba = yc + (PUNTOS.labioSuperior[1] + 0.004 - yc) * k;
  const abajo = yc - (yc - (PUNTOS.labioInferior[1] - 0.018)) * k;
  return y < arriba && y > abajo;
}

// ---------- el resto de la cara: cada zona tiene un esqueleto (puntos y tramos) en un mapa desenrollado de la cabeza
// (s = ángulo alrededor del eje × radio, y). Cada punto va a la zona cuyo esqueleto le queda más cerca, menos su grosor.
const RADIO = 0.45;
const angulo = (ax: number, z: number): number => Math.atan2(ax, z - EJE_Z);
const enMapa = (p: V3): [number, number] => [angulo(Math.abs(p[0]), p[2]) * RADIO, p[1]];
const mas = (p: V3, ds: number, dy: number): [number, number] => {
  const [s, y] = enMapa(p);
  return [s + ds, y + dy];
};

// El surco nasogeniano medido en la malla (la concavidad horizontal más marcada entre el ala y la comisura) y su final, junto a la comisura
const SURCO_NASOGENIANO: V3[] = [
  [0.078, 0.1, 0.453],
  [0.102, 0.06, 0.45],
  [0.124, 0.04, 0.437],
  [0.13, 0.02, 0.43],
  [0.145, -0.01, 0.412],
];

type Esqueleto = { zona: ZonaId; grosor: number; linea: [number, number][] };

const P = PUNTOS;
// El borde de la mandíbula en el mapa, un poco por encima (la zona es la franja de la cara que lo marca)
const LINEA_MANDIBULA: [number, number][] = BORDE_MANDIBULA_3D.map(([x, y, z]) => [
  angulo(x, z) * RADIO,
  y + 0.03,
]);

const ESQUELETOS: Esqueleto[] = [
  { zona: 'entrecejo', grosor: 0.02, linea: [mas(P.nasion, 0, 0.025), mas(P.glabela, 0, 0.03)] },
  {
    zona: 'cejas',
    grosor: 0.006,
    linea: [enMapa(P.cejaCabeza), enMapa(P.cejaPico), enMapa(P.cejaCola)],
  },
  { zona: 'frente', grosor: 0.06, linea: [mas(P.glabela, 0, 0.11), mas(P.trichion, 0, -0.06)] },
  { zona: 'frente', grosor: 0.06, linea: [mas(P.glabela, 0, 0.11), mas(P.cejaPico, 0, 0.12)] },
  // la sien: detrás de la cola de la ceja, encima del arco cigomático y delante de la oreja
  {
    zona: 'sienes',
    grosor: 0.05,
    linea: [mas(P.cejaCola, 0.08, 0.0), mas(P.cejaCola, 0.12, 0.09), mas(P.cejaCola, 0.22, 0.03)],
  },
  {
    zona: 'parpados',
    grosor: 0.008,
    linea: [
      mas(P.cantoInterno, 0.004, 0.004),
      mas(P.parpadoSuperior, 0, 0.018),
      mas(P.cantoExterno, -0.004, 0.012),
    ],
  },
  {
    zona: 'parpados',
    grosor: 0.004,
    linea: [
      mas(P.cantoInterno, 0.006, -0.006),
      mas(P.parpadoInferior, 0, 0.006),
      mas(P.cantoExterno, -0.006, -0.008),
    ],
  },
  // valle lagrimal y surco palpebromalar: una media luna justo bajo el párpado inferior
  {
    zona: 'ojeras',
    grosor: 0.004,
    linea: [
      mas(P.cantoInterno, 0.0, -0.035),
      mas(P.parpadoInferior, 0, -0.032),
      mas(P.cantoExterno, -0.03, -0.06),
    ],
  },
  {
    zona: 'patas-gallo',
    grosor: 0.012,
    linea: [mas(P.cantoExterno, 0.045, 0.03), mas(P.cantoExterno, 0.045, -0.045)],
  },
  { zona: 'pomulos', grosor: 0.035, linea: [mas(P.pomulo, -0.05, 0.05), mas(P.pomulo, 0.1, 0.06)] },
  // mejilla: de la parte de dentro (entre nariz y pómulo) a la de fuera (delante del masetero)
  {
    zona: 'mejillas',
    grosor: 0.03,
    linea: [mas(P.alar, 0.045, -0.01), mas(P.comisura, 0.09, 0.07), mas(P.comisura, 0.2, 0.02)],
  },
  { zona: 'surcos', grosor: 0.006, linea: SURCO_NASOGENIANO.map(enMapa) },
  {
    zona: 'peribucal',
    grosor: 0.01,
    linea: [mas(P.subnasale, 0, -0.025), mas(P.comisura, -0.03, 0.07)],
  },
  {
    zona: 'peribucal',
    grosor: 0.008,
    linea: [mas(P.surcoMentolabial, 0, 0.006), mas(P.comisura, -0.03, -0.045)],
  },
  {
    zona: 'marioneta',
    grosor: 0.008,
    linea: [mas(P.comisura, 0.017, -0.02), mas(P.comisura, 0.04, -0.11)],
  },
  {
    zona: 'menton',
    grosor: 0.05,
    linea: [mas(P.surcoMentolabial, 0, -0.06), mas(P.pogonion, 0, 0.015)],
  },
  { zona: 'mandibula', grosor: 0.015, linea: [...LINEA_MANDIBULA, mas(P.gonion, 0.03, 0.06)] },
  // el masetero: encima del ángulo de la mandíbula, por delante de la oreja
  {
    zona: 'maseteros',
    grosor: 0.035,
    linea: [mas(P.gonion, -0.02, 0.15), mas(P.gonion, -0.04, 0.065)],
  },
];

function distTramo(px: number, py: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}

function masCercana(s: number, y: number): ZonaId {
  let mejor: ZonaId = 'mejillas',
    dm = Infinity;
  for (const e of ESQUELETOS) {
    let d = Infinity;
    for (let i = 1; i < e.linea.length; i++)
      d = Math.min(d, distTramo(s, y, e.linea[i - 1], e.linea[i]));
    d -= e.grosor;
    if (d < dm) {
      dm = d;
      mejor = e.zona;
    }
  }
  return mejor;
}

/** La zona de un vértice (posición y normal en el marco canónico), o null si no es ninguna (globos oculares, base del cuello, nuca). */
export function zonaDe(
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
): ZonaId | null {
  void nx;
  void nz; // de la normal basta con saber si mira hacia abajo (la tapa del cuello y la papada)
  const ax = Math.abs(x); // simétrica: los dos lados son la misma zona
  // la tapa de abajo del cuello
  if (y < -0.55 && ny < -0.85) return null;
  if (enOreja(ax, y, z)) return 'orejas';
  if (enGlobo(ax, y, z)) return null;
  const a = angulo(ax, z),
    g = (a * 180) / Math.PI;
  if (y > tramo(PELO, g)) return 'cuero-cabelludo';
  if (bajoMandibula(y, z)) {
    // debajo de la mandíbula: la papada mira hacia abajo y queda por delante del ángulo del cuello
    if (z > PUNTOS.cervical[2] - 0.03 && ny < -0.25 && y > PUNTOS.cervical[1] - 0.05)
      return 'papada';
    return z > -0.21 ? 'cuello' : null;
  }
  // detrás de la oreja y la nuca, por debajo del pelo
  if (g > 112) return null;
  if (enNariz(ax, y, z)) return 'nariz';
  if (enLabios(ax, y, z)) return 'labios';
  return masCercana(a * RADIO, y);
}

/** Un punto sobre la superficie en el centro de cada zona (en las simétricas, el del lado +X), para el marcador. Es el vértice de la zona
 *  más hondo (lejos de su borde) y cerca de su centro; en las del medio, en el plano X = 0. */
export const ANCLA: Record<ZonaId, V3> = {
  'cuero-cabelludo': [0, 0.999, -0.099],
  frente: [0, 0.64, 0.466],
  sienes: [0.372, 0.442, 0.098],
  entrecejo: [0, 0.41, 0.472],
  cejas: [0.212, 0.433, 0.427],
  parpados: [0.17, 0.362, 0.395],
  'patas-gallo': [0.302, 0.339, 0.295],
  ojeras: [0.135, 0.268, 0.391],
  nariz: [0, 0.215, 0.545],
  pomulos: [0.318, 0.192, 0.288],
  mejillas: [0.236, 0.043, 0.354],
  surcos: [0.121, 0.034, 0.439],
  orejas: [0.445, 0.239, -0.2],
  peribucal: [0, 0.062, 0.5],
  labios: [0, -0.01, 0.484],
  marioneta: [0.146, -0.072, 0.389],
  menton: [0, -0.147, 0.449],
  maseteros: [0.355, 0.146, 0.073],
  mandibula: [0.246, -0.073, 0.244],
  papada: [0, -0.233, 0.251],
  cuello: [0, -0.5, 0.05],
};

/** Cómo presentar cada zona con una cámara de perspectiva de unos 30°: mira al ancla desde la normal media de la zona, a la distancia que
 *  la deja entera con algo de margen. Las laterales, en 3/4 (entre 25° y 65° hacia su lado); la papada desde abajo y el cuero cabelludo
 *  desde arriba. */
export const ENFOQUE: Record<ZonaId, { mira: V3; desde: V3 }> = {
  'cuero-cabelludo': { mira: [0, 0.999, -0.099], desde: [0, 2.943, 2.217] },
  frente: { mira: [0, 0.64, 0.466], desde: [0, 1.118, 2.224] },
  sienes: { mira: [0.372, 0.442, 0.098], desde: [1.55, 0.44, 0.648] },
  entrecejo: { mira: [0, 0.41, 0.472], desde: [0, 0.108, 1.736] },
  cejas: { mira: [0.212, 0.433, 0.427], desde: [1.032, 0.091, 1.376] },
  parpados: { mira: [0.17, 0.362, 0.395], desde: [0.7, 0.023, 1.532] },
  'patas-gallo': { mira: [0.302, 0.339, 0.295], desde: [1.305, 0.178, 1.105] },
  ojeras: { mira: [0.135, 0.268, 0.391], desde: [0.818, 0.573, 1.454] },
  nariz: { mira: [0, 0.215, 0.545], desde: [0, 0.373, 1.836] },
  pomulos: { mira: [0.318, 0.192, 0.288], desde: [1.388, 0.175, 1.026] },
  mejillas: { mira: [0.236, 0.043, 0.354], desde: [1.174, -0.227, 1.214] },
  surcos: { mira: [0.121, 0.034, 0.439], desde: [0.804, -0.091, 1.538] },
  orejas: { mira: [0.445, 0.239, -0.2], desde: [1.594, -0.05, 0.335] },
  peribucal: { mira: [0, 0.062, 0.5], desde: [0, -0.133, 1.785] },
  labios: { mira: [0, -0.01, 0.484], desde: [0, -0.375, 1.732] },
  marioneta: { mira: [0.146, -0.072, 0.389], desde: [0.962, -0.486, 1.313] },
  menton: { mira: [0, -0.147, 0.449], desde: [0, -0.54, 1.688] },
  maseteros: { mira: [0.355, 0.146, 0.073], desde: [1.515, -0.079, 0.614] },
  mandibula: { mira: [0.246, -0.073, 0.244], desde: [1.819, -0.704, 0.977] },
  papada: { mira: [0, -0.233, 0.251], desde: [0, -1.229, 1.086] },
  cuello: { mira: [0, -0.5, 0.05], desde: [0, -0.748, 2.892] },
};
