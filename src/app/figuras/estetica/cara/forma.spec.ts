import { aplicar, rotacionDe } from './algebra';
import { parejas } from './anclar';
import { ANCLAS_CABEZA as CAB } from './anclas-cabeza';
import { formaDeCara } from './aplicar';
import { proyectar, SESGO_MAX, type CaraPaciente, type VistaTextura } from './modelo';
import { afinarNariz } from './nariz';
import { CONTORNO, PUNTOS_CARA, reconstruir, type Vista } from './reconstruir';

const p3 = (X: ArrayLike<number>, i: number): number[] => [X[i * 3], X[i * 3 + 1], X[i * 3 + 2]];

describe('anclas de la cabeza', () => {
  it('cada punto tiene su pareja al otro lado, también en la mandíbula', () => {
    const p = parejas(CAB.triangulos);
    for (const [a, b] of [[33, 263], [137, 366], [93, 323], [172, 397], [58, 288], [234, 454], [129, 358]]) expect([a, p[a], p[b]]).toEqual([a, b, a]);
    expect(p[1]).toBe(1);
  });

  it('las del contorno están en su lado de la cara y junto a lo reconstruido', () => {
    for (const i of CONTORNO) {
      const a = p3(CAB.anclas, i);
      const x = p3(CAB.xCabeza, i);
      expect(Math.hypot(a[0] - x[0], a[1] - x[1], a[2] - x[2])).toBeLessThan(SESGO_MAX);
      if (Math.abs(x[0]) > 0.05) expect(Math.sign(a[0])).toBe(Math.sign(x[0]));
    }
  });
});

describe('la cabeza toma la forma de la cara', () => {
  it('una mandíbula más ancha ensancha la cabeza', async () => {
    const desplaz = new Array<number>(PUNTOS_CARA * 3).fill(0);
    const mas = (i: number): number => 0.06 * Math.min(1, Math.abs(CAB.xCabeza[i * 3]) / 0.2) * Math.sign(CAB.xCabeza[i * 3]);
    for (let i = 0; i < PUNTOS_CARA; i++) if (CAB.xCabeza[i * 3 + 1] < 0.15) desplaz[i * 3] = mas(i);
    const pos = Float32Array.from(CAB.anclas as number[]);
    const forma = (d: number[]) => formaDeCara({ desplaz: d, texturas: [], cols: 1, filas: 1 } as unknown as CaraPaciente, pos, CAB.triangulos, async () => undefined);
    const igual = await forma(new Array<number>(PUNTOS_CARA * 3).fill(0));
    const ancha = await forma(desplaz);
    for (const i of [172, 397, 136, 365]) expect(Math.abs(ancha.pos[i * 3]) - Math.abs(igual.pos[i * 3])).toBeGreaterThan(0.04);
  });

  it('descuenta la perspectiva de las fotos hechas de cerca', () => {
    // la cabeza a 2,3 veces su alto, como en un selfi
    const W = 1000, H = 1400, F = 0.75 * H, s = 420;
    const vista = (g: number): Vista => {
      const R = rotacionDe([Math.cos(g / 2), 0, Math.sin(g / 2), 0]);
      const uv = new Float32Array(PUNTOS_CARA * 2);
      const z = new Float32Array(PUNTOS_CARA);
      for (let i = 0; i < PUNTOS_CARA; i++) {
        const p = aplicar(R, CAB.xCabeza[i * 3], CAB.xCabeza[i * 3 + 1] - 0.2, CAB.xCabeza[i * 3 + 2] - 0.25);
        const k = 1 / (1 - (p[2] * s) / F);
        uv[i * 2] = W / 2 + s * p[0] * k;
        uv[i * 2 + 1] = H / 2 - s * p[1] * k;
        z[i] = -s * p[2];
      }
      return { uv, z, ancho: W, alto: H };
    };
    const vistas = [-0.9, -0.45, 0, 0.45, 0.9].map(vista);
    const r = reconstruir(vistas, CAB.triangulos);
    expect(r.focal).toBeGreaterThan(0);
    expect(r.focal).toBeLessThanOrEqual(1);
    expect(r.error).toBeLessThan(reconstruir(vistas, CAB.triangulos, { focal: 0 }).error / 2);
  });
});

describe('el perfil de la nariz, medido en la foto', () => {
  const g = (55 * Math.PI) / 180;
  const [c, s] = [Math.cos(g), Math.sin(g)];
  const L = 512;
  // una vista de lado: 1 unidad = 60 % del ancho
  const t: VistaTextura = { A: [0.6 * c, 0, -0.6 * s, 0.85, 0, -0.6, 0, 0.65], hacia: [s, 0, c], ovalo: [], giro: 55 };
  const base = () => ({ desplaz: new Array<number>(PUNTOS_CARA * 3).fill(0), texturas: [t], cols: 1, filas: 1 });
  /** piel detrás del perfil de la cabeza adelantado `mas`, y fondo delante */
  const foto = (mas: number, fondo: number[]) => {
    const borde = new Float64Array(L).fill(Infinity);
    for (let i = 0; i < PUNTOS_CARA; i++) {
      const [x, y, z] = p3(CAB.anclas, i);
      const [u, v] = proyectar(t, x, y, z + mas * Math.exp(-((x / 0.07) ** 2)));
      for (let f = Math.round(v * L) - 5; f <= v * L + 5; f++) if (f >= 0 && f < L) borde[f] = Math.min(borde[f], u * L);
    }
    const data = new Uint8ClampedArray(L * L * 4);
    for (let y = 0; y < L; y++) for (let x = 0; x < L; x++) data.set([...(x > borde[y] ? [205, 150, 125] : fondo), 255], (y * L + x) * 4);
    return { data, width: L, height: L };
  };

  it('adelanta la nariz lo que asoma de más', () => {
    const cara = base();
    expect(afinarNariz(cara, [{ col: 0, fila: 0 }], [foto(0.03, [60, 70, 90])], CAB)).toBe(1);
    expect(cara.desplaz[4 * 3 + 2]).toBeGreaterThan(0.02);
    expect(cara.desplaz[4 * 3 + 2]).toBeLessThan(0.042);
    expect(cara.desplaz[152 * 3 + 2]).toBe(0); // la barbilla no se toca
  });

  it('con un fondo del color de la piel no se inventa nada', () => {
    const cara = base();
    expect(afinarNariz(cara, [{ col: 0, fila: 0 }], [foto(0.03, [203, 149, 126])], CAB)).toBe(0);
    expect(cara.desplaz.every((x) => x === 0)).toBe(true);
  });
});
