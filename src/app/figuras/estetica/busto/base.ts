// La cabeza de la que se parte: la media de miles de cabezas reales y cómo varían (GNM Head, de Google, licencia Apache 2.0; ver
// public/figuras/creditos.json). Está en un solo archivo hecho con herramientas/hacer-busto.ts y colocada en el marco de la
// escultura de porcelana (Y arriba, la cara hacia +Z, +X hacia la izquierda de la persona, 1 unidad ≈ 19 cm). Cada vértice sabe además a qué
// punto de la porcelana corresponde: así las zonas, las fronteras y el plan de tratamiento valen igual en la cara de cualquiera.

export interface Base {
  /** vértices de la piel y cuántos modos (formas de variar) hay: primero los de identidad, luego los de gesto */
  nv: number;
  nm: number;
  nIdentidad: number;
  /** la cabeza media, x y z seguidos */
  media: Float32Array;
  /** los modos, uno detrás de otro (nv · 3 cada uno), cada uno en desviaciones típicas */
  modos: Float32Array;
  /** lo que cuesta cada modo al ajustar (1 = una desviación típica cuesta 1) */
  costes: Float64Array;
  /** los cuadros de la piel y los mismos en triángulos, y sus aristas */
  cuadros: Uint32Array;
  idx: Uint32Array;
  aristas: Uint32Array;
  /** las coordenadas de la imagen (0–1, v hacia abajo) y los cuadros que las usan, en el mismo orden que `cuadros` */
  uv: Float32Array;
  cuadrosUv: Uint32Array;
  /** por vértice, su sitio en la porcelana y la normal que tiene allí */
  canon: Float32Array;
  canonN: Float32Array;
  /** por vértice, el que le corresponde al otro lado de la cara */
  espejo: Uint32Array;
  /** los 478 puntos de MediaPipe: tres vértices y sus pesos */
  puntosV: Uint32Array;
  puntosB: Float32Array;
  /** los triángulos de la malla de MediaPipe (468 puntos) */
  triPuntos: Uint32Array;
  /** máscaras por vértice, 0–1 */
  partes: Record<Parte, Float32Array>;
  ojos: [OjoBase, OjoBase];
}

/** cuero: donde crece el pelo; barba; oreja; labios; borde: el filo de los párpados; boca y cuencas: lo de dentro; cuello; lisa: piel sin pelo */
export type Parte = 'cuero' | 'barba' | 'oreja' | 'labios' | 'borde' | 'boca' | 'cuencas' | 'cuello' | 'hombros' | 'lisa' | 'ceja';

export interface OjoBase {
  /** el centro del globo en la cabeza media, su radio y cuánto se mueve con cada modo (3 por modo) */
  centro: [number, number, number];
  radio: number;
  modos: Float32Array;
  /** radio del iris, en la misma unidad */
  iris: number;
}

interface Seccion {
  n: string;
  t: 'f32' | 'i8' | 'i16' | 'u8' | 'u16' | 'u32';
  o: number;
  l: number;
}

const TIPOS = { f32: Float32Array, i8: Int8Array, i16: Int16Array, u8: Uint8Array, u16: Uint16Array, u32: Uint32Array };

/** Lee un archivo de secciones con nombre: «ZPB1», largo de la cabecera, cabecera en JSON y los datos (cada sección en múltiplos de 4). */
export function leerCaja(buf: ArrayBuffer): { meta: Record<string, unknown>; s: Record<string, ArrayLike<number> & { length: number }> } {
  const d = new DataView(buf);
  if (d.getUint32(0, true) !== 0x3142505a) throw new Error('El archivo de la cabeza no es del formato esperado');
  const n = d.getUint32(4, true);
  const cab = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))) as { meta: Record<string, unknown>; s: Seccion[] };
  const s: Record<string, ArrayLike<number> & { length: number }> = {};
  for (const x of cab.s) s[x.n] = new TIPOS[x.t](buf, 8 + n + x.o, x.l);
  return { meta: cab.meta, s };
}

/** La cabeza base a partir de su archivo. */
export function leerBase(buf: ArrayBuffer): Base {
  const { meta, s } = leerCaja(buf);
  const nv = meta['nv'] as number, nm = meta['nm'] as number;
  const q = meta['paso'] as number; // lo que vale una unidad de los enteros de 16 bits
  const media = Float32Array.from(s['media'], (x) => x * q);
  const canon = Float32Array.from(s['canon'], (x) => x * q);
  const modos = new Float32Array(nm * nv * 3);
  const m8 = s['modos'], esc = s['escalas'];
  for (let m = 0, o = 0; m < nm; m++) for (let i = 0; i < nv * 3; i++, o++) modos[o] = m8[o] * esc[m];
  const cuadros = Uint32Array.from(s['cuadros']);
  const idx = new Uint32Array((cuadros.length / 4) * 6);
  for (let c = 0; c < cuadros.length / 4; c++) idx.set([cuadros[c * 4], cuadros[c * 4 + 1], cuadros[c * 4 + 2], cuadros[c * 4], cuadros[c * 4 + 2], cuadros[c * 4 + 3]], c * 6);
  // las aristas de los cuadros y una diagonal: lo justo para que la malla no se pliegue
  const vistas = new Set<number>();
  const aristas: number[] = [];
  for (let t = 0; t < idx.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = idx[t + e], b = idx[t + ((e + 1) % 3)], k = a < b ? a * nv + b : b * nv + a;
      if (vistas.has(k)) continue;
      vistas.add(k);
      aristas.push(a, b);
    }
  const nombres = meta['partes'] as Parte[];
  const partes = {} as Record<Parte, Float32Array>;
  nombres.forEach((p, i) => (partes[p] = Float32Array.from({ length: nv }, (_, v) => s['partes'][i * nv + v] / 255)));
  const ojo = (k: 0 | 1): OjoBase => {
    const o = (meta['ojos'] as { centro: [number, number, number]; radio: number; iris: number }[])[k];
    return { ...o, modos: Float32Array.from({ length: nm * 3 }, (_, i) => s['ojos'][k * nm * 3 + i]) };
  };
  return {
    nv, nm, nIdentidad: meta['nIdentidad'] as number, media, modos, costes: Float64Array.from(s['costes']), cuadros, idx,
    aristas: Uint32Array.from(aristas), uv: Float32Array.from(s['uv'], (x) => x / 65535), cuadrosUv: Uint32Array.from(s['cuadrosUv']), canon,
    canonN: Float32Array.from(s['canonN'], (x) => x / 127), espejo: Uint32Array.from(s['espejo']),
    puntosV: Uint32Array.from(s['puntosV']), puntosB: Float32Array.from(s['puntosB']), triPuntos: Uint32Array.from(s['triPuntos']), partes,
    ojos: [ojo(0), ojo(1)],
  };
}

export const ARCHIVO_BASE = 'figuras/busto-v1.bin'; // relativo a <base href>: así funciona también en una subcarpeta (GitHub Pages)

export async function cargarBase(url = ARCHIVO_BASE): Promise<Base> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo bajar la cabeza base (${r.status})`);
  return leerBase(await r.arrayBuffer());
}
