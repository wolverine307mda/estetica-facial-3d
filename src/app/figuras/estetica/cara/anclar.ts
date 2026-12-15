import type * as THREE from 'three';
import { semejanza, type V3 } from './algebra';
import type { Deteccion, Detector } from './detector';
import { confianzaDe, type AnclasCabeza, type Captura } from './modelo';
import { PUNTOS_CARA, reconstruir } from './reconstruir';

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
  let frontal: Deteccion | null = null;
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
    if (!v.giro && !v.cabeceo) frontal = det;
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
  // la cabeza es simétrica: cada punto se promedia con el reflejo de su pareja (la del otro lado en la vista de frente)
  if (!frontal) throw new Error('La vista de frente no tiene cara');
  const pares = parejas(frontal);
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
  destino.dispose();
  [mat, matPos, matNor].forEach((m) => m.dispose());
  renderer.dispose();
  renderer.forceContextLoss();
  return { anclas: [...suma], xCabeza, triangulos };
}

/** la pareja de cada punto al otro lado de la cara (o él mismo, en la línea media), con la vista de frente de una cabeza simétrica */
function parejas(d: Deteccion): Int32Array {
  const cx = (d.uv[168 * 2] + d.uv[152 * 2]) / 2; // entre los ojos y la barbilla: el eje de la cara
  const p = new Int32Array(PUNTOS_CARA);
  for (let i = 0; i < PUNTOS_CARA; i++) {
    const x = 2 * cx - d.uv[i * 2];
    const y = d.uv[i * 2 + 1];
    let min = Infinity;
    for (let j = 0; j < PUNTOS_CARA; j++) {
      const e = Math.hypot(d.uv[j * 2] - x, d.uv[j * 2 + 1] - y);
      if (e < min) {
        min = e;
        p[i] = j;
      }
    }
  }
  return p;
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
