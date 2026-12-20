import { HttpErrorResponse, type HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type { Peinado } from '../busto/peinado';

// Las fotos con las que se hizo una cara, si se pide guardarlas: las imágenes elegidas (no el vídeo entero), tal como se usaron, y cómo se hizo.
// Sirven para rehacerla con una versión nueva sin volver a hacer la captura, y para probar con caras de verdad cuando algo sale mal. Hace falta un
// servidor propio que las guarde (POST /api/estetica/fotos): de serie no lo hay, y entorno.ts ni lo ofrece.

export interface FotosCara {
  imagenes: Blob[];
  /** eran selfies en espejo */
  espejo: boolean;
  peinado?: Peinado;
}

/** las imágenes elegidas, en JPEG casi sin pérdida: lo que haga falta para rehacerla tiene que seguir ahí */
export async function aFotos(
  lienzos: HTMLCanvasElement[],
  espejo: boolean,
  peinado?: Peinado,
): Promise<FotosCara> {
  if (lienzos.some((c) => !c.width || !c.height))
    throw new Error('las imágenes ya se habían soltado de la memoria.');
  const imagenes = await Promise.all(
    lienzos.map(
      (c) =>
        new Promise<Blob>((si, no) =>
          c.toBlob(
            (b) =>
              b
                ? si(b)
                : no(new Error('No se han podido preparar las fotos: puede que falte memoria.')),
            'image/jpeg',
            0.92,
          ),
        ),
    ),
  );
  return { imagenes, espejo, peinado };
}

/** como las espera el servidor: un formulario con cada foto, el espejo y el peinado */
export function formulario(f: FotosCara): FormData {
  const d = new FormData();
  f.imagenes.forEach((b, i) => d.append('foto', b, `foto-${i + 1}.jpg`));
  d.append('espejo', String(f.espejo));
  if (f.peinado) d.append('peinado', f.peinado);
  return d;
}

/** de nuevo como archivos, para pasarlas por la captura igual que unas fotos subidas */
export const comoArchivos = (f: FotosCara): File[] =>
  f.imagenes.map((b, i) => new File([b], `foto ${i + 1}.jpg`, { type: 'image/jpeg' }));

/** Las sube al servidor antes de hacer la cara: si no llegan, la cara no se hace. Devuelve el número con el que se pegan a ella al guardarla. */
export async function subirFotos(http: HttpClient, f: FotosCara): Promise<string> {
  try {
    return (
      await firstValueFrom(http.post<{ fotos: string }>('/api/estetica/fotos', formulario(f)))
    ).fotos;
  } catch (e) {
    throw new Error(
      `no se han podido guardar las fotos en el equipo, así que la cara no se hace: ${motivo(e)}`,
    );
  }
}

/** el motivo exacto, aunque sea técnico: es lo que hace falta para arreglarlo */
export function motivo(e: unknown): string {
  if (!(e instanceof HttpErrorResponse)) return e instanceof Error ? e.message : String(e);
  if (e.error?.mensaje) return e.error.mensaje as string;
  if (e.status === 0) return 'se cortó la conexión mientras se subían.';
  if (e.status === 401) return 'la sesión ha caducado: vuelve a entrar.';
  return `el equipo respondió ${e.status}.`;
}
