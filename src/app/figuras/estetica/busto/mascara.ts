import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import { caja } from './registro';

// Qué es cada cosa en la foto: pelo, piel, ropa o fondo. Lo dice una red pequeña de MediaPipe (256 × 256) que corre en el propio navegador; como
// sus bordes son gruesos, se afinan con la foto (filtro guiado: el borde del recorte se pega al borde de verdad de la imagen).

export interface Mascaras {
  ancho: number;
  alto: number;
  /** 0–255 cada una, del tamaño de la foto: cabeza y cuello (piel, pelo, orejas), solo pelo, y ropa */
  persona: Uint8Array;
  pelo: Uint8Array;
  ropa: Uint8Array;
}

/** La zona cuadrada que se mira, en píxeles de la foto. */
export interface Caja {
  x: number;
  y: number;
  lado: number;
}

/** La caja de la cabeza entera (con pelo y cuello) a partir de los puntos de la cara. */
export function cajaCabeza(uv: ArrayLike<number>, ancho: number, alto: number): Caja {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < 468; i++) {
    x0 = Math.min(x0, uv[i * 2]);
    x1 = Math.max(x1, uv[i * 2]);
    y0 = Math.min(y0, uv[i * 2 + 1]);
    y1 = Math.max(y1, uv[i * 2 + 1]);
  }
  // los puntos van de la frente a la barbilla: la cabeza con pelo y cuello mide algo más del doble
  const h = Math.max(y1 - y0, (x1 - x0) * 1.15);
  const lado = Math.min(h * 2.3, Math.max(ancho, alto));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - 0.06 * h;
  return { x: cx - lado / 2, y: cy - lado / 2, lado };
}

/** el «selfie_multiclass» de MediaPipe (256 × 256, float32, Apache 2.0); .bin porque el servidor no sirve extensiones que no conoce */
export const MODELO_RECORTE =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite';

export async function crearRecortador(): Promise<ImageSegmenter> {
  const mp = await import('@mediapipe/tasks-vision');
  const archivos = await mp.FilesetResolver.forVisionTasks(new URL('mediapipe', document.baseURI).href);
  // en el procesador: son unas pocas fotos y así da lo mismo en todos los equipos
  return mp.ImageSegmenter.createFromOptions(archivos, {
    baseOptions: { modelAssetPath: MODELO_RECORTE, delegate: 'CPU' },
    runningMode: 'IMAGE',
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
}

const CLASES = { fondo: 0, pelo: 1, cuerpo: 2, cara: 3, ropa: 4, otros: 5 };

/** Segmenta la cabeza de una foto. */
export function segmentar(red: ImageSegmenter, foto: CanvasImageSource, ancho: number, alto: number, caja: Caja): Mascaras {
  const L = 512; // a la red le llega el recorte; ella lo lleva a 256
  const lienzo = document.createElement('canvas');
  lienzo.width = lienzo.height = L;
  const g = lienzo.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#808080';
  g.fillRect(0, 0, L, L);
  g.drawImage(foto, (-caja.x * L) / caja.lado, (-caja.y * L) / caja.lado, (ancho * L) / caja.lado, (alto * L) / caja.lado);
  const r = red.segment(lienzo);
  const masc = r.confidenceMasks ?? [];
  const de = (c: number): Float32Array => Float32Array.from(masc[c].getAsFloat32Array());
  const w = masc[0].width, h = masc[0].height;
  const pelo = de(CLASES.pelo), cuerpo = de(CLASES.cuerpo), cara = de(CLASES.cara), ropa = de(CLASES.ropa), otros = de(CLASES.otros);
  r.close();
  const persona = new Float32Array(w * h);
  for (let i = 0; i < persona.length; i++) persona[i] = Math.min(1, pelo[i] + cuerpo[i] + cara[i]);
  void otros;
  // la foto en gris, del tamaño de las máscaras, de guía
  const d = g.getImageData(0, 0, L, L).data;
  const guia = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (Math.min(L - 1, Math.round(((y + 0.5) * L) / h - 0.5)) * L + Math.min(L - 1, Math.round(((x + 0.5) * L) / w - 0.5))) * 4;
      guia[y * w + x] = (0.3 * d[o] + 0.55 * d[o + 1] + 0.15 * d[o + 2]) / 255;
    }
  const radio = Math.max(2, Math.round(w / 64));
  const salida = (m: Float32Array): Uint8Array => ampliar(guiado(guia, m, w, h, radio, 4e-4), w, h, ancho, alto, caja);
  return { ancho, alto, persona: salida(persona), pelo: salida(pelo), ropa: salida(ropa) };
}

/** Filtro guiado (He y otros, 2010): la salida sigue los bordes de la guía y conserva los valores de la entrada. */
export function guiado(guia: Float32Array, p: Float32Array, W: number, H: number, r: number, eps: number): Float32Array {
  const n = W * H;
  const t = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    t[i * 4] = guia[i];
    t[i * 4 + 1] = p[i];
    t[i * 4 + 2] = guia[i] * p[i];
    t[i * 4 + 3] = guia[i] * guia[i];
  }
  caja(t, W, H, 4, r, 1);
  const ab = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const mg = t[i * 4], mp = t[i * 4 + 1];
    const a = (t[i * 4 + 2] - mg * mp) / (t[i * 4 + 3] - mg * mg + eps);
    ab[i * 2] = a;
    ab[i * 2 + 1] = mp - a * mg;
  }
  caja(ab, W, H, 2, r, 1);
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) s[i] = Math.max(0, Math.min(1, ab[i * 2] * guia[i] + ab[i * 2 + 1]));
  return s;
}

/** Lleva la máscara del recorte al tamaño de la foto entera (fuera del recorte, 0). */
function ampliar(m: Float32Array, w: number, h: number, ancho: number, alto: number, caja: Caja): Uint8Array {
  const s = new Uint8Array(ancho * alto);
  const kx = w / caja.lado, ky = h / caja.lado;
  for (let y = Math.max(0, Math.floor(caja.y)); y < Math.min(alto, caja.y + caja.lado); y++) {
    const v = (y + 0.5 - caja.y) * ky - 0.5;
    const y0 = Math.max(0, Math.min(h - 2, Math.floor(v))), fy = Math.max(0, Math.min(1, v - y0));
    for (let x = Math.max(0, Math.floor(caja.x)); x < Math.min(ancho, caja.x + caja.lado); x++) {
      const u = (x + 0.5 - caja.x) * kx - 0.5;
      const x0 = Math.max(0, Math.min(w - 2, Math.floor(u))), fx = Math.max(0, Math.min(1, u - x0));
      const o = y0 * w + x0;
      s[y * ancho + x] = 255 * ((1 - fy) * ((1 - fx) * m[o] + fx * m[o + 1]) + fy * ((1 - fx) * m[o + w] + fx * m[o + w + 1]));
    }
  }
  return s;
}

/**
 * Solo el trozo conectado con la cara: en el fondo puede haber otra gente. Se rellena desde unos puntos que son cara seguro y se borra lo demás.
 */
export function soloEsta(m: Uint8Array, ancho: number, alto: number, semillas: ArrayLike<number>): void {
  const k = Math.max(1, Math.floor(Math.max(ancho, alto) / 400));
  const w = Math.ceil(ancho / k), h = Math.ceil(alto / k);
  const dentro = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) dentro[y * w + x] = m[Math.min(alto - 1, y * k) * ancho + Math.min(ancho - 1, x * k)] > 100 ? 1 : 0;
  const pila: number[] = [];
  for (let i = 0; i + 1 < semillas.length; i += 2) {
    const x = Math.floor(semillas[i] / k), y = Math.floor(semillas[i + 1] / k);
    if (x >= 0 && y >= 0 && x < w && y < h && dentro[y * w + x] === 1) {
      dentro[y * w + x] = 2;
      pila.push(y * w + x);
    }
  }
  while (pila.length) {
    const o = pila.pop()!;
    const x = o % w;
    for (const q of [x > 0 ? o - 1 : -1, x < w - 1 ? o + 1 : -1, o - w, o + w])
      if (q >= 0 && q < dentro.length && dentro[q] === 1) {
        dentro[q] = 2;
        pila.push(q);
      }
  }
  // se deja un margen para no comerse el borde suave
  for (let y = 0; y < alto; y++)
    for (let x = 0; x < ancho; x++) {
      const a = Math.floor(x / k), b = Math.floor(y / k);
      let cerca = false;
      for (let j = -2; j <= 2 && !cerca; j++) for (let i = -2; i <= 2; i++) {
        const p = a + i, q = b + j;
        if (p >= 0 && q >= 0 && p < w && q < h && dentro[q * w + p] === 2) {
          cerca = true;
          break;
        }
      }
      if (!cerca) m[y * ancho + x] = 0;
    }
}
