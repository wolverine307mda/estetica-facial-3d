import { leerBase, type Base } from './base';
import { deVector, masDeFrente, producto, proyectar, type Camara } from './camara';
import { prepararMapas, type FotoLista } from './mapas';
import { alturaDe, contorno, ejeZ, enGiro, medirMelena } from './melena';
import { curvas, SIGUE, VIENE, type Saco } from './peinado';
import { pintar } from './raster';

const laBase = async (): Promise<Base> => {
  const fs = (await import(/* @vite-ignore */ 'node:' + 'fs')) as { readFileSync(f: string): Uint8Array };
  const f = fs.readFileSync('public/figuras/busto-v1.bin');
  return leerBase(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer);
};
const LADO = 256, G = Math.PI / 180;
const camaraA = (giro: number): Camara => ({
  R: producto([1, 0, 0, 0, -1, 0, 0, 0, -1], deVector([0, giro * G, 0])), t: [0, 0.1, 4.6], f: 1.9 * LADO, u0: (LADO - 1) / 2, v0: (LADO - 1) / 2, ancho: LADO, alto: LADO,
});

/** lo que se vería en esa foto de alguien con una cortina de pelo hasta esa altura (o con el pelo solo en la cabeza) */
function foto(b: Base, c: Camara, puntas: number | null): FotoLista {
  const n = LADO * LADO, persona = new Uint8Array(n), pelo = new Uint8Array(n), r = pintar(c, b.media, b.idx), dentro = contorno(b.media, b.idx, () => true);
  for (let i = 0; i < n; i++) if (r.prof[i] < Infinity) persona[i] = 255;
  const pon = (x: number, y: number, z: number): void => {
    const [u, v] = proyectar(c, x, y, z), d = c.R[6] * x + c.R[7] * y + c.R[8] * z + c.t[2];
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const o = Math.round(v + j) * LADO + Math.round(u + i);
      if (r.prof[o] > d - 0.02) pelo[o] = persona[o] = 255;
    }
  };
  for (let v = 0; v < b.nv; v++) if (b.partes.cuero[v] > 0.5 && b.media[v * 3 + 1] > 0.3) pon(b.media[v * 3], b.media[v * 3 + 1], b.media[v * 3 + 2]);
  if (puntas !== null)
    for (let y = 0.6; y > puntas; y -= 0.015)
      for (let g = 65; g <= 295; g += 1.5) {
        const d = dentro[Math.round((alturaDe(0) - y) / 0.05) * 72 + Math.floor(g / 5)];
        for (const s of [0.02, 0.05, 0.08]) pon((d + s) * Math.sin(g * G), y, ejeZ(y) + (d + s) * Math.cos(g * G));
      }
  return { uv: new Float32Array(956), z: new Float32Array(478), ancho: LADO, alto: LADO, persona, pelo, ropa: new Uint8Array(n), redes: [{ n: new Int8Array(0), lado: LADO, caja: { x: 0, y: 0, lado: LADO } }] } as unknown as FotoLista;
}
function medir(b: Base, puntas: number | null, seguro = false): ReturnType<typeof medirMelena> {
  const camaras = [camaraA(0), camaraA(40), camaraA(-40)], fotos = camaras.map((c) => foto(b, c, puntas));
  return medirMelena(b, b.media, camaras, fotos, prepararMapas(fotos), b.partes.cuero, seguro);
}

describe('la melena', () => {
  it('mide hasta dónde llega el pelo suelto, y que por la cara no lo hay', async () => {
    const m = medir(await laBase(), -0.3)!;
    expect(m).not.toBeNull();
    const en = (grados: number): number => Math.floor(grados / 5);
    for (const g of [90, 150, 210, 270]) expect(Math.abs(m.fin[en(g)] + 0.3)).toBeLessThan(0.13);
    const fila = Math.round((alturaDe(0) - -0.1) / 0.05) * 72;
    expect(m.fin[en(2)]).toBeGreaterThan(0.3); // delante se queda en la frente
    expect(m.hay[fila + en(100)]).toBeGreaterThan(0.7);
    expect(m.fuera[fila + en(90)]).toBeGreaterThan(m.dentro[fila + en(90)] + 0.02);
  }, 30000);

  it('a quien no le cae por el cuello no le pone melena', async () => {
    expect(medir(await laBase(), null)).toBeNull();
  }, 30000);

  it('el giro se cuenta desde delante hacia su izquierda', () => {
    expect(enGiro(0, 0, 1)[0]).toBeCloseTo(0, 6);
    expect(enGiro(1, 0.2, ejeZ(0.2))[0]).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe('un pelo largo', () => {
  it('son curvas seguidas: cada una empieza donde acaba la anterior, y todas llevan el mismo número', () => {
    const s: Saco = { curva: [], normal: [], color: [], ancho: [], tramo: [] };
    const P = Array.from({ length: 6 }, (_, i) => [Math.sin(i), -i, Math.cos(i)]);
    curvas(s, P, P.map(() => [0, 0, 1]), P.map(() => [300, 20, 10]), 0.002, 0.5);
    expect(s.tramo.length).toBe(4);
    for (let i = 1; i < 4; i++) for (let q = 0; q < 3; q++) expect(s.curva[i * 9 + q]).toBeCloseTo(s.curva[i * 9 - 3 + q], 6);
    expect(s.tramo.map((t) => t & 3)).toEqual([SIGUE, VIENE + SIGUE, VIENE + SIGUE, VIENE]);
    expect(new Set(s.tramo.map((t) => t >> 2)).size).toBe(1);
    expect(Math.max(...s.color)).toBeLessThanOrEqual(255);
  });
});

describe('la foto que manda en los ojos', () => {
  it('es la más de frente, contando el giro y la barbilla', () => {
    expect(masDeFrente([camaraA(40), camaraA(-6), camaraA(15)])).toBe(1);
  });
});
