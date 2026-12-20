import { cargarBase } from './base';
import type { Peinado } from './peinado';
import { reconstruir, type FotoBusto, type Hecho } from './reconstruir';

// La reconstrucción en su propio hilo: son muchos segundos de cuentas y la pantalla tiene que seguir viva.

export interface Encargo {
  /** de dónde se baja la cabeza base */
  base: string;
  fotos: FotoBusto[];
  peinado?: Peinado;
  /** el lado de la imagen de la piel (calidad.ts) */
  lado?: number;
}

export type Entrega = Omit<Hecho, 'encaje' | 'base'>;
export type Noticia = { parte: number; que: string } | { hecho: Entrega } | { error: string };

addEventListener('message', async (e: MessageEvent<Encargo>) => {
  const di = (n: Noticia, transfer: Transferable[] = []): void => postMessage(n, { transfer });
  try {
    di({ parte: 0, que: 'Preparando la cabeza' });
    const b = await cargarBase(e.data.base);
    const { encaje: _encaje, base: _base, ...hecho } = reconstruir(b, e.data.fotos, { peinado: e.data.peinado, lado: e.data.lado, avisa: (parte, que) => di({ parte, que }) });
    // el alfa del color solo dice cuánto se ha visto cada punto: en la imagen final estorba
    for (let i = 3; i < hecho.color.length; i += 4) hecho.color[i] = 255;
    const m = hecho.mechones;
    const grandes = [hecho.pos, hecho.nor, hecho.uv, hecho.idx, hecho.canon, hecho.canonN, hecho.pelo, hecho.barba, hecho.luz, hecho.fin, hecho.color, hecho.normal, m.curva, m.ancho, m.nor, m.color, ...(m.tramo ? [m.tramo] : [])];
    di({ hecho }, [...new Set(grandes.map((x) => x.buffer as ArrayBuffer))]);
  } catch (x) {
    di({ error: x instanceof Error ? x.message : String(x) });
  }
});
