import { abrirPaquete, empaquetar, medidasJpeg, NoEsCabeza } from './embalar';
import type { Busto } from './tipos';

// un JPEG de mentira con sus medidas: lo que se mira antes de abrirlo
const jpeg = (ancho: number, alto: number): Uint8Array =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 17, 8, alto >> 8, alto & 255, ancho >> 8, ancho & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);

function cabeza(nv = 500, np = 40): Busto {
  const f = (n: number, g: (i: number) => number): Float32Array => Float32Array.from({ length: n }, (_, i) => g(i));
  return {
    v: 1,
    pos: f(nv * 3, (i) => Math.sin(i * 0.37) * 1.3 - 0.2), nor: f(nv * 3, (i) => Math.cos(i * 1.7)), uv: f(nv * 2, (i) => (i * 0.013) % 1),
    idx: Uint32Array.from({ length: (nv - 2) * 3 }, (_, i) => Math.floor(i / 3) + ((i * 7) % 3)),
    canon: f(nv * 3, (i) => Math.sin(i * 0.11)), canonN: f(nv * 3, (i) => Math.cos(i * 0.9)),
    pelo: f(nv, (i) => (i % 11) / 10), barba: f(nv, () => 0), luz: f(nv, (i) => 1 - (i % 5) / 10), fin: f(nv, () => 1),
    color: new Blob([]), normal: null,
    ojos: [0, 1].map((k) => ({ centro: [k ? -0.16 : 0.16, 0.2, 0.4], radio: 0.06, iris: 0.03, mira: [0, 0, 1], dentro: [90, 60, 40], fuera: [60, 40, 30], blanco: [230, 225, 220], pupila: 0.35, luz: f(60, (i) => i / 60) })) as Busto['ojos'],
    mechones: { n: np, curva: f(np * 9, (i) => Math.sin(i)), nor: Int8Array.from({ length: np * 3 }, (_, i) => (i * 13) % 256 - 128), color: Uint8Array.from({ length: np * 6 }, (_, i) => i * 5), ancho: f(np, (i) => 0.001 + i * 1e-5), tramo: Uint8Array.from({ length: np }, (_, i) => i * 7) },
    fecha: '2026-12-17T12:00:00.000Z', fotos: 5, giros: [-50, 0, 48], error: 0.87, espejo: true, relieve: true,
  };
}
const cerca = (a: ArrayLike<number>, b: ArrayLike<number>, tope: number): void => {
  expect(a.length).toBe(b.length);
  let peor = 0;
  for (let i = 0; i < a.length; i++) peor = Math.max(peor, Math.abs(a[i] - b[i]));
  expect(peor).toBeLessThan(tope);
};

describe('la cabeza en un archivo', () => {
  it('vuelve como era: los puntos, a menos de una centésima de milímetro', async () => {
    const b = cabeza();
    const color = jpeg(2048, 2048), ejes = [jpeg(2048, 2048), jpeg(2048, 2048), jpeg(2048, 2048)];
    const d = await empaquetar(b, [color, ...ejes]);
    expect([...d.slice(0, 4)]).toEqual([...new TextEncoder().encode('BUS1')]);
    const v = await abrirPaquete(d);
    cerca(v.pos, b.pos, 0.01 / 193);
    cerca(v.canon, b.canon, 0.01 / 193);
    cerca(v.mechones.curva, b.mechones.curva, 0.01 / 193);
    cerca(v.nor, b.nor, 1e-4);
    cerca(v.uv, b.uv, 1e-4);
    cerca(v.canonN, b.canonN, 0.005);
    for (const k of ['pelo', 'barba', 'luz', 'fin'] as const) cerca(v[k], b[k], 0.003);
    cerca(v.mechones.ancho, b.mechones.ancho, 1e-5);
    expect(v.idx).toEqual(b.idx);
    expect(v.mechones.nor).toEqual(b.mechones.nor);
    expect([...v.mechones.color]).toEqual([...b.mechones.color]);
    expect([...v.mechones.tramo!]).toEqual([...b.mechones.tramo!]);
    expect(v.ojos[1].centro).toEqual(b.ojos[1].centro);
    cerca(v.ojos[1].luz, b.ojos[1].luz, 0.003);
    expect(v.imagenes.map((x) => x.length)).toEqual([color, ...ejes].map((x) => x.length));
    const { fecha, fotos, giros, error, espejo, relieve } = v;
    expect({ fecha, fotos, giros, error, espejo, relieve }).toEqual({ fecha: b.fecha, fotos: 5, giros: [-50, 0, 48], error: 0.87, espejo: true, relieve: true });
  });

  it('una cabeza sin pelo ni relieve también', async () => {
    const v = await abrirPaquete(await empaquetar({ ...cabeza(200, 0), relieve: undefined }, [jpeg(1024, 1024)]));
    expect([v.mechones.n, v.mechones.curva.length, v.imagenes.length, v.relieve]).toEqual([0, 0, 1, undefined]);
  });

  it('lo que no es una cabeza, no se abre', async () => {
    const bueno = await empaquetar(cabeza(), [jpeg(512, 512)]);
    const mal = async (d: Uint8Array): Promise<void> => {
      await expect(abrirPaquete(d)).rejects.toBeInstanceOf(NoEsCabeza);
    };
    await mal(new Uint8Array(10));
    await mal(new Uint8Array(5000));
    await mal(bueno.slice(0, bueno.length - 3)); // cortado
    await mal(Uint8Array.from([...bueno, 1, 2, 3])); // con algo detrás
    const roto = bueno.slice();
    roto.fill(0xaa, 40, 400);
    await mal(roto);
  });

  it('ni una con índices que se salen o imágenes disparatadas', async () => {
    const b = cabeza();
    b.idx[7] = 500;
    await expect(abrirPaquete(await empaquetar(b, [jpeg(512, 512)]))).rejects.toBeInstanceOf(NoEsCabeza);
    for (const [w, h] of [[65535, 65535], [512, 1024], [4, 4]]) await expect(abrirPaquete(await empaquetar(cabeza(), [jpeg(w, h)]))).rejects.toBeInstanceOf(NoEsCabeza);
    await expect(abrirPaquete(await empaquetar(cabeza(), [jpeg(512, 512), jpeg(512, 512)]))).rejects.toBeInstanceOf(NoEsCabeza);
    await expect(abrirPaquete(await empaquetar({ ...cabeza(), error: NaN }, [jpeg(512, 512)]))).rejects.toBeInstanceOf(NoEsCabeza);
  });

  it('un archivo pequeño que se abre en gigas se corta a tiempo', async () => {
    const t = new CompressionStream('gzip'), w = t.writable.getWriter(), ceros = new Uint8Array(16 * 1024 * 1024);
    const escribe = (async () => {
      for (let i = 0; i < 6; i++) await w.write(ceros);
      await w.close();
    })();
    const geo = new Uint8Array(await new Response(t.readable).arrayBuffer());
    await escribe;
    const d = new Uint8Array(8 + geo.length);
    d.set(new TextEncoder().encode('BUS1'));
    new DataView(d.buffer).setUint32(4, geo.length, true);
    d.set(geo, 8);
    expect(d.length).toBeLessThan(200_000);
    await expect(abrirPaquete(d)).rejects.toBeInstanceOf(NoEsCabeza);
  });

  it('las medidas de un JPEG se leen sin abrirlo', () => {
    expect(medidasJpeg(jpeg(2048, 1536))).toEqual({ ancho: 2048, alto: 1536 });
    expect(() => medidasJpeg(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toThrow(NoEsCabeza);
  });
});
