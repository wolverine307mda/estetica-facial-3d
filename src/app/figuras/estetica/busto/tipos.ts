import type { Mechones } from './mechones';
import type { Medidas } from './medidas';
import type { OjoMedido } from './ojos';

// Lo que sale de la reconstrucción y lo que la escena sabe pintar: el busto de una persona. Todo en el marco de la porcelana (Y arriba, la cara
// hacia +Z, +X hacia la izquierda de la persona, 1 unidad ≈ 19 cm).

export interface Busto {
  v: 1;
  /** la malla de la piel (con el pelo y la barba como bulto), ya partida por las costuras de la imagen */
  pos: Float32Array;
  nor: Float32Array;
  uv: Float32Array;
  idx: Uint32Array;
  /** por vértice, su sitio en la porcelana y la normal que tiene allí: de ahí salen las zonas, las fronteras y dónde se guardan las marcas */
  canon: Float32Array;
  canonN: Float32Array;
  /** por vértice, 0–1: pelo de la cabeza, barba, y cuánta luz de alrededor le llega (1 = toda; los huecos, menos) */
  pelo: Float32Array;
  barba: Float32Array;
  luz: Float32Array;
  /** por vértice, lo que se ve (0–1): se deshace hacia los hombros */
  fin: Float32Array;
  /** la piel (RGB, sin la luz de las fotos) y el relieve fino (normales en el marco de la cabeza, RGB = n · 0,5 + 0,5); cuadradas y del mismo lado */
  color: Blob;
  normal: Blob | null;
  ojos: OjoMedido[];
  /** los pelos sueltos: cabeza, barba, cejas y pestañas */
  mechones: Mechones;
  /** cuándo se hizo, con cuántas fotos y de qué giros (grados; + = la cara mira hacia su izquierda) */
  fecha: string;
  fotos: number;
  giros: number[];
  /** error medio del ajuste, en milímetros */
  error: number;
  /** las fotos venían en espejo y se han dado la vuelta */
  espejo: boolean;
  /** lo que se midió al hacerla (banco de pruebas); no se guarda con la cara */
  medidas?: Medidas;
  /** con un servidor del relieve: falso si no ha podido medir ninguna foto */
  relieve?: boolean;
}

/** Lo que es aproximado, para decirlo; '' si se ha visto y medido todo. Girada hacia su izquierda se le ve el lado derecho. */
export function loAproximado({ giros, relieve }: Pick<Busto, 'giros' | 'relieve'>): string {
  const derecho = giros.some((g) => g > 25), izquierdo = giros.some((g) => g < -25);
  const lados =
    derecho && izquierdo
      ? ''
      : derecho || izquierdo
        ? `Falta una foto de su lado ${derecho ? 'izquierdo' : 'derecho'}: lo que no se ve está copiado del otro.`
        : 'Sin fotos de los lados, las orejas, las patillas y la nuca son aproximadas: añade una de cada lado.';
  return [lados, relieve === false ? 'El servidor del relieve no ha contestado: sin él se parece algo menos.' : ''].filter(Boolean).join(' ');
}
