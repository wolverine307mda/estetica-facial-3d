import type * as THREE from 'three';
import { semejanza, type V3 } from './algebra';
import type { Detector } from './detector';
import { confianzaDe, type AnclasCabeza, type Captura } from './modelo';
import { normales, PUNTOS_CARA, reconstruir } from './reconstruir';

// Se usa una vez por modelo de cabeza (y otra vez si se cambia): dónde caen los 468 puntos de MediaPipe sobre nuestra cabeza.
// Se pinta la cabeza desde varios ángulos, MediaPipe busca la cara en cada imagen y, para cada punto, se mira qué hay en ese píxel con
// una pasada que pinta la posición 3D en vez del color. El punto se queda con lo que dicen las vistas que lo ven más de frente.
// Además se reconstruye la cabeza con el mismo método que la del paciente (xCabeza): así lo que ese método deforma (la profundidad, sobre
// todo) se cancela al restar. El resultado se guarda en anclas-cabeza.ts.

type Tres = typeof import('three');

export async function anclarCabeza(
  T: Tres,
  geo: THREE.BufferGeometry,
  detector: Detector,
  aristas: { start: number; end: number }[],
  progreso?: (texto: string) => void,
): Promise<AnclasCabeza> {
  const L = 768;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = L;
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(L, L, false);
  renderer.outputColorSpace = T.SRGBColorSpace;
  const escena = new T.Scene();
  escena.background = new T.Color(0x9aa0a6);
  const mat = new T.MeshStandardMaterial({ color: 0xe0d6cc, roughness: 0.6 });
  const cabeza = new T.Mesh<THREE.BufferGeometry, THREE.Material>(geo, mat);
  escena.add(cabeza, new T.HemisphereLight(0xffffff, 0x404040, 1.3));
  const luz = new T.DirectionalLight(0xffffff, 1.6);
  escena.add(luz);
  // la pasada de posición (y de normal) en un búfer de flotantes
  const destino = new T.WebGLRenderTarget(L, L, { type: T.FloatType, format: T.RGBAFormat });
  const matPos = new T.ShaderMaterial({
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec3 vP; void main(){ gl_FragColor = vec4(vP, 1.0); }',
  });
  const matNor = new T.ShaderMaterial({
    vertexShader: 'varying vec3 vN; void main(){ vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec3 vN; void main(){ gl_FragColor = vec4(normalize(vN), 1.0); }',
  });
  const camara = new T.PerspectiveCamera(36, 1, 0.1, 20);
  const leer = (m: THREE.Material): Float32Array => {
    cabeza.material = m;
    const fondo = escena.background;
    escena.background = null;
    renderer.setRenderTarget(destino);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(escena, camara);
    const px = new Float32Array(L * L * 4);
    renderer.readRenderTargetPixels(destino, 0, 0, L, L, px);
    renderer.setRenderTarget(null);
    escena.background = fondo;
    cabeza.material = mat;
    return px;
  };

  const vistas: { giro: number; cabeceo: number }[] = [];
  for (const giro of [-60, -45, -30, -15, 0, 15, 30, 45, 60]) vistas.push({ giro, cabeceo: 0 });
  for (const giro of [-25, 0, 25]) vistas.push({ giro, cabeceo: 14 }, { giro, cabeceo: -12 });

  const suma = new Float64Array(PUNTOS_CARA * 3);
  const sumaN = new Float64Array(PUNTOS_CARA * 3);
  const mejor = new Float64Array(PUNTOS_CARA);
  const hits: { p: V3; n: V3; mira: number }[][] = Array.from({ length: PUNTOS_CARA }, () => []);
  const capturas: Captura[] = [];
  const centro = new T.Vector3(0, 0.15, 0.1);
  const diag: unknown[] = [];
  (window as unknown as { anclasDiag?: unknown }).anclasDiag = diag;
  for (const [k, v] of vistas.entries()) {
    progreso?.(`Vista ${k + 1} de ${vistas.length}`);
    const g = (v.giro * Math.PI) / 180;
    const c = (v.cabeceo * Math.PI) / 180;
    const d = 3.4;
    camara.position.set(Math.sin(g) * Math.cos(c) * d, centro.y + Math.sin(c) * d, Math.cos(g) * Math.cos(c) * d);
    camara.lookAt(centro);
    camara.updateMatrixWorld();
    luz.position.copy(camara.position).add(new T.Vector3(-1, 2, 0));
    renderer.render(escena, camara);
    const det = detector.detectar(canvas, L, L);
    diag.push({ ...v, cara: !!det, giroMp: det ? Math.round(det.giro) : null });
    if (!det) continue;
    capturas.push({ uv: det.uv, z: det.z, ancho: L, alto: L, nitidez: 1 });
    const pos = leer(matPos);
    const nor = leer(matNor);
    const haciaCam = new T.Vector3();
    for (let i = 0; i < PUNTOS_CARA; i++) {
      const x = Math.round(det.uv[i * 2]);
      const y = L - 1 - Math.round(det.uv[i * 2 + 1]); // el búfer se lee de abajo arriba
      if (x < 0 || y < 0 || x >= L || y >= L) continue;
      const o = (y * L + x) * 4;
      if (pos[o + 3] < 0.5) continue; // fondo
      const p: V3 = [pos[o], pos[o + 1], pos[o + 2]];
      const n: V3 = [nor[o], nor[o + 1], nor[o + 2]];
      haciaCam.copy(camara.position).sub(new T.Vector3(...p)).normalize();
      const mira = n[0] * haciaCam.x + n[1] * haciaCam.y + n[2] * haciaCam.z;
      if (mira > 0.15) hits[i].push({ p, n, mira });
    }
    await new Promise((r) => setTimeout(r));
  }
  // cada punto: la media de lo que dicen las vistas que lo ven casi tan de frente como la mejor
  for (let i = 0; i < PUNTOS_CARA; i++) {
    const h = hits[i];
    if (!h.length) throw new Error(`El punto ${i} no se ve en ninguna vista`);
    const max = Math.max(...h.map((x) => x.mira));
    let w = 0;
    for (const x of h) {
      if (x.mira < max * 0.85) continue;
      const p = x.mira ** 4;
      w += p;
      for (let k = 0; k < 3; k++) {
        suma[i * 3 + k] += p * x.p[k];
        sumaN[i * 3 + k] += p * x.n[k];
      }
    }
    for (let k = 0; k < 3; k++) suma[i * 3 + k] /= w;
    mejor[i] = max;
  }
  // los triángulos de MediaPipe: tríos de puntos unidos dos a dos, girados para que su normal salga de la cara
  const vecinos = Array.from({ length: PUNTOS_CARA }, () => new Set<number>());
  for (const a of aristas)
    if (a.start < PUNTOS_CARA && a.end < PUNTOS_CARA) {
      vecinos[a.start].add(a.end);
      vecinos[a.end].add(a.start);
    }
  const triangulos: number[] = [];
  for (let a = 0; a < PUNTOS_CARA; a++)
    for (const b of vecinos[a])
      if (b > a)
        for (const c of vecinos[b])
          if (c > b && vecinos[a].has(c)) {
            const P = (i: number): V3 => [suma[i * 3], suma[i * 3 + 1], suma[i * 3 + 2]];
            const [pa, pb, pc] = [P(a), P(b), P(c)];
            const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
            const v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
            const nx = u[1] * v[2] - u[2] * v[1];
            const ny = u[2] * v[0] - u[0] * v[2];
            const nz = u[0] * v[1] - u[1] * v[0];
            const m = [a, b, c].reduce((s, i) => [s[0] + sumaN[i * 3], s[1] + sumaN[i * 3 + 1], s[2] + sumaN[i * 3 + 2]], [0, 0, 0]);
            if (nx * m[0] + ny * m[1] + nz * m[2] >= 0) triangulos.push(a, b, c);
            else triangulos.push(a, c, b);
          }
  progreso?.('Reconstruyendo la cabeza con el mismo método');
  // la cabeza es simétrica: cada punto se promedia con el reflejo de su pareja
  const pares = parejas(triangulos);
  simetrizar(suma, pares);
  // dos pasadas: la primera dice qué puntos son poco fiables (los de la silueta), la segunda ya los pesa poco
  let xCabeza: number[] = [];
  let confianza: Float64Array | undefined;
  for (let pasada = 0; pasada < 2; pasada++) {
    const rec = reconstruir(capturas, triangulos, { confianza });
    diag.push({ error: rec.error, descartadas: rec.camaras.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0) });
    const S = semejanza(rec.X, suma, confianza);
    xCabeza = new Array<number>(PUNTOS_CARA * 3);
    for (let i = 0; i < PUNTOS_CARA; i++) {
      const x = rec.X[i * 3], y = rec.X[i * 3 + 1], z = rec.X[i * 3 + 2];
      const r = [S.R[0] * x + S.R[1] * y + S.R[2] * z, S.R[3] * x + S.R[4] * y + S.R[5] * z, S.R[6] * x + S.R[7] * y + S.R[8] * z];
      for (let k = 0; k < 3; k++) xCabeza[i * 3 + k] = S.s * r[k] + S.t[k];
    }
    simetrizar(xCabeza, pares);
    confianza = confianzaDe({ anclas: suma, xCabeza, triangulos });
  }
  const suelta = (b: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Float32Array =>
    Float32Array.from({ length: b.count * 3 }, (_, i) => b.getComponent(Math.floor(i / 3), i % 3));
  pegar(suma, xCabeza, normales(xCabeza, triangulos), suelta(geo.attributes['position']), suelta(geo.attributes['normal']));
  simetrizar(suma, pares);
  destino.dispose();
  [mat, matPos, matNor].forEach((m) => m.dispose());
  renderer.dispose();
  renderer.forceContextLoss();
  return { anclas: [...suma], xCabeza, triangulos };
}

/** los puntos de la línea media de la cara, de la frente a la barbilla: son su propio reflejo */
const LINEA_MEDIA = [10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 164, 0, 11, 12, 13, 14, 15, 16, 17, 18, 200, 199, 175, 152];

/**
 * La pareja de cada punto al otro lado de la cara, por cómo están unidos: se parte de la línea media y se avanza triángulo a triángulo por
 * los dos lados a la vez. (Por cercanía en la foto de frente no vale: allí los de la mandíbula se tapan unos a otros y se cruzaban las
 * parejas.)
 */
export function parejas(triangulos: ArrayLike<number>): Int32Array {
  const p = new Int32Array(PUNTOS_CARA).fill(-1);
  for (const i of LINEA_MEDIA) p[i] = i;
  // el tercer punto de los triángulos de cada arista
  const tercero = new Map<number, number[]>();
  const clave = (a: number, b: number): number => Math.min(a, b) * 1000 + Math.max(a, b);
  for (let t = 0; t < triangulos.length; t += 3)
    for (const [a, b, c] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) {
      const k = clave(triangulos[t + a], triangulos[t + b]);
      tercero.set(k, [...(tercero.get(k) ?? []), triangulos[t + c]]);
    }
  const cola: [number, number][] = [];
  const unir = (a: number, b: number): void => {
    if (p[a] >= 0 || p[b] >= 0) return;
    p[a] = b;
    p[b] = a;
  };
  for (const [k, l] of tercero) {
    const a = Math.floor(k / 1000), b = k % 1000;
    if (p[a] === a && p[b] === b && l.length === 2) {
      unir(l[0], l[1]);
      cola.push([a, l[0]], [b, l[0]]);
    }
  }
  const vistas = new Set<number>();
  for (let q = 0; q < cola.length; q++) {
    const [a, b] = cola[q];
    if (vistas.has(clave(a, b))) continue;
    vistas.add(clave(a, b));
    const l = tercero.get(clave(a, b)) ?? [];
    const r = tercero.get(clave(p[a], p[b])) ?? [];
    // lo que falta a cada lado de la arista, si no hay duda de cuál es
    const libresL = l.filter((c) => p[c] < 0);
    const libresR = r.filter((c) => p[c] < 0);
    if (libresL.length === 1 && libresR.length === 1) unir(libresL[0], libresR[0]);
    for (const c of l) if (p[c] >= 0) cola.push([a, c], [b, c]);
  }
  for (let i = 0; i < PUNTOS_CARA; i++) if (p[i] < 0) p[i] = i;
  return p;
}

/** lo que puede separarse el ancla de lo reconstruido para darla por buena (unidades de la cabeza, ≈ 2 mm) */
const PEGADA = 0.012;

/**
 * El píxel que le toca a un punto engaña donde la cara se tapa a sí misma: los de los lados caen en el fondo o en el cuello, y los de las
 * aletas de la nariz, en el dorso (o la media de varias vistas, por dentro de la piel). La reconstrucción, en cambio, los deja pegados a su
 * sitio: su ancla es el vértice más cercano que mire hacia el mismo lado. Con las aletas mal puestas, ensanchar la nariz no hacía nada.
 */
export function pegar(anclas: Float64Array, xCabeza: ArrayLike<number>, nX: ArrayLike<number>, pos: ArrayLike<number>, nor: ArrayLike<number>): void {
  for (let i = 0; i < PUNTOS_CARA; i++) {
    const [x, y, z] = [xCabeza[i * 3], xCabeza[i * 3 + 1], xCabeza[i * 3 + 2]];
    if (Math.hypot(anclas[i * 3] - x, anclas[i * 3 + 1] - y, anclas[i * 3 + 2] - z) < PEGADA) continue;
    let min = Infinity;
    let mejor = 0;
    for (let j = 0; j < pos.length; j += 3) {
      const mira = nor[j] * nX[i * 3] + nor[j + 1] * nX[i * 3 + 1] + nor[j + 2] * nX[i * 3 + 2];
      const d = Math.hypot(pos[j] - x, pos[j + 1] - y, pos[j + 2] - z) + 0.02 * (1 - mira);
      if (d < min) {
        min = d;
        mejor = j;
      }
    }
    for (let k = 0; k < 3; k++) anclas[i * 3 + k] = pos[mejor + k];
  }
}

/** cada punto, la media de él y el reflejo (x → −x) de su pareja, si la pareja es mutua */
function simetrizar(X: { [i: number]: number; length: number }, pares: Int32Array): void {
  const c = Array.from(X as ArrayLike<number>);
  for (let i = 0; i < PUNTOS_CARA; i++) {
    const j = pares[i];
    if (pares[j] !== i) continue;
    X[i * 3] = (c[i * 3] - c[j * 3]) / 2;
    X[i * 3 + 1] = (c[i * 3 + 1] + c[j * 3 + 1]) / 2;
    X[i * 3 + 2] = (c[i * 3 + 2] + c[j * 3 + 2]) / 2;
  }
}

/** el archivo anclas-cabeza.ts con los números (4 decimales bastan: una décima de milímetro) */
export function archivoAnclas(a: AnclasCabeza, modelo: string): string {
  const num = (xs: ArrayLike<number>): string => Array.from(xs, (x) => +(+x).toFixed(4)).join(',');
  return `import type { AnclasCabeza } from './modelo';

// Generado con anclar.ts (ruta #/anclar de la demo) a partir de ${modelo}: no se edita a mano.
// anclas: dónde caen los 468 puntos de MediaPipe en la cabeza · xCabeza: la cabeza reconstruida con el método del paciente ·
// triangulos: la malla de MediaPipe, mirando hacia fuera.
export const ANCLAS_CABEZA: AnclasCabeza = {
  anclas: [${num(a.anclas)}],
  xCabeza: [${num(a.xCabeza)}],
  triangulos: [${Array.from(a.triangulos).join(',')}],
};
`;
}
