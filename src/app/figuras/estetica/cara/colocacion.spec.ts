import { colocacion, queFalta, type Encuadre } from './colocacion';
import type { Deteccion } from './detector';

/** una cara (un rectángulo de puntos) de ese alto, con su centro en (cx, cy), en una imagen de 600×800 */
const cara = (cx: number, cy: number, alto: number, giro = 0, cabeceo = 0): Deteccion => {
  const uv = new Float32Array(478 * 2);
  for (let i = 0; i < 478; i++) {
    uv[i * 2] = cx + (((i * 37) % 100) / 100 - 0.5) * alto * 0.75;
    uv[i * 2 + 1] = cy + (((i * 53) % 100) / 100 - 0.5) * alto;
  }
  // la frente (10) y la barbilla (152)
  uv.set([cx, cy - alto / 2], 20);
  uv.set([cx, cy + alto / 2], 304);
  return { uv, z: new Float32Array(478), ancho: 600, alto: 800, giro, cabeceo };
};
/** el visor del mismo tamaño que la imagen y el óvalo en el centro */
const visor: Encuadre = { ancho: 600, alto: 800, ovalo: { x: 300, y: 368, ancho: 300, alto: 400 } };
const normal = { luz: 0.8, deprisa: false, ojosCerrados: false };

describe('si la cara está bien puesta para guardar fotos', () => {
  it('dentro del óvalo, de su tamaño, con luz y quieta: bien', () => {
    expect(colocacion(cara(300, 408, 300), visor, normal)).toBe('bien');
  });

  it('ya bien puesta, aguanta un poco más en el borde', () => {
    expect(colocacion(cara(300, 408, 175), visor, normal)).toBe('lejos');
    expect(colocacion(cara(300, 408, 175), visor, { ...normal, antes: 'bien' })).toBe('bien');
  });

  it('lejos, encima o fuera del óvalo', () => {
    expect(colocacion(cara(300, 368, 120), visor, normal)).toBe('lejos');
    expect(colocacion(cara(300, 368, 460), visor, normal)).toBe('cerca');
    expect(colocacion(cara(480, 368, 300), visor, normal)).toBe('fuera');
    expect(colocacion(cara(300, 200, 300), visor, normal)).toBe('fuera');
  });

  it('girando hacia un lado se aparta algo del centro y sigue valiendo', () => {
    expect(colocacion(cara(370, 368, 300, 45), visor, normal)).toBe('bien');
  });

  it('demasiado de lado o con la barbilla muy abajo, no', () => {
    expect(colocacion(cara(300, 368, 300, 80), visor, normal)).toBe('lado');
    expect(colocacion(cara(300, 368, 300, 0, -35), visor, normal)).toBe('barbilla-abajo');
    expect(colocacion(cara(300, 368, 300, 0, 35), visor, normal)).toBe('bien'); // la de la papada
  });

  it('a oscuras, deprisa o con los ojos cerrados, no; y siempre se dice qué falta', () => {
    expect(colocacion(cara(300, 368, 300), visor, { ...normal, luz: 0.2 })).toBe('oscuro');
    expect(colocacion(cara(300, 368, 300), visor, { ...normal, deprisa: true })).toBe('deprisa');
    expect(colocacion(cara(300, 368, 300), visor, { ...normal, ojosCerrados: true })).toBe('ojos');
    expect(queFalta('lejos', true)).toMatch(/Acércate/);
    expect(queFalta('lejos', false)).toMatch(/Acerca/);
  });

  it('la imagen recortada para llenar el visor cuenta como se ve', () => {
    // un visor más estrecho que la imagen: se recorta por los lados y la cara se ve más grande
    const estrecho: Encuadre = { ancho: 300, alto: 800, ovalo: { x: 150, y: 368, ancho: 186, alto: 248 } };
    expect(colocacion(cara(300, 368, 220), estrecho, normal)).toBe('bien');
    expect(colocacion(cara(450, 368, 220), estrecho, normal)).toBe('fuera');
  });
});
