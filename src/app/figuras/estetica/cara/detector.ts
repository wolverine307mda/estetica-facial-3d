import type { FaceLandmarker, FaceLandmarkerResult } from '@mediapipe/tasks-vision';

// Los puntos de la cara con MediaPipe Face Landmarker: corre en el navegador (WebAssembly + WebGL); las imágenes no salen del dispositivo.
// El motor (.wasm) se sirve con la app (angular.json lo copia de node_modules a mediapipe/) y el modelo se baja de Google la primera vez.
export const MODELO_PUNTOS =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

/** los puntos de la cara; detrás vienen los 10 de los iris */
export const PUNTOS_CARA = 468;

/** lo que se ve de una cara en una imagen */
export interface Deteccion {
  /** los puntos en píxeles (x, y seguidos): 468 de la cara y, detrás, 10 de los iris */
  uv: Float32Array;
  /** su profundidad estimada en píxeles (negativa = más cerca) */
  z: Float32Array;
  ancho: number;
  alto: number;
  /** giro aproximado de la cabeza en grados (+ = la cara mira hacia la derecha de la imagen sin espejo, que es la izquierda de la persona) y cabeceo (+ = barbilla arriba) */
  giro: number;
  cabeceo: number;
}

export interface Detector {
  /** una imagen; en modo vídeo, t (ms) tiene que crecer de una llamada a otra */
  detectar(img: TexImageSource, ancho: number, alto: number, t?: number): Deteccion | null;
  cerrar(): void;
}

/** «foto» para imágenes sueltas; «video» para la cámara o un vídeo (sigue la cara de un fotograma al siguiente, más rápido y estable) */
export async function crearDetector(
  modo: 'foto' | 'video',
  soloProcesador = false,
): Promise<Detector> {
  const mp = await import('@mediapipe/tasks-vision');
  const archivos = await mp.FilesetResolver.forVisionTasks(new URL('mediapipe', document.baseURI).href);
  const opciones = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: MODELO_PUNTOS, delegate },
    runningMode: modo === 'foto' ? ('IMAGE' as const) : ('VIDEO' as const),
    numFaces: 1,
    outputFacialTransformationMatrixes: true,
  });
  // en la tarjeta gráfica si se puede; si no (sin WebGL2), en el procesador
  const fl: FaceLandmarker = await mp.FaceLandmarker.createFromOptions(
    archivos,
    opciones(soloProcesador ? 'CPU' : 'GPU'),
  ).catch(() => mp.FaceLandmarker.createFromOptions(archivos, opciones('CPU')));
  let ultimo = -1;
  return {
    detectar(img, ancho, alto, t) {
      let r: FaceLandmarkerResult;
      if (modo === 'foto') r = fl.detect(img as never);
      else {
        ultimo = Math.max(t ?? performance.now(), ultimo + 1);
        r = fl.detectForVideo(img as never, ultimo);
      }
      return convertir(r, ancho, alto);
    },
    cerrar() {
      fl.close();
    },
  };
}

function convertir(r: FaceLandmarkerResult, ancho: number, alto: number): Deteccion | null {
  const p = r.faceLandmarks[0];
  if (!p || p.length < PUNTOS_CARA) return null;
  const uv = new Float32Array(p.length * 2);
  const z = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) {
    uv[i * 2] = p[i].x * ancho;
    uv[i * 2 + 1] = p[i].y * alto;
    z[i] = p[i].z * ancho;
  }
  // la matriz de la cara (por columnas): su tercera columna es hacia dónde mira la cara, en el marco de la cámara
  const m = r.facialTransformationMatrixes?.[0]?.data;
  const giro = m ? (Math.atan2(m[8], m[10]) * 180) / Math.PI : 0;
  const cabeceo = m ? (Math.asin(Math.max(-1, Math.min(1, m[9]))) * 180) / Math.PI : 0;
  return { uv, z, ancho, alto, giro, cabeceo };
}

/** La misma cara en la misma imagen a otro tamaño. */
export function escalar(d: Deteccion, ancho: number, alto: number): Deteccion {
  const k = ancho / d.ancho;
  return { ...d, ancho, alto, uv: d.uv.map((x) => x * k), z: d.z.map((x) => x * k) };
}

/** Cuánto están abiertos los ojos (alto entre ancho, medidos en 3D para que girar la cara no cuente), el que más. */
export function apertura(d: Deteccion): number {
  const largo = (a: number, b: number): number =>
    Math.hypot(d.uv[a * 2] - d.uv[b * 2], d.uv[a * 2 + 1] - d.uv[b * 2 + 1], d.z[a] - d.z[b]);
  return Math.max(largo(159, 145) / largo(33, 133), largo(386, 374) / largo(263, 362));
}

/** Cuánto detalle hay en los ojos y la nariz (varianza del laplaciano en grises), de 0 a 1 aprox.: las fotos movidas o desenfocadas, abajo. */
export function nitidez(img: CanvasImageSource, d: Deteccion): number {
  return medirCara(img, d).nitidez;
}

/**
 * La nitidez (como nitidez()) y la luz: lo claro que es lo más claro de ojos y nariz (el 5 % más claro, que es el blanco de los ojos y los
 * brillos). Lo más claro y no la media: una piel oscura con buena luz da una media baja, pero el blanco de los ojos sigue siendo blanco.
 */
export function medirCara(img: CanvasImageSource, d: Deteccion): { nitidez: number; luz: number } {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  // las comisuras de los ojos, las cejas y la punta de la nariz
  for (const i of [33, 133, 362, 263, 105, 334, 4]) {
    x0 = Math.min(x0, d.uv[i * 2]);
    x1 = Math.max(x1, d.uv[i * 2]);
    y0 = Math.min(y0, d.uv[i * 2 + 1]);
    y1 = Math.max(y1, d.uv[i * 2 + 1]);
  }
  const L = 224;
  lienzoNitidez ??= document.createElement('canvas');
  lienzoNitidez.width = lienzoNitidez.height = L;
  const g = lienzoNitidez.getContext('2d', { willReadFrequently: true });
  const lado = Math.max(x1 - x0, y1 - y0);
  if (!g || !(lado > 4)) return { nitidez: 0, luz: 0 };
  g.drawImage(img, (x0 + x1 - lado) / 2, (y0 + y1 - lado) / 2, lado, lado, 0, 0, L, L);
  const px = g.getImageData(0, 0, L, L).data;
  const gris = new Float32Array(L * L);
  const histo = new Uint32Array(64);
  for (let i = 0; i < L * L; i++) {
    gris[i] = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) / 255;
    histo[Math.min(63, Math.floor(gris[i] * 64))]++;
  }
  let luz = 0;
  for (let k = 63, cuenta = 0; k >= 0; k--)
    if ((cuenta += histo[k]) >= 0.05 * L * L) {
      luz = (k + 0.5) / 64;
      break;
    }
  let s = 0,
    s2 = 0,
    n = 0;
  for (let y = 1; y < L - 1; y++)
    for (let x = 1; x < L - 1; x++) {
      const i = y * L + x;
      const lap = 4 * gris[i] - gris[i - 1] - gris[i + 1] - gris[i - L] - gris[i + L];
      s += lap;
      s2 += lap * lap;
      n++;
    }
  const varianza = s2 / n - (s / n) ** 2;
  return { nitidez: Math.min(1, Math.sqrt(varianza) * 12), luz };
}
let lienzoNitidez: HTMLCanvasElement | null = null;
