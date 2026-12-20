import { Coleccion } from './coleccion';
import { PUNTOS_CARA, type Deteccion } from './detector';

// Si la cara está bien puesta para guardar imágenes: dentro del óvalo, ni lejos ni encima, con luz, despacio y con los ojos abiertos. Hasta que no
// lo está no se guarda nada (el óvalo se pone rojo y se dice qué falta); en cuanto lo está, verde. Así no se cuelan fotos movidas, a oscuras o con
// media cara fuera, que luego estropean la cabeza.

export type Estado =
  | 'sin-cara'
  | 'lejos'
  | 'cerca'
  | 'fuera'
  | 'lado'
  | 'barbilla-abajo'
  | 'barbilla-arriba'
  | 'oscuro'
  | 'deprisa'
  | 'ojos'
  | 'bien';

/** el visor y el óvalo guía en píxeles de pantalla; el óvalo, por su centro y respecto a la esquina del visor */
export interface Encuadre {
  ancho: number;
  alto: number;
  ovalo: { x: number; y: number; ancho: number; alto: number };
}

/** lo que mide la cara de la frente (punto 10) a la barbilla (152) respecto a lo alto del óvalo: entre esto, bien */
const TAMANO = { min: 0.46, max: 1.02 };
/** lo más que puede apartarse el centro de la cara de su sitio en el óvalo, en partes de su ancho y su alto (al girar, la cara se va a un lado) */
const DESVIO = { x: 0.32, y: 0.22 };
/** el óvalo es para la cabeza entera, con el pelo: el centro de la cara (de la frente a la barbilla) queda algo por debajo del suyo */
const BAJO = 0.1;
/** ya bien puesta, se le deja algo más de margen: si no, en el borde se pasa de verde a rojo y vuelta a cada fotograma */
const HOLGURA = 1.15;
/** con menos luz que esto en lo más claro de ojos y nariz (el blanco de los ojos), la piel sale con grano y sin color */
export const LUZ_MIN = 0.36;

/** Cómo está puesta la cara. `luz`: lo claro de lo más claro de los ojos (0–1); `deprisa`, `ojos` (cerrados un rato): ya medidos. */
export function colocacion(
  d: Deteccion,
  e: Encuadre,
  o: { luz: number; deprisa: boolean; ojosCerrados: boolean; antes?: Estado },
): Estado {
  const h = o.antes === 'bien' ? HOLGURA : 1;
  // la imagen llena el visor recortándose (object-fit: cover)
  const s = Math.max(e.ancho / d.ancho, e.alto / d.alto);
  const ox = (e.ancho - d.ancho * s) / 2,
    oy = (e.alto - d.alto * s) / 2;
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (let i = 0; i < PUNTOS_CARA; i++) {
    const x = d.uv[i * 2],
      y = d.uv[i * 2 + 1];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const alto =
    Math.hypot(d.uv[20] - d.uv[304], d.uv[21] - d.uv[305]) * s; // 10 y 152
  const t = alto / e.ovalo.alto;
  if (t < TAMANO.min / h) return 'lejos';
  if (t > TAMANO.max * h) return 'cerca';
  // en espejo o no, da igual: el óvalo está en el centro y solo cuenta cuánto se aparta
  const cx = ox + ((x0 + x1) / 2) * s,
    cy = oy + ((y0 + y1) / 2) * s;
  const fueraDeImagen = x0 * s + ox < -4 || x1 * s + ox > e.ancho + 4 || y0 * s + oy < -4 || y1 * s + oy > e.alto + 4;
  if (
    fueraDeImagen ||
    Math.abs(cx - e.ovalo.x) > DESVIO.x * h * e.ovalo.ancho ||
    Math.abs(cy - e.ovalo.y - BAJO * e.ovalo.alto) > DESVIO.y * h * e.ovalo.alto
  )
    return 'fuera';
  if (Coleccion.casilla(d) < 0) {
    if (Math.abs(d.giro) > 67) return 'lado';
    return d.cabeceo < 0 ? 'barbilla-abajo' : 'barbilla-arriba';
  }
  if (o.luz < LUZ_MIN) return 'oscuro';
  if (o.deprisa) return 'deprisa';
  if (o.ojosCerrados) return 'ojos';
  return 'bien';
}

/** Lo que se le dice a quien está delante (con la cámara de delante, a uno mismo; con la de atrás, a quien graba) para que la cara quede bien. */
export function queFalta(e: Exclude<Estado, 'bien'>, uno: boolean): string {
  switch (e) {
    case 'sin-cara':
      return uno ? 'Pon la cara dentro del óvalo' : 'Que la cara quede dentro del óvalo';
    case 'lejos':
      return uno ? 'Acércate un poco a la cámara' : 'Acerca un poco la cámara';
    case 'cerca':
      return uno ? 'Aléjate un poco: que entre la cara entera' : 'Aleja un poco la cámara: que entre la cara entera';
    case 'fuera':
      return 'Centra la cara en el óvalo';
    case 'lado':
      return 'Demasiado de lado: vuelve un poco';
    case 'barbilla-abajo':
      return uno ? 'Sube un poco la barbilla' : 'Que suba un poco la barbilla';
    case 'barbilla-arriba':
      return uno ? 'Baja un poco la barbilla' : 'Que baje un poco la barbilla';
    case 'oscuro':
      return 'Falta luz en la cara: de frente a una ventana o una lámpara';
    case 'deprisa':
      return 'Más despacio: así sale movida';
    case 'ojos':
      return uno ? 'Abre los ojos y mira a la cámara' : 'Que abra los ojos';
  }
}
