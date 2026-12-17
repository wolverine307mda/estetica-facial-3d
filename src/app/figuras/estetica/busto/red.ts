import type { Caja } from './mascara';
import type { NormalesRed } from './mapas';
import type { Pixeles } from './piel';

// El relieve de la piel lo puede medir una red de 449 MB (DAViD, de Microsoft), demasiado grande para un navegador: hace falta un servidor propio que la
// tenga. Sin él, que es como viene esta copia, la cabeza se hace con los puntos, las siluetas y la propia foto: se parece un poco menos y no sale nada de aquí.

/** Dirección de ese servidor; vacía, no se usa ninguno. Lo que tiene que contestar está en docs/06-cara-del-paciente.md. */
const SERVIDOR: string = '';
export const CON_SERVIDOR = SERVIDOR !== '';

/** lado del recorte que quiere la red */
export const LADO_RED = 512;

export async function hayRed(): Promise<boolean> {
  if (!CON_SERVIDOR) return false;
  try {
    const r = await fetch(SERVIDOR);
    return r.ok && (await r.json()).listo === true;
  } catch {
    return false;
  }
}

/** El relieve de un recorte; con `n` vacío si el servidor no ha podido. */
export async function pedirRelieve(foto: Pixeles, caja: Caja): Promise<NormalesRed> {
  const nada = { n: new Float32Array(0), lado: LADO_RED, caja };
  try {
    const lienzo = document.createElement('canvas');
    lienzo.width = lienzo.height = LADO_RED;
    lienzo.getContext('2d')!.putImageData(new ImageData(recortarFoto(foto, caja, LADO_RED), LADO_RED, LADO_RED), 0, 0);
    // PNG: con un JPEG la red ya ve otra piel (hasta 2,6° de diferencia)
    const png = await new Promise<Blob | null>((r) => lienzo.toBlob(r, 'image/png'));
    if (!png) return nada;
    const r = await fetch(SERVIDOR, { method: 'POST', body: png });
    if (!r.ok) return nada;
    const d = new Int8Array(await r.arrayBuffer());
    if (d.length !== LADO_RED * LADO_RED * 3) return nada;
    return { ...nada, n: sumar(d, LADO_RED) };
  } catch {
    return nada;
  }
}

/** Deshace la resta con la que viaja el relieve: cada punto es lo suyo más lo de su izquierda. */
export function sumar(d: Int8Array, lado: number): Int8Array {
  for (let f = 0; f < d.length; f += lado * 3) for (let i = f + 3; i < f + lado * 3; i++) d[i] += d[i - 3];
  return d;
}

/** Un recorte cuadrado de la foto reducido a `lado` píxeles, promediando; donde se sale de la foto se repite su borde. */
export function recortarFoto(f: Pixeles, caja: Caja, lado: number): Uint8ClampedArray<ArrayBuffer> {
  const s = new Uint8ClampedArray(lado * lado * 4);
  const k = caja.lado / lado, n = Math.max(1, Math.round(k * 1.5));
  for (let y = 0; y < lado; y++)
    for (let x = 0; x < lado; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < n; j++) {
        const v = caja.y + (y + (j + 0.5) / n) * k - 0.5, y0 = Math.floor(v), fy = v - y0;
        const a = Math.max(0, Math.min(f.height - 1, y0)) * f.width, c = Math.max(0, Math.min(f.height - 1, y0 + 1)) * f.width;
        for (let i = 0; i < n; i++) {
          const u = caja.x + (x + (i + 0.5) / n) * k - 0.5, x0 = Math.floor(u), fx = u - x0;
          const p = Math.max(0, Math.min(f.width - 1, x0)), q = Math.max(0, Math.min(f.width - 1, x0 + 1));
          const w0 = (1 - fx) * (1 - fy), w1 = fx * (1 - fy), w2 = (1 - fx) * fy, w3 = fx * fy;
          const A = (a + p) * 4, B = (a + q) * 4, C = (c + p) * 4, D = (c + q) * 4;
          r += w0 * f.data[A] + w1 * f.data[B] + w2 * f.data[C] + w3 * f.data[D];
          g += w0 * f.data[A + 1] + w1 * f.data[B + 1] + w2 * f.data[C + 1] + w3 * f.data[D + 1];
          b += w0 * f.data[A + 2] + w1 * f.data[B + 2] + w2 * f.data[C + 2] + w3 * f.data[D + 2];
        }
      }
      const o = (y * lado + x) * 4, t = n * n;
      s[o] = r / t;
      s[o + 1] = g / t;
      s[o + 2] = b / t;
      s[o + 3] = 255;
    }
  return s;
}

/** Los dos recortes que se le piden: la cabeza entera y la cara más de cerca, que sale con el doble de detalle. */
export function cajaCara(uv: ArrayLike<number>): Caja {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < 468; i++) {
    x0 = Math.min(x0, uv[i * 2]);
    x1 = Math.max(x1, uv[i * 2]);
    y0 = Math.min(y0, uv[i * 2 + 1]);
    y1 = Math.max(y1, uv[i * 2 + 1]);
  }
  const lado = Math.max(x1 - x0, y1 - y0) * 1.25;
  return { x: (x0 + x1 - lado) / 2, y: (y0 + y1 - lado) / 2, lado };
}
