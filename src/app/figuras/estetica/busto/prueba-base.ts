import { leerBase, type Base } from './base';
import { deVector, producto, type Camara } from './camara';

// Lo que comparten las pruebas de la cabeza: la base de verdad (la que se sirve con la web; las pruebas corren en Node) y una cámara a un brazo.

let cabeza: Promise<Base> | null = null;
export const laBase = (): Promise<Base> =>
  (cabeza ??= (async () => {
    const fs = (await import(/* @vite-ignore */ 'node:' + 'fs')) as { readFileSync(f: string): Uint8Array };
    const f = fs.readFileSync('public/figuras/busto-v1.bin');
    return leerBase(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer);
  })());

/** una foto de `lado` píxeles con la cabeza girada esos grados (+ = mira hacia su izquierda), a un brazo de distancia */
export function camaraA(giro: number, lado = 400, cabeceo = 0): Camara {
  const g = Math.PI / 180;
  const R = producto([1, 0, 0, 0, -1, 0, 0, 0, -1], producto(deVector([-cabeceo * g, 0, 0]), deVector([0, giro * g, 0])));
  return { R, t: [0, 0.1, 3.2], f: 1.5 * lado, u0: (lado - 1) / 2, v0: (lado - 1) / 2, ancho: lado, alto: lado };
}
