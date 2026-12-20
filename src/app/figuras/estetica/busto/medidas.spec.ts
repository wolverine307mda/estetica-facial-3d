import { leerBase, type Base } from './base';
import { empeoran, MM_CABEZA, medir, resumen } from './medidas';

let cabeza: Promise<Base> | null = null;
const laBase = (): Promise<Base> =>
  (cabeza ??= (async () => {
    const fs = (await import(/* @vite-ignore */ 'node:' + 'fs')) as { readFileSync(f: string): Uint8Array };
    const f = fs.readFileSync('public/figuras/busto-v1.bin');
    return leerBase(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer);
  })());

/** los ojos de la cabeza media, mirando de frente */
const ojosMedios = (b: Base) => b.ojos.map((o) => ({ centro: [...o.centro] as [number, number, number], radio: o.radio, iris: o.iris, mira: [0, 0, 1] as [number, number, number] }));

describe('las medidas de la cabeza', () => {
  it('la cabeza media sale sin ojos salidos, simétrica y sin huecos', async () => {
    const b = await laBase();
    const m = medir(b, b.media, ojosMedios(b), { pos: b.media, tri: b.idx, ignorar: new Float32Array(b.nv) }, null);
    expect(m.ojoSalido[0]).toBeCloseTo(0, 6);
    expect(m.ojoSalido[1]).toBeCloseTo(0, 6);
    expect(m.asimetria).toBeLessThan(2);
    expect(m.pupilas).toBeGreaterThan(50);
    expect(m.pupilas).toBeLessThan(75);
    expect(m.contraFoto).toBeNull();
    expect(resumen(m)).toContain('sin foto');
  });

  it('un ojo 3 mm más adelante se mide 3 mm salido, y el otro no cambia', async () => {
    const b = await laBase();
    const ojos = ojosMedios(b);
    ojos[0].centro[2] += 3 / MM_CABEZA;
    const m = medir(b, b.media, ojos, { pos: b.media, tri: b.idx, ignorar: new Float32Array(b.nv) }, null);
    expect(m.ojoSalido[0]).toBeCloseTo(3, 1);
    expect(m.ojoSalido[1]).toBeCloseTo(0, 6);
  });

  it('un punto que se sale 4 mm cuenta como pico, y una cara de menos puntos fuera del cuello como hueco', async () => {
    const b = await laBase();
    // lo que no se mira: los ojos y la boca, donde la curva es de verdad
    const ignorar = Float32Array.from(b.partes.boca, (x, v) => Math.max(x, b.partes.cuencas[v], b.partes.borde[v]));
    const sana = medir(b, b.media, ojosMedios(b), { pos: b.media, tri: b.idx, ignorar }, null);
    const pos = Float32Array.from(b.media);
    let v = 0;
    while (b.partes.lisa[v] < 0.9 || pos[v * 3 + 1] < 0) v++;
    pos[v * 3 + 2] += 4 / MM_CABEZA;
    const rota = medir(b, b.media, ojosMedios(b), { pos, tri: b.idx.subarray(0, b.idx.length - 3 * 40), ignorar }, null);
    expect(rota.picos).toBeGreaterThan(sana.picos);
    expect(rota.picoMax).toBeGreaterThan(sana.picoMax + 1);
    expect(rota.huecos).toBeGreaterThanOrEqual(sana.huecos);
  });

  it('con una foto, compara la nariz y la boca con la cara en veces la distancia entre pupilas', async () => {
    const b = await laBase();
    // una «foto» de frente a escala 1000 px por unidad con los puntos de la propia cabeza media
    const { puntosDe } = await import('./forma');
    const P = puntosDe(b, b.media), uv = new Float64Array(478 * 2);
    for (let i = 0; i < 468; i++) [uv[i * 2], uv[i * 2 + 1]] = [P[i * 3] * 1000, -P[i * 3 + 1] * 1000];
    // los iris no están en la malla: la foto los trae aparte, en el centro de cada ojo (el 473 es el izquierdo de la persona, +X)
    for (const [k, i] of [[1, 468], [0, 473]]) [uv[i * 2], uv[i * 2 + 1]] = [b.ojos[k].centro[0] * 1000, -b.ojos[k].centro[1] * 1000];
    const m = medir(b, b.media, ojosMedios(b), { pos: b.media, tri: b.idx, ignorar: new Float32Array(b.nv) }, uv);
    expect(m.contraFoto).not.toBeNull();
    expect(Math.abs(m.contraFoto!.nariz)).toBeLessThan(0.08);
    expect(Math.abs(m.contraFoto!.boca)).toBeLessThan(0.08);
  });

  it('dice qué ha empeorado y deja pasar lo que mejora o queda igual', async () => {
    const b = await laBase();
    const antes = medir(b, b.media, ojosMedios(b), { pos: b.media, tri: b.idx, ignorar: new Float32Array(b.nv) }, null);
    expect(empeoran(antes, antes)).toEqual([]);
    expect(empeoran(antes, { ...antes, ojoSalido: [antes.ojoSalido[0] + 1, antes.ojoSalido[1] - 1], huecos: antes.huecos + 1 })).toEqual([
      expect.stringContaining('ojo izquierdo salido'),
      expect.stringContaining('huecos'),
    ]);
  });
});
