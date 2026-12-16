import { aplicar, rotacionDe } from './algebra';
import { parejas } from './anclar';
import { ANCLAS_CABEZA as CAB } from './anclas-cabeza';
import { formaDeCara } from './aplicar';
import { Coleccion, CASILLA_ARRIBA } from './coleccion';
import { agrupar, enFoto, silueta, tirones } from './contornos';
import { bajarPorCuello, MANDIBULA } from './cuello';
import { SESGO_MAX, type CaraPaciente, type Mirada } from './modelo';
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

describe('las aletas de la nariz', () => {
  it('están ancladas en las aletas, no en el dorso: si no, ensanchar la nariz no hace nada', () => {
    for (const [a, b] of [[129, 358], [64, 294], [102, 331]]) {
      const ancho = (X: ArrayLike<number>): number => X[b * 3] - X[a * 3];
      expect(ancho(CAB.anclas) / ancho(CAB.xCabeza)).toBeGreaterThan(0.8); // estaban en 0,5–0,67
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

describe('el contorno medido en la foto', () => {
  // una cabeza de huevo, con una nariz que se puede alargar
  const N = 90;
  const malla = (nariz: number): Float32Array => {
    const p = new Float32Array((N + 1) * N * 3);
    for (let i = 0; i <= N; i++)
      for (let j = 0; j < N; j++) {
        const a = (Math.PI * i) / N, b = (2 * Math.PI * j) / N;
        const x = 0.33 * Math.sin(a) * Math.sin(b), y = 0.1 + 0.5 * Math.cos(a), z = 0.1 + 0.38 * Math.sin(a) * Math.cos(b);
        p.set([x, y, z + nariz * Math.exp(-((x / 0.08) ** 2) - ((y - 0.17) / 0.08) ** 2) * (z > 0.2 ? 1 : 0)], (i * N + j) * 3);
      }
    return p;
  };
  const indices: number[] = [];
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const a = i * N + j, b = i * N + ((j + 1) % N), c = a + N, d = b + N;
      indices.push(a, c, b, b, c, d);
    }
  const g = (70 * Math.PI) / 180;
  const [c, s] = [Math.cos(g), Math.sin(g)];
  const mirada: Mirada = { A: [300 * c, 0, -300 * s, 320, 0, -300, 0, 260], hacia: [s, 0, c], giro: 70, vista: 0 };
  /** piel donde cae la malla y fondo alrededor */
  const foto = (pos: Float32Array, fondo: number[]) => {
    const W = 560, H = 480;
    const data = new Uint8ClampedArray(W * H * 4);
    const borde = silueta(mirada, pos, indices).puntos;
    for (let y = 0; y < H; y++) {
      const xs = borde.filter((p) => Math.abs(p[1] - y) < 1.2).map((p) => p[0]);
      const [a, b] = [Math.min(...xs), Math.max(...xs)];
      for (let x = 0; x < W; x++) data.set([...(x >= a && x <= b ? [205, 150, 125] : fondo), 255], (y * W + x) * 4);
    }
    return { data, width: W, height: H };
  };
  const base = malla(0.06);
  const nor = base.map((v, j) => (v - [0, 0.1, 0.1][j % 3]) / [0.33, 0.5, 0.38][j % 3]);

  it('tira de la punta de la nariz lo que asoma de más', () => {
    const ts = tirones([{ mirada, foto: foto(malla(0.1), [60, 70, 90]) }], base, indices, base, nor);
    const punta = ts.filter((t) => Math.abs(base[t.vertice * 3 + 1] - 0.17) < 0.02 && base[t.vertice * 3 + 2] > 0.45);
    expect(punta.length).toBeGreaterThan(0);
    for (const t of punta) {
      const [u] = enFoto(mirada, 0, 0, 0);
      const [v] = enFoto(mirada, ...t.d);
      expect(u - v).toBeGreaterThan(0.018 * 300 * s); // de 0,04; lo que falta, en las vueltas siguientes
      expect(u - v).toBeLessThan(0.05 * 300 * s);
    }
    const g6 = agrupar(ts, base);
    expect(g6.length % 6).toBe(0);
    expect(g6.every(Number.isFinite)).toBe(true);
  });

  it('con un fondo del color de la piel no se inventa nada', () => {
    expect(tirones([{ mirada, foto: foto(malla(0.1), [203, 149, 126]) }], base, indices, base, nor)).toEqual([]);
  });
});

describe('la piel por debajo de la barbilla', () => {
  it('baja por la barba y el cuello y se para en la ropa', () => {
    const W = 400, H = 600;
    const uv = new Float32Array(PUNTOS_CARA * 2);
    for (let i = 0; i < PUNTOS_CARA; i++) uv.set([200 + CAB.xCabeza[i * 3] * 260, 230 - CAB.xCabeza[i * 3 + 1] * 260], i * 2);
    const barbilla = uv[152 * 2 + 1];
    const alto = barbilla - uv[10 * 2 + 1];
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      const c = y > barbilla + 0.45 * alto ? [40, 50, 90] : y > barbilla - 10 && y < barbilla + 0.1 * alto ? [45, 35, 30] : [200, 146, 122];
      for (let x = 0; x < W; x++) data.set([...c, 255], (y * W + x) * 4);
    }
    const b = bajarPorCuello({ uv }, { data, width: W, height: H });
    const j = MANDIBULA.indexOf(152);
    expect((b[j * 2 + 1] - barbilla) / alto).toBeGreaterThan(0.38);
    expect((b[j * 2 + 1] - barbilla) / alto).toBeLessThan(0.48);
  });

  it('la vista con la barbilla arriba va a su casilla', () => {
    expect(Coleccion.casilla({ giro: 3, cabeceo: 30 })).toBe(CASILLA_ARRIBA);
    expect(Coleccion.casilla({ giro: 0, cabeceo: 0 })).toBe(4);
    expect(Coleccion.casilla({ giro: 50, cabeceo: 30 })).toBe(-1);
    expect(Coleccion.casilla({ giro: 0, cabeceo: -30 })).toBe(-1);
  });
});
