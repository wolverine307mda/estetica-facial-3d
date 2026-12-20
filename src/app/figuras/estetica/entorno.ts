import { InjectionToken, signal, type Signal } from '@angular/core';
import { borrarBusto, guardarBusto, leerBusto } from './busto/guardado';
import type { Busto } from './busto/tipos';
import { CLAVE_PLAN } from './plan';

// Lo que puede cambiar al meterla en otra app: dónde se guarda la cabeza y quién mide el relieve. De serie, una sola cabeza y solo en este navegador;
// para otra cosa, se da otro ENTORNO con `providers` (docs/04-integrar-en-tu-app.md).
export interface EntornoEstetica {
  /** la dirección del servidor que mide el relieve de la piel; vacía, no se usa ninguno. Lo que tiene que contestar está en docs/06-cara-del-paciente.md */
  readonly relieve: string;
  /** qué se hace con las imágenes y dónde se queda la cabeza: se lee antes de capturarla */
  readonly privacidad: string;
  /** dónde se guarda el plan de la cabeza que se ve */
  readonly plan: Signal<string>;
  /** si se ofrece guardar también las fotos con la cara, lo que se dice de ellas; vacío, no se ofrece (las sube cara/fotos-cara.ts a un servidor propio) */
  readonly fotos: string;
  /** la última cabeza que se vio */
  leer(): Promise<Busto | null>;
  /** Guarda la recién hecha (con sus fotos, si las hay); `retrato` la dibuja en pequeño. Si no puede, el mensaje del error se enseña tal cual. */
  guardar(b: Busto, retrato: () => Promise<Blob | null>, fotos?: string | null): Promise<void>;
  /** borra la que hay; sin esto, se borran en otro sitio */
  borrar?(): Promise<unknown>;
}

export const ENTORNO = new InjectionToken<EntornoEstetica>('dónde se guarda lo de Estética facial', {
  providedIn: 'root',
  factory: () => ({
    relieve: '',
    privacidad:
      'Las imágenes se procesan en este dispositivo y no se envían a ningún sitio. La cabeza terminada se queda solo en este navegador.',
    plan: signal(CLAVE_PLAN),
    fotos: '',
    leer: leerBusto,
    guardar: (b) =>
      guardarBusto(b).then(
        () => undefined,
        () => {
          throw new Error('La cara no cabe en el almacenamiento del navegador: se verá solo hasta que cierres la página.');
        },
      ),
    borrar: borrarBusto,
  }),
});
