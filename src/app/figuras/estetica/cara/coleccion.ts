import { apertura, type Deteccion } from './detector';

// Lo que se va guardando mientras la cabeza gira: la mejor imagen de cada ángulo (9 casillas de 15°, de −67° a 67°, y una con la barbilla arriba).
// La mejor es la más nítida, con los ojos abiertos y la cabeza casi quieta. Con fotos sueltas es igual: una por casilla.

export const CASILLAS = 9;
const ANCHO = 15;
/** más inclinada que esto (barbilla arriba o abajo) no cuenta: el giro sería engañoso */
const CABECEO_MAX = 22;
/** con la barbilla así de arriba, y casi de frente, se ve la papada: va a una casilla aparte, detrás de las del giro */
const ARRIBA = { desde: 20, hasta: 55, giro: 28 };
export const CASILLA_ARRIBA = CASILLAS;
/** cuántas imágenes se usan como mucho: con más tarda más y la piel sale más borrosa, no mejor */
export const MAX_TOMAS = 6;
/** lo más que puede apartarse del frente la foto «de frente» */
const FRENTE_MAX = 24;

export interface Toma {
  lienzo: HTMLCanvasElement;
  /** la cara, en píxeles del lienzo */
  cara: Deteccion;
}

interface Guardada extends Toma {
  valor: number;
  abierto: number;
}

export class Coleccion {
  private readonly casillas: (Guardada | null)[] = new Array(CASILLAS + 1).fill(null);
  /** lo abiertos que tiene los ojos esta persona: con eso se sabe cuándo está parpadeando */
  private abiertos = 0;

  /** la casilla de un giro (o -1 si está demasiado de lado o inclinada) */
  static casilla(d: Pick<Deteccion, 'giro' | 'cabeceo'>): number {
    if (d.cabeceo >= ARRIBA.desde && d.cabeceo <= ARRIBA.hasta && Math.abs(d.giro) <= ARRIBA.giro)
      return CASILLA_ARRIBA;
    if (Math.abs(d.cabeceo) > CABECEO_MAX) return -1;
    const k = Math.round(d.giro / ANCHO) + (CASILLAS - 1) / 2;
    return k >= 0 && k < CASILLAS ? k : -1;
  }

  /** una imagen que puede servir: se copia si es mejor que la que hay en su casilla. `nitidez`, de 0 a 1 y ya con lo que reste moverse */
  anadir(d: Deteccion, fuente: CanvasImageSource, nitidez: number, foto = false): number {
    let k = Coleccion.casilla(d);
    // una foto suelta se aprovecha aunque esté muy de lado
    if (k < 0 && foto && Math.abs(d.cabeceo) <= CABECEO_MAX + 12) k = d.giro < 0 ? 0 : CASILLAS - 1;
    if (k < 0) return -1;
    const abierto = apertura(d);
    this.abiertos = Math.max(this.abiertos, abierto);
    // mirando hacia arriba, mejor cuanto más arriba: se ve más papada
    const valor = nitidez + (k === CASILLA_ARRIBA ? d.cabeceo / 60 : 0);
    const hay = this.casillas[k];
    // solo si es algo mejor: si no, con la cámara se copiaría casi cada fotograma (dos imágenes igual de buenas bailan de una a otra)
    if (hay && this.vale(hay.valor, hay.abierto) * (foto ? 1 : 1.04) >= this.vale(valor, abierto)) return k;
    const lienzo = hay?.lienzo ?? document.createElement('canvas');
    lienzo.width = d.ancho;
    lienzo.height = d.alto;
    lienzo.getContext('2d')!.drawImage(fuente, 0, 0, d.ancho, d.alto);
    this.casillas[k] = { lienzo, cara: d, valor, abierto };
    return k;
  }

  private vale(valor: number, abierto: number): number {
    return abierto < 0.6 * this.abiertos ? valor * 0.2 : valor;
  }

  /** la imagen guardada en una casilla y su cara, si hay */
  toma(k: number): Toma | null {
    return this.casillas[k];
  }

  /** qué casillas de giro tienen ya algo */
  llenas(): boolean[] {
    return this.casillas.slice(0, CASILLAS).map(Boolean);
  }

  get total(): number {
    return this.casillas.filter(Boolean).length;
  }

  /** hay una vista lo bastante de frente: sin ella no se sabe cómo es la cara */
  conFrente(): boolean {
    return this.casillas.slice(0, CASILLAS).some((g) => g && Math.abs(g.cara.giro) <= FRENTE_MAX);
  }

  /** Las que se van a usar: la de frente, la de la barbilla arriba y las de los lados más repartidas. Las demás se sueltan. */
  elegir(max = MAX_TOMAS): Toma[] {
    const lados = this.casillas.slice(0, CASILLAS).filter((g) => !!g);
    const arriba = this.casillas[CASILLA_ARRIBA];
    const usa: Guardada[] = [];
    const lejos = (g: Guardada): number =>
      usa.length
        ? Math.min(...usa.map((u) => Math.abs(u.cara.giro - g.cara.giro)))
        : -Math.abs(g.cara.giro);
    while (lados.length && usa.length < max - (arriba ? 1 : 0))
      usa.push(
        ...lados.splice(
          lados.reduce((m, g, i) => (lejos(g) > lejos(lados[m]) ? i : m), 0),
          1,
        ),
      );
    if (arriba) usa.push(arriba);
    for (const g of lados) g.lienzo.width = g.lienzo.height = 0; // en el iPhone la memoria de los lienzos es poca
    return usa.map(({ lienzo, cara }) => ({ lienzo, cara }));
  }
}
