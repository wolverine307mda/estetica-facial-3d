import type { Busto } from './tipos';

// La cabeza en un solo archivo, para guardarla fuera de este navegador y que al abrirla sea la misma: de unos
// 13 MB a 3 o 4. Los puntos van en enteros entre el mínimo y el máximo de cada eje (0,01 mm), con lo que cambia de uno al siguiente, que se comprime
// mejor; la piel en JPEG y el relieve en tres JPEG grises, uno por eje: en uno solo de color, el JPEG le quita la mitad del detalle.
//
// Lo que se abre puede haberlo subido cualquiera, así que se comprueba todo antes de usarlo: tamaños, índices y medidas de las imágenes.

/** con lo que empieza el archivo; el servidor no guarda otra cosa (Estetica/CarasEstetica.cs) */
const MARCA = [0x42, 0x55, 0x53, 0x31]; // «BUS1»
const TOPE_VERTICES = 400_000;
const TOPE_PELOS = 200_000;
const TOPE_ABIERTO = 64 * 1024 * 1024;
const TOPE_LADO = 4096;
const CALIDAD = 0.95;

/** por vértice: cuántos números y con cuántos bits basta */
const VERTICE = { pos: [3, 2], nor: [3, 2], canon: [3, 2], canonN: [3, 1], uv: [2, 2], pelo: [1, 1], barba: [1, 1], luz: [1, 1], fin: [1, 1] } as const;
type DeVertice = keyof typeof VERTICE;

type Suelto = Pick<Busto, 'v' | 'fecha' | 'fotos' | 'giros' | 'error' | 'espejo' | 'relieve'>;
interface Ficha extends Suelto {
  nv: number;
  ni: number;
  np: number;
  /** si los pelos llevan de qué tira es cada uno (los largos son varias curvas seguidas) */
  tramos?: boolean;
  /** el mínimo y el máximo de cada eje de cada cosa */
  cajas: Record<string, number[]>;
  ojos: (Omit<Busto['ojos'][number], 'luz'> & { luz: number })[];
  /** lo que ocupan la piel y los tres ejes del relieve (o ninguno) */
  imagenes: number[];
}

export class NoEsCabeza extends Error {
  constructor() {
    super('Este archivo no es una cabeza, o está dañado.');
  }
}

export async function embalar(b: Busto): Promise<Uint8Array<ArrayBuffer>> {
  const imagenes = [await aJpeg(b.color), ...(b.normal ? await relieveAJpeg(b.normal) : [])];
  return empaquetar(b, imagenes);
}

export async function desembalar(d: Uint8Array): Promise<Busto> {
  const { imagenes, ...b } = await abrirPaquete(d);
  const [color, ...ejes] = imagenes.map((x) => new Blob([x], { type: 'image/jpeg' }));
  return { ...b, color, normal: ejes.length ? await jpegARelieve(ejes) : null };
}

// ---------- el archivo: sin imágenes que dibujar, se prueba sin navegador ----------

export async function empaquetar(b: Busto, imagenes: Uint8Array[]): Promise<Uint8Array<ArrayBuffer>> {
  const cajas: Record<string, number[]> = {};
  const trozos: Uint8Array[] = [];
  const mete = (nombre: string, v: ArrayLike<number>, paso: number, bytes: number): void => {
    const r = aEnteros(v, paso, bytes);
    cajas[nombre] = r.caja;
    trozos.push(r.d);
  };
  for (const [k, [paso, bytes]] of Object.entries(VERTICE)) mete(k, b[k as DeVertice], paso, bytes);
  trozos.push(indicesABytes(b.idx));
  const m = b.mechones;
  mete('curva', m.curva, 9, 2);
  mete('ancho', m.ancho, 1, 1);
  trozos.push(new Uint8Array(m.nor.buffer, m.nor.byteOffset, m.nor.byteLength), m.color);
  if (m.tramo) trozos.push(m.tramo);
  b.ojos.forEach((o, i) => mete(`ojo${i}`, o.luz, 1, 1));

  const { v, fecha, fotos, giros, error, espejo, relieve } = b;
  const ficha: Ficha = {
    v, fecha, fotos, giros, error, espejo, relieve, cajas, nv: b.pos.length / 3, ni: b.idx.length, np: m.n, tramos: !!m.tramo,
    ojos: b.ojos.map((o) => ({ ...o, luz: o.luz.length })), imagenes: imagenes.map((x) => x.length),
  };
  const texto = new TextEncoder().encode(JSON.stringify(ficha));
  const geo = await porTubo(juntar([enBytes(texto.length), texto, ...trozos]), new CompressionStream('gzip'), Infinity);
  return juntar([new Uint8Array(MARCA), enBytes(geo.length), geo, ...imagenes]);
}

export async function abrirPaquete(d: Uint8Array): Promise<Omit<Busto, 'color' | 'normal'> & { imagenes: Uint8Array<ArrayBuffer>[] }> {
  const largo = (x: Uint8Array, i: number): number => new DataView(x.buffer, x.byteOffset, x.byteLength).getUint32(i, true);
  if (d.length < 64 || MARCA.some((x, i) => d[i] !== x)) throw new NoEsCabeza();
  const fin = 8 + largo(d, 4);
  if (fin > d.length) throw new NoEsCabeza();
  const geo = await porTubo(d.slice(8, fin), new DecompressionStream('gzip'), TOPE_ABIERTO).catch(() => {
    throw new NoEsCabeza();
  });
  const t = geo.length > 4 ? largo(geo, 0) : Infinity;
  if (t > 64 * 1024 || 4 + t > geo.length) throw new NoEsCabeza();
  const f = leerFicha(new TextDecoder().decode(geo.subarray(4, 4 + t)));

  let donde = 4 + t;
  const corta = (n: number): Uint8Array => {
    if (donde + n > geo.length) throw new NoEsCabeza();
    return geo.subarray(donde, (donde += n));
  };
  const saca = (nombre: string, cuantos: number, paso: number, bytes: number): Float32Array => deEnteros(corta(cuantos * paso * bytes), f.cajas[nombre], paso, bytes);
  const deVertice = Object.fromEntries(Object.entries(VERTICE).map(([k, [paso, bytes]]) => [k, saca(k, f.nv, paso, bytes)])) as Record<DeVertice, Float32Array>;
  const idx = bytesAIndices(corta(f.ni * 4));
  for (const i of idx) if (i >= f.nv) throw new NoEsCabeza();
  const mechones = { n: f.np, curva: saca('curva', f.np, 9, 2), ancho: saca('ancho', f.np, 1, 1), nor: new Int8Array(corta(f.np * 3)), color: corta(f.np * 6).slice(), tramo: f.tramos ? corta(f.np).slice() : undefined };
  const ojos = f.ojos.map((o, i) => ({ ...o, luz: saca(`ojo${i}`, o.luz, 1, 1) }));

  if (f.imagenes.reduce((s, n) => s + n, fin) !== d.length) throw new NoEsCabeza();
  let i = fin;
  const imagenes = f.imagenes.map((n) => d.slice(i, (i += n)));
  for (const x of imagenes) {
    const { ancho, alto } = medidasJpeg(x);
    if (ancho !== alto || ancho < 16 || ancho > TOPE_LADO) throw new NoEsCabeza();
  }
  const { v, fecha, fotos, giros, error, espejo, relieve } = f;
  return { v, fecha, fotos, giros, error, espejo, relieve, ...deVertice, idx, mechones, ojos, imagenes };
}

function leerFicha(texto: string): Ficha {
  const n = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
  const entero = (x: unknown, tope: number): x is number => n(x) && Number.isInteger(x) && x >= 0 && x <= tope;
  const lista = (x: unknown, largo = -1): x is number[] => Array.isArray(x) && x.every(n) && (largo < 0 || x.length === largo);
  let f: Ficha;
  try {
    f = JSON.parse(texto) as Ficha;
  } catch {
    throw new NoEsCabeza();
  }
  const bien =
    f?.v === 1 && entero(f.nv, TOPE_VERTICES) && f.nv > 2 && entero(f.ni, TOPE_VERTICES * 6) && f.ni % 3 === 0 && entero(f.np, TOPE_PELOS) && entero(f.fotos, 100) &&
    lista(f.giros) && n(f.error) && typeof f.espejo === 'boolean' && (f.relieve === undefined || typeof f.relieve === 'boolean') && (f.tramos === undefined || typeof f.tramos === 'boolean') && typeof f.fecha === 'string' && !Number.isNaN(Date.parse(f.fecha)) &&
    Array.isArray(f.ojos) && f.ojos.length <= 2 &&
    f.ojos.every((o) => [o.centro, o.mira, o.dentro, o.fuera, o.blanco].every((x) => lista(x, 3)) && n(o.radio) && n(o.iris) && n(o.pupila) && o.iris > 0 && o.radio > o.iris && entero(o.luz, 100_000)) &&
    !!f.cajas && [...Object.entries(VERTICE).map(([k, [paso]]) => [k, paso] as const), ['curva', 9] as const, ['ancho', 1] as const, ...f.ojos.map((_, i) => [`ojo${i}`, 1] as const)].every(([k, paso]) => lista(f.cajas[k], paso * 2)) &&
    lista(f.imagenes) && f.imagenes.every((x) => entero(x, 24 * 1024 * 1024)) && (f.imagenes.length === 1 || f.imagenes.length === 4);
  if (!bien) throw new NoEsCabeza();
  return f;
}

/** Cada eje por su lado: entero entre su mínimo y su máximo, y lo que cambia desde el anterior. Primero los bytes de abajo y luego los de arriba. */
function aEnteros(v: ArrayLike<number>, paso: number, bytes: number): { caja: number[]; d: Uint8Array } {
  const n = v.length / paso, tope = 256 ** bytes - 1, caja: number[] = [], d = new Uint8Array(v.length * bytes);
  for (let k = 0; k < paso; k++) {
    let a = Infinity, b = -Infinity;
    for (let i = k; i < v.length; i += paso) {
      a = Math.min(a, v[i]);
      b = Math.max(b, v[i]);
    }
    if (!n) a = b = 0;
    caja.push(a, b);
    const e = b > a ? tope / (b - a) : 0;
    for (let i = 0, antes = 0; i < n; i++) {
      const q = Math.round((v[i * paso + k] - a) * e), x = (q - antes) & tope;
      antes = q;
      d[k * n + i] = x;
      if (bytes === 2) d[v.length + k * n + i] = x >> 8;
    }
  }
  return { caja, d };
}

function deEnteros(d: Uint8Array, caja: number[], paso: number, bytes: number): Float32Array {
  const l = d.length / bytes, n = l / paso, tope = 256 ** bytes - 1, v = new Float32Array(l);
  for (let k = 0; k < paso; k++) {
    const a = caja[k * 2], e = (caja[k * 2 + 1] - a) / tope;
    for (let i = 0, q = 0; i < n; i++) {
      q = (q + d[k * n + i] + (bytes === 2 ? d[l + k * n + i] * 256 : 0)) & tope;
      v[i * paso + k] = a + q * e;
    }
  }
  return v;
}

/** Los triángulos: el salto desde el vértice anterior (los negativos, intercalados), en cuatro tandas de bytes. */
function indicesABytes(idx: Uint32Array): Uint8Array {
  const l = idx.length, d = new Uint8Array(l * 4);
  for (let i = 0, antes = 0; i < l; i++) {
    const s = idx[i] - antes, x = s < 0 ? -s * 2 - 1 : s * 2;
    antes = idx[i];
    for (let k = 0; k < 4; k++) d[k * l + i] = x >>> (k * 8);
  }
  return d;
}

function bytesAIndices(d: Uint8Array): Uint32Array {
  const l = d.length / 4, idx = new Uint32Array(l);
  for (let i = 0, antes = 0; i < l; i++) {
    const x = d[i] + d[l + i] * 256 + d[l * 2 + i] * 65536 + d[l * 3 + i] * 16777216;
    antes += x % 2 ? -(x + 1) / 2 : x / 2;
    idx[i] = antes;
  }
  return idx;
}

const enBytes = (n: number): Uint8Array => new Uint8Array(new Uint32Array([n]).buffer);

function juntar(xs: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const s = new Uint8Array(xs.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of xs) {
    s.set(x, i);
    i += x.length;
  }
  return s;
}

/** Pasa los bytes por el compresor (o al revés), parando si lo que sale no cabe: un archivo pequeño puede abrirse en gigas. */
async function porTubo(d: Uint8Array<ArrayBuffer>, t: CompressionStream | DecompressionStream, tope: number): Promise<Uint8Array<ArrayBuffer>> {
  const w = t.writable.getWriter();
  // sin esperarlo, que se atascaría; si los datos están mal, quien se queja es la lectura
  w.write(d).then(() => w.close()).catch(() => undefined);
  const r = (t.readable as ReadableStream<Uint8Array>).getReader();
  const s: Uint8Array[] = [];
  for (let n = 0; ; ) {
    const { done, value } = await r.read();
    if (done) return juntar(s);
    if ((n += value.length) > tope) {
      await r.cancel();
      throw new NoEsCabeza();
    }
    s.push(value);
  }
}

/** El ancho y el alto de un JPEG sin abrirlo: unas medidas disparatadas se comerían la memoria al dibujarlo. */
export function medidasJpeg(d: Uint8Array): { ancho: number; alto: number } {
  if (d[0] !== 0xff || d[1] !== 0xd8) throw new NoEsCabeza();
  for (let i = 2; i + 9 < d.length; ) {
    if (d[i] !== 0xff) throw new NoEsCabeza();
    const m = d[i + 1];
    if (m === 0xff) {
      i++;
      continue;
    }
    // SOF0–SOF15, menos las tablas que comparten números con ellos
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { alto: d[i + 5] * 256 + d[i + 6], ancho: d[i + 7] * 256 + d[i + 8] };
    i += 2 + d[i + 2] * 256 + d[i + 3];
  }
  throw new NoEsCabeza();
}

// ---------- las imágenes ----------

type Dibujo = { c: HTMLCanvasElement; g: CanvasRenderingContext2D };

/** La imagen en un lienzo, tal cual: sin tocar el color ni el alfa (en el relieve cada canal es una coordenada). */
async function dibujar(b: Blob): Promise<Dibujo> {
  const bm = await createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas');
  c.width = bm.width;
  c.height = bm.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bm, 0, 0);
  bm.close();
  return { c, g };
}

async function aBlob(c: HTMLCanvasElement, tipo: string): Promise<Blob> {
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, tipo, CALIDAD));
  if (!b) throw new Error('No se ha podido guardar la piel: puede que falte memoria.');
  return b;
}

const bytesDe = async (b: Blob): Promise<Uint8Array> => new Uint8Array(await b.arrayBuffer());

async function aJpeg(b: Blob): Promise<Uint8Array> {
  if (b.type === 'image/jpeg') return bytesDe(b); // ya vino de un archivo: otra vuelta solo le quitaría calidad
  const { c } = await dibujar(b);
  const s = await bytesDe(await aBlob(c, 'image/jpeg'));
  c.width = c.height = 0;
  return s;
}

async function relieveAJpeg(b: Blob): Promise<Uint8Array[]> {
  const { c, g } = await dibujar(b);
  const n = g.getImageData(0, 0, c.width, c.height);
  const gris = g.createImageData(c.width, c.height);
  const s: Uint8Array[] = [];
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < gris.data.length; i += 4) {
      gris.data[i] = gris.data[i + 1] = gris.data[i + 2] = n.data[i + k];
      gris.data[i + 3] = 255;
    }
    g.putImageData(gris, 0, 0);
    s.push(await bytesDe(await aBlob(c, 'image/jpeg')));
  }
  c.width = c.height = 0;
  return s;
}

async function jpegARelieve(ejes: Blob[]): Promise<Blob> {
  let junto: ImageData | null = null, ultimo: Dibujo | null = null;
  for (let k = 0; k < 3; k++) {
    ultimo = await dibujar(ejes[k]);
    const { data } = ultimo.g.getImageData(0, 0, ultimo.c.width, ultimo.c.height);
    junto ??= new ImageData(ultimo.c.width, ultimo.c.height);
    if (junto.data.length !== data.length) throw new NoEsCabeza();
    for (let i = 0; i < data.length; i += 4) {
      junto.data[i + k] = data[i];
      junto.data[i + 3] = 255;
    }
  }
  ultimo!.g.putImageData(junto!, 0, 0);
  const png = await aBlob(ultimo!.c, 'image/png');
  ultimo!.c.width = ultimo!.c.height = 0;
  return png;
}
