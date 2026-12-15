import type { FaceLandmarker, FaceLandmarkerResult } from '@mediapipe/tasks-vision';
import { PUNTOS_CARA } from './reconstruir';

// Los puntos de la cara con MediaPipe Face Landmarker: corre en el navegador (WebAssembly + WebGL); las imágenes no salen del dispositivo.
// El motor (.wasm) se sirve con la app (angular.json lo copia de node_modules a mediapipe/) y el modelo se baja de Google la primera vez.
export const MODELO_PUNTOS =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

/** lo que se ve de una cara en una imagen */
export interface Deteccion {
  /** 468 puntos en píxeles (x, y seguidos) */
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
export async function crearDetector(modo: 'foto' | 'video', soloProcesador = false): Promise<Detector> {
  const mp = await import('@mediapipe/tasks-vision');
  const archivos = await mp.FilesetResolver.forVisionTasks(new URL('mediapipe', document.baseURI).href);
  const opciones = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: MODELO_PUNTOS, delegate },
    runningMode: modo === 'foto' ? ('IMAGE' as const) : ('VIDEO' as const),
    numFaces: 1,
    outputFacialTransformationMatrixes: true,
  });
  // en la tarjeta gráfica si se puede; si no (sin WebGL2), en el procesador
  const fl: FaceLandmarker = await mp.FaceLandmarker.createFromOptions(archivos, opciones(soloProcesador ? 'CPU' : 'GPU')).catch(() =>
    mp.FaceLandmarker.createFromOptions(archivos, opciones('CPU')),
  );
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
  const uv = new Float32Array(PUNTOS_CARA * 2);
  const z = new Float32Array(PUNTOS_CARA);
  for (let i = 0; i < PUNTOS_CARA; i++) {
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

/** Cuánto detalle hay en la cara (varianza del laplaciano sobre un recorte pequeño en grises), de 0 a 1 aprox.: las fotos movidas, abajo. */
export function nitidez(img: CanvasImageSource, d: Deteccion): number {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < PUNTOS_CARA; i++) {
    x0 = Math.min(x0, d.uv[i * 2]);
    x1 = Math.max(x1, d.uv[i * 2]);
    y0 = Math.min(y0, d.uv[i * 2 + 1]);
    y1 = Math.max(y1, d.uv[i * 2 + 1]);
  }
  const L = 96;
  const c = document.createElement('canvas');
  c.width = c.height = L;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g || x1 <= x0) return 0;
  g.drawImage(img, x0, y0, x1 - x0, y1 - y0, 0, 0, L, L);
  const px = g.getImageData(0, 0, L, L).data;
  const gris = new Float32Array(L * L);
  for (let i = 0; i < L * L; i++) gris[i] = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) / 255;
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < L - 1; y++)
    for (let x = 1; x < L - 1; x++) {
      const i = y * L + x;
      const lap = 4 * gris[i] - gris[i - 1] - gris[i + 1] - gris[i - L] - gris[i + L];
      s += lap;
      s2 += lap * lap;
      n++;
    }
  const varianza = s2 / n - (s / n) ** 2;
  return Math.min(1, Math.sqrt(varianza) * 8);
}
