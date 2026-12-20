import type { Toma } from '../cara/coleccion';
import { crearDetector, escalar, type Deteccion } from '../cara/detector';
import { ARCHIVO_BASE } from './base';
import { calidad } from './calidad';
import { cajaCabeza, crearRecortador, MODELO_RECORTE, segmentar, soloEsta } from './mascara';
import type { NormalesRed } from './mapas';
import type { Encargo, Entrega, Noticia } from './obrero';
import type { FotoBusto } from './reconstruir';
import { cajaCara, hayRed, LADO_RED, pedirRelieve } from './red';
import type { Peinado } from './peinado';
import type { Busto } from './tipos';

// De las fotos elegidas al busto terminado: los puntos de la cara y el recorte del pelo y la ropa (aquí), el relieve de la piel (si hay un servidor
// que lo mida) y la reconstrucción (obrero.ts, en otro hilo).

export interface OpcionesHacer {
  /** las fotos están en espejo: se les da la vuelta antes de nada */
  espejo: boolean;
  /** la dirección del servidor que mide el relieve de la piel (entorno.ts); vacía, no se usa */
  relieve: string;
  /** cómo lleva el pelo; si no se dice, se mira en las fotos */
  peinado?: Peinado;
  senal: AbortSignal;
  avisa(parte: number, que: string): void;
}

/** lo que ocupa cada parte del trabajo en la barra */
const TRAMOS = { puntos: 0.04, recorte: 0.12, relieve: 0.24, obrero: 0.97 };

/** Baja por adelantado lo grande, mientras la persona se coloca: luego sale de la caché del navegador. */
export function precargar(): void {
  for (const u of [MODELO_RECORTE, ARCHIVO_BASE]) fetch(u).then((r) => r.arrayBuffer()).catch(() => undefined);
}

export async function hacerBusto(tomas: Toma[], { espejo, relieve: ruta, peinado, senal, avisa }: OpcionesHacer): Promise<Busto> {
  const respira = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r, 20)); // que se pinte el aviso antes de ocupar el hilo
    senal.throwIfAborted();
  };
  avisa(0, 'Buscando los rasgos de la cara');
  await respira();
  const caras = await puntosFinos(tomas, espejo, respira);
  avisa(TRAMOS.puntos, 'Separando el pelo, la piel y la ropa');
  await respira();
  const fotos = await recortar(caras, respira);
  if (ruta) avisa(TRAMOS.recorte, 'Midiendo el relieve de la piel');
  await medirRelieve(ruta, fotos, (p) => avisa(TRAMOS.recorte + p * (TRAMOS.relieve - TRAMOS.recorte), 'Midiendo el relieve de la piel'), senal);
  const relieve = ruta ? fotos.some((f) => f.redes.some((r) => r.n.length > 0)) : undefined;
  const h = await enOtroHilo({ base: new URL(ARCHIVO_BASE, document.baseURI).href, fotos, peinado, lado: calidad().lado }, (p, que) => avisa(TRAMOS.relieve + p * (TRAMOS.obrero - TRAMOS.relieve), que), senal);
  avisa(TRAMOS.obrero, 'Guardando la piel');
  const [color, normal] = [await aPng(h.color, h.lado), await aPng(h.normal, h.lado)];
  senal.throwIfAborted();
  const { pos, nor, uv, idx, canon, canonN, pelo, barba, luz, fin, ojos, mechones, giros, error, medidas } = h;
  return { v: 1, pos, nor, uv, idx, canon, canonN, pelo, barba, luz, fin, color, normal, ojos, mechones, giros, error, medidas, espejo, relieve, fotos: fotos.length, fecha: new Date().toISOString() };
}

interface Cara {
  lienzo: HTMLCanvasElement;
  d: Deteccion;
}

/** Los puntos otra vez, foto a foto: los del vídeo van suavizados en el tiempo y se quedan atrás cuando la cabeza gira. */
async function puntosFinos(tomas: Toma[], espejo: boolean, respira: () => Promise<void>): Promise<Cara[]> {
  const detector = await crearDetector('foto');
  try {
    const s: Cara[] = [];
    for (const { lienzo, cara } of tomas) {
      await respira();
      const { width: w, height: h } = lienzo;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      if (espejo) g.setTransform(-1, 0, 0, 1, w, 0);
      g.drawImage(lienzo, 0, 0);
      g.resetTransform();
      let d = detector.detectar(c, w, h);
      // muy de lado la primera búsqueda falla a veces: valen los puntos con los que se eligió
      if (!d && !espejo) d = escalar(cara, w, h);
      if (d) s.push({ lienzo: c, d });
    }
    if (!s.length) throw new Error('No se ha podido leer la cara en las fotos.');
    return s;
  } finally {
    detector.cerrar();
  }
}

async function recortar(caras: Cara[], respira: () => Promise<void>): Promise<FotoBusto[]> {
  const red = await crearRecortador();
  try {
    const s: FotoBusto[] = [];
    for (const { lienzo, d } of caras) {
      await respira();
      const { width: ancho, height: alto } = lienzo;
      const caja = cajaCabeza(d.uv, ancho, alto);
      const m = segmentar(red, lienzo, ancho, alto, caja);
      soloEsta(m.persona, ancho, alto, d.uv);
      const { data } = lienzo.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, ancho, alto);
      lienzo.width = lienzo.height = 0;
      s.push({ uv: d.uv, z: d.z, ancho, alto, persona: m.persona, pelo: m.pelo, ropa: m.ropa, redes: [], foto: { data, width: ancho, height: alto } });
    }
    return s;
  } finally {
    red.close();
  }
}

/** La cabeza entera y la cara más de cerca de cada foto. Sin red se queda solo el primer recorte, vacío: de él salen las siluetas. */
async function medirRelieve(ruta: string, fotos: FotoBusto[], avance: (p: number) => void, senal: AbortSignal): Promise<void> {
  const hay = await hayRed(ruta);
  let hechos = 0;
  for (const f of fotos) {
    const redes: NormalesRed[] = [];
    const cajas = [cajaCabeza(f.uv, f.ancho, f.alto), cajaCara(f.uv)];
    if (hay)
      for (const c of cajas) {
        senal.throwIfAborted();
        redes.push(await pedirRelieve(ruta, f.foto, c));
        avance(++hechos / (fotos.length * 2));
      }
    const buenas = redes.filter((r) => r.n.length);
    // la primera es la que da la silueta: si ha fallado, se queda sin relieve pero se queda
    f.redes = redes[0]?.n.length ? buenas : [{ n: [], lado: LADO_RED, caja: cajas[0] }, ...buenas];
  }
}

function enOtroHilo(encargo: Encargo, avisa: (parte: number, que: string) => void, senal: AbortSignal): Promise<Entrega> {
  return new Promise((si, no) => {
    const w = new Worker(new URL('./obrero', import.meta.url), { type: 'module' });
    const acaba = (f: () => void): void => {
      w.terminate();
      senal.removeEventListener('abort', corta);
      f();
    };
    const corta = (): void => acaba(() => no(senal.reason));
    senal.addEventListener('abort', corta);
    w.onerror = (e) => acaba(() => no(new Error(e.message || 'El cálculo se ha parado: puede que falte memoria. Prueba con menos fotos.')));
    w.onmessage = ({ data }: MessageEvent<Noticia>) => {
      if ('hecho' in data) acaba(() => si(data.hecho));
      else if ('error' in data) acaba(() => no(new Error(data.error)));
      else avisa(data.parte, data.que);
    };
    const partes = encargo.fotos.flatMap((f) => [f.persona, f.pelo, f.ropa, f.foto.data as Uint8ClampedArray]);
    w.postMessage(encargo, [...new Set(partes.map((x) => x.buffer as ArrayBuffer))]);
  });
}

async function aPng(d: Uint8ClampedArray, lado: number): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = c.height = lado;
  c.getContext('2d')!.putImageData(new ImageData(d as Uint8ClampedArray<ArrayBuffer>, lado, lado), 0, 0);
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  c.width = c.height = 0;
  if (!b) throw new Error('No se ha podido guardar la piel: puede que falte memoria.');
  return b;
}
