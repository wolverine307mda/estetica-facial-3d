// Cuánto detalle se pide según el equipo: un PC con memoria de sobra hace la piel a 4096 píxeles y guarda las fotos más grandes; el móvil se queda en lo
// de siempre, porque una piel de 4096 necesita más de 1 GB mientras se hace y el navegador del iPhone se rinde antes.

export interface Calidad {
  /** el lado de la imagen de la piel y del relieve fino */
  lado: number;
  /** el alto que se quiere para la cara en cada foto y lo más largo que puede ser una foto guardada */
  altoCara: number;
  largoFoto: number;
}

const NORMAL: Calidad = { lado: 2048, altoCara: 950, largoFoto: 3200 };
const ALTA: Calidad = { lado: 4096, altoCara: 1500, largoFoto: 4800 };

/** ¿es un PC con memoria de sobra? Solo Chrome y Edge dicen cuánta tiene (en GB, hasta 8): sin saberlo, se queda en lo normal. */
export function esPotente(nav: { userAgent: string; deviceMemory?: number } = navigator as Navigator & { deviceMemory?: number }): boolean {
  return !/iPhone|iPad|iPod|Android|Mobile/i.test(nav.userAgent) && (nav.deviceMemory ?? 0) >= 8;
}

export const calidad = (potente = esPotente()): Calidad => (potente ? ALTA : NORMAL);
