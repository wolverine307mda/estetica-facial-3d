import type { Coleccion } from './coleccion';
import { calidad } from '../busto/calidad';
import { escalar, nitidez, PUNTOS_CARA, type Detector } from './detector';

/** Busca la cara en una foto y, si la hay, la guarda en la colección al tamaño en que tiene el detalle justo, esté cerca o lejos. */
export async function leerFoto(detector: Detector, coleccion: Coleccion, f: Blob): Promise<void> {
  // lo más que mide una foto guardada y el alto que se quiere para la cara: con más no sale más detalle y la memoria del móvil es poca
  const { largoFoto: LARGO_FOTO, altoCara: ALTO_CARA } = calidad();
  const img = await createImageBitmap(f);
  const pinta = (k: number): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c;
  };
  try {
    const largo = Math.max(img.width, img.height);
    const chica = pinta(Math.min(1, 1280 / largo));
    const d = detector.detectar(chica, chica.width, chica.height);
    if (!d) return;
    let y0 = Infinity,
      y1 = -Infinity;
    for (let i = 0; i < PUNTOS_CARA; i++) {
      y0 = Math.min(y0, d.uv[i * 2 + 1]);
      y1 = Math.max(y1, d.uv[i * 2 + 1]);
    }
    const buena = pinta(
      Math.min(1, LARGO_FOTO / largo, (ALTO_CARA * chica.height) / (y1 - y0) / img.height),
    );
    const cara = escalar(d, buena.width, buena.height);
    coleccion.anadir(cara, buena, nitidez(buena, cara), true);
    chica.width = buena.width = 0;
  } finally {
    img.close();
  }
}
