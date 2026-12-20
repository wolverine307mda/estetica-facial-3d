import { CASILLA_ARRIBA, Coleccion, MAX_TOMAS } from './coleccion';
import type { Deteccion } from './detector';

/** una cara con ese giro y los ojos así de abiertos (alto entre ancho) */
const cara = (giro: number, abierto = 0.3, cabeceo = 0): Deteccion => {
  const uv = new Float32Array(478 * 2);
  const pon = (i: number, x: number, y: number): void => uv.set([x, y], i * 2);
  for (const [fuera, dentro, arriba, abajo, x] of [
    [33, 133, 159, 145, 100],
    [263, 362, 386, 374, 200],
  ]) {
    pon(fuera, x, 100);
    pon(dentro, x + 20, 100);
    pon(arriba, x + 10, 100 - 10 * abierto);
    pon(abajo, x + 10, 100 + 10 * abierto);
  }
  return { uv, z: new Float32Array(478), ancho: 300, alto: 400, giro, cabeceo };
};
const imagen = document.createElement('canvas');

describe('las imágenes que se guardan mientras gira la cabeza', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: () => undefined,
    } as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('con la barbilla arriba y casi de frente va a su casilla, no a las del giro', () => {
    expect(Coleccion.casilla({ giro: 3, cabeceo: 30 })).toBe(CASILLA_ARRIBA);
    expect(Coleccion.casilla({ giro: 0, cabeceo: 0 })).toBe(4);
    expect(Coleccion.casilla({ giro: 50, cabeceo: 30 })).toBe(-1);
    expect(Coleccion.casilla({ giro: 0, cabeceo: -30 })).toBe(-1);
  });

  it('de cada ángulo se queda la más nítida, pero no si está parpadeando', () => {
    const c = new Coleccion();
    c.anadir(cara(0, 0.3), imagen, 0.5);
    c.anadir(cara(1, 0.05), imagen, 0.9); // más nítida, con los ojos cerrados
    expect(c.elegir()[0].cara.giro).toBe(0);
    const d = new Coleccion();
    d.anadir(cara(0, 0.05), imagen, 0.9);
    d.anadir(cara(1, 0.3), imagen, 0.5);
    expect(d.elegir()[0].cara.giro).toBe(1);
  });

  it('elige primero la de frente y luego las más repartidas, con la de la barbilla arriba', () => {
    const c = new Coleccion();
    for (const g of [-60, -45, -30, -15, 2, 15, 30, 45, 60]) c.anadir(cara(g), imagen, 0.5);
    c.anadir(cara(0, 0.3, 30), imagen, 0.5);
    const t = c.elegir().map((x) => x.cara);
    expect(t.length).toBe(MAX_TOMAS);
    expect(t[0].giro).toBe(2);
    expect(
      t
        .slice(1, 3)
        .map((x) => x.giro)
        .sort((a, b) => a - b),
    ).toEqual([-60, 60]);
    expect(t.at(-1)!.cabeceo).toBe(30);
  });

  it('sin una de frente no se puede hacer la cara, y una foto suelta muy de lado se aprovecha', () => {
    const c = new Coleccion();
    expect(c.anadir(cara(80), imagen, 0.5)).toBe(-1);
    expect(c.anadir(cara(80), imagen, 0.5, true)).toBe(8);
    expect(c.conFrente()).toBe(false);
    c.anadir(cara(-5), imagen, 0.5, true);
    expect(c.conFrente()).toBe(true);
  });
});
