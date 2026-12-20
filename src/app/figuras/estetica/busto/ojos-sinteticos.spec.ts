import type { Base } from './base';
import { camaraA, laBase } from './prueba-base';
import { malla, puntosDe } from './forma';
import { asomo, MM_CABEZA } from './medidas';
import { centroOjo, medirOjos, seguirParpados } from './ojos';
import { proyectar } from './camara';

/** una identidad al azar (siempre la misma para cada semilla): `k` desviaciones típicas en los modos de identidad */
function identidad(b: Base, semilla: number, k: number): Float64Array {
  let s = semilla >>> 0 || 1;
  const r = (): number => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const c = new Float64Array(b.nm);
  for (let m = 0; m < b.nIdentidad; m++) c[m] = k * (Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r()));
  return c;
}

/** los ojos medidos en una «foto» de frente de esa cabeza, sin imagen: los puntos de MediaPipe puestos donde caen en su cara */
function ojosDe(b: Base, coefs: Float64Array): { salido: [number, number] } {
  const pos = malla(b, coefs), cam = camaraA(0), P = puntosDe(b, pos);
  const uv = new Float64Array(478 * 2);
  for (let i = 0; i < 468; i++) [uv[i * 2], uv[i * 2 + 1]] = proyectar(cam, P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
  ([0, 1] as const).forEach((k) => {
    const c = centroOjo(b, k, coefs), i0 = k ? 468 : 473;
    const [u, v] = proyectar(cam, c[0], c[1], c[2] + b.ojos[k].radio), r = (b.ojos[k].iris * cam.f) / 3.2;
    [[0, 0], [r, 0], [0, -r], [-r, 0], [0, r]].forEach(([du, dv], q) => ([uv[(i0 + q) * 2], uv[(i0 + q) * 2 + 1]] = [u + du, v + dv]));
  });
  const W = cam.ancho, foto = { data: new Uint8ClampedArray(W * W * 4).fill(150), width: W, height: W };
  const o = medirOjos(b, coefs, pos, { camara: cam, uv, foto });
  const salido = ([0, 1] as const).map((k) => MM_CABEZA * (asomo(b, pos, o[k].centro, o[k].radio, o[k].iris, o[k].mira) - asomo(b, b.media, b.ojos[k].centro, b.ojos[k].radio, b.ojos[k].iris, [0, 0, 1]))) as [number, number];
  return { salido };
}

describe('los ojos en cabezas distintas (sin fotos)', () => {
  // Con los puntos de la foto exactos, el ojo debe quedar donde lo dejan los párpados en cualquier cara. Antes se ajustaba a la órbita y en las caras más
  // extremas asomaba hasta 3,3 mm por delante de ellos.
  it.each([1.2, 2.2])('con identidades a %s desviaciones, ningún ojo asoma ni se hunde más de 1,5 mm respecto a lo que pasa en la cabeza media', async (k) => {
    const b = await laBase();
    const todos: number[] = [];
    for (let i = 0; i < 80; i++) todos.push(...ojosDe(b, identidad(b, i + 1, k)).salido);
    expect([Math.min(...todos), Math.max(...todos)].map((x) => Math.max(-1.5, Math.min(1.5, x)))).toEqual([Math.min(...todos), Math.max(...todos)]);
  });

  it('el centro del globo sigue a los párpados: si se corren 3 mm hacia delante, él también', async () => {
    const b = await laBase();
    const pos = Float32Array.from(b.media);
    for (let v = 0; v < b.nv; v++) if (b.partes.borde[v] >= 0.5 || b.partes.cuencas[v] >= 0.3) pos[v * 3 + 2] += 3 / MM_CABEZA;
    for (const k of [0, 1] as const) {
      const c = seguirParpados(b, pos, k);
      expect(MM_CABEZA * (c[2] - b.ojos[k].centro[2])).toBeCloseTo(3, 4);
      expect(c[0]).toBeCloseTo(b.ojos[k].centro[0], 6);
      expect(seguirParpados(b, b.media, k)).toEqual(b.ojos[k].centro);
    }
  });
});
