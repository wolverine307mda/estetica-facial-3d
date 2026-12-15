// Las zonas de la cara que se pueden tocar en «Estética facial». Las simétricas (pómulos, sienes…) son una sola zona con los dos lados.
// El orden es el de arriba abajo: así salen en la lista y en el recorrido guiado.
export const ZONAS_IDS = [
  'cuero-cabelludo',
  'frente',
  'sienes',
  'entrecejo',
  'cejas',
  'parpados',
  'patas-gallo',
  'ojeras',
  'nariz',
  'pomulos',
  'mejillas',
  'surcos',
  'orejas',
  'peribucal',
  'labios',
  'marioneta',
  'menton',
  'maseteros',
  'mandibula',
  'papada',
  'cuello',
] as const;

export type ZonaId = (typeof ZONAS_IDS)[number];

export type Tercio = 'cabeza' | 'superior' | 'medio' | 'inferior' | 'cuello';
