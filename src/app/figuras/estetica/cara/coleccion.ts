import type { Deteccion } from './detector';
import type { Captura } from './modelo';

// Lo que se va guardando mientras la cabeza gira: los fotogramas repartidos por ángulo (9 casillas de 15°, de −67° a 67°). De cada casilla
// se quedan unos pocos fotogramas para la forma (los más nítidos) y, de un vídeo, la imagen solo del mejor, para la piel: así no se llena
// la memoria. Las fotos sueltas son pocas y cada una guarda la suya.

export const CASILLAS = 9;
const ANCHO = 15;
const POR_CASILLA = 4;
/** más inclinada que esto (barbilla arriba o abajo) no cuenta: el giro sería engañoso */
const CABECEO_MAX = 22;

interface Guardada {
  cap: Captura;
  img: HTMLCanvasElement | null;
}

export class Coleccion {
  private readonly casillas: Guardada[][] = Array.from({ length: CASILLAS }, () => []);
  /** el lienzo de la mejor imagen de vídeo de cada casilla (se reutiliza) */
  private readonly lienzos: (HTMLCanvasElement | null)[] = Array.from({ length: CASILLAS }, () => null);
  private readonly mejor: (Guardada | null)[] = Array.from({ length: CASILLAS }, () => null);

  /** la casilla de un giro (o -1 si está demasiado de lado o inclinada) */
  static casilla(d: Pick<Deteccion, 'giro' | 'cabeceo'>): number {
    if (Math.abs(d.cabeceo) > CABECEO_MAX) return -1;
    const k = Math.round(d.giro / ANCHO) + (CASILLAS - 1) / 2;
    return k >= 0 && k < CASILLAS ? k : -1;
  }

  /** un fotograma de vídeo o de la cámara: se guarda si es de los más nítidos de su casilla (nitidez se pide solo entonces) */
  anadir(d: Deteccion, fuente: CanvasImageSource, nitidez: () => number): number {
    const k = Coleccion.casilla(d);
    if (k < 0) return -1;
    const lista = this.casillas[k];
    if (lista.length >= POR_CASILLA && Math.random() > 0.35) return k; // casilla llena: se mira solo de vez en cuando
    const n = nitidez();
    const g: Guardada = { cap: { uv: d.uv, z: d.z, ancho: d.ancho, alto: d.alto, nitidez: n, conImagen: false }, img: null };
    if (lista.length < POR_CASILLA) lista.push(g);
    else {
      const peor = lista.reduce((p, x, i) => (x.cap.nitidez < lista[p].cap.nitidez ? i : p), 0);
      if (n <= lista[peor].cap.nitidez) return k;
      if (this.mejor[k] === lista[peor]) this.mejor[k] = null;
      lista[peor] = g;
    }
    // la imagen, solo si es la más nítida de su casilla
    if (!this.mejor[k] || n > this.mejor[k]!.cap.nitidez) {
      if (this.mejor[k]) {
        this.mejor[k]!.cap.conImagen = false;
        this.mejor[k]!.img = null;
      }
      const c = (this.lienzos[k] ??= document.createElement('canvas'));
      c.width = d.ancho;
      c.height = d.alto;
      c.getContext('2d')!.drawImage(fuente, 0, 0, d.ancho, d.alto);
      g.cap.conImagen = true;
      g.img = c;
      this.mejor[k] = g;
    }
    return k;
  }

  /** una foto suelta: se queda siempre, con su imagen (el lienzo es suyo y no se toca después) */
  anadirFoto(d: Deteccion, lienzo: HTMLCanvasElement, nitidez: number): number {
    const k = Math.max(0, Math.min(CASILLAS - 1, Math.round(d.giro / ANCHO) + (CASILLAS - 1) / 2));
    this.casillas[k].push({ cap: { uv: d.uv, z: d.z, ancho: d.ancho, alto: d.alto, nitidez, conImagen: true }, img: lienzo });
    return k;
  }

  /** qué casillas tienen ya algo */
  llenas(): boolean[] {
    return this.casillas.map((l) => l.length > 0);
  }

  /** todas las capturas y, en paralelo, la imagen de las que la tienen */
  todas(): { capturas: Captura[]; imagenes: (HTMLCanvasElement | null)[] } {
    const capturas: Captura[] = [];
    const imagenes: (HTMLCanvasElement | null)[] = [];
    for (const l of this.casillas)
      for (const g of l) {
        capturas.push(g.cap);
        imagenes.push(g.cap.conImagen ? g.img : null);
      }
    return { capturas, imagenes };
  }

  get total(): number {
    return this.casillas.reduce((n, l) => n + l.length, 0);
  }
}
