import { FICHAS, ZONAS, type Tipo } from './zonas-catalogo';
import { ZONAS_IDS, type ZonaId } from './zonas-ids';

// Buscar por lo que preocupa («arrugas», «flacidez»), por un tratamiento («bótox», «láser») o por un músculo, y saber en qué zonas
// se usa cada tratamiento. Todo es lógica pura sobre el catálogo: la pantalla solo pinta los pesos que salen de aquí.

export const sinTildes = (t: string): string =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// lo que la gente dice y el catálogo escribe de otra forma
const SINONIMOS: Record<string, string> = {
  botox: 'toxina',
  botulinica: 'toxina',
  hialuronico: 'acido hialuronico',
  relleno: 'relleno',
  rellenos: 'relleno',
  bolsas: 'bolsa',
  manchas: 'mancha',
  lunares: 'lesion',
  hilos: 'hilos',
  operacion: 'cirugia',
  quirurgico: 'cirugia',
  grasa: 'grasa',
  caida: 'caida',
  pelo: 'cabello',
  calvicie: 'alopecia',
  bruxismo: 'bruxismo',
};

/** cómo se llama cada tipo de tratamiento en pantalla */
export const NOMBRE_TIPO: Record<Tipo, string> = {
  neuromodulador: 'Neuromodulador',
  relleno: 'Relleno',
  bioestimulador: 'Bioestimulador',
  laser: 'Láser',
  aparatologia: 'Aparatología',
  peeling: 'Peeling',
  hilos: 'Hilos',
  mesoterapia: 'Mesoterapia',
  cirugia: 'Cirugía',
  cuidado: 'Cuidado',
};

/** las palabras sueltas de una búsqueda, ya sin tildes, sin las vacías y con su sinónimo del catálogo */
export function terminos(q: string): string[] {
  const vacias = new Set([
    'de',
    'la',
    'el',
    'los',
    'las',
    'en',
    'y',
    'con',
    'para',
    'por',
    'un',
    'una',
    'mi',
    'me',
    'que',
    'del',
    'al',
  ]);
  return sinTildes(q)
    .split(/[^a-z0-9ñ]+/)
    .filter((t) => t.length >= 3 && !vacias.has(t))
    .map((t) => SINONIMOS[t] ?? t.replace(/(es|s)$/, (m, _g, i) => (i >= 4 ? '' : m)));
}

const contiene = (texto: string, t: string): boolean => sinTildes(texto).includes(t);

export interface Coincidencia {
  id: ZonaId;
  /** 0–1: cuánto encaja (lo que más, 1) */
  peso: number;
  /** por qué sale: el texto del catálogo que coincide */
  motivo: string;
}

/** las zonas que encajan con la búsqueda, de más a menos; cada palabra tiene que aparecer en algún sitio de la zona */
export function buscar(q: string): Coincidencia[] {
  const ts = terminos(q);
  if (!ts.length) return [];
  const salida: Coincidencia[] = [];
  for (const id of ZONAS_IDS) {
    const z = ZONAS[id];
    let total = 0;
    let motivo = '';
    let todas = true;
    for (const t of ts) {
      let mejor = 0;
      let porQue = '';
      const probar = (texto: string, puntos: number): void => {
        if (puntos > mejor && contiene(texto, t)) {
          mejor = puntos;
          porQue = texto;
        }
      };
      probar(z.nombre, 4);
      probar(z.tecnico, 3);
      z.preocupaciones.forEach((p) => probar(p, 3));
      z.usos.forEach((u) => {
        const f = FICHAS[u.ficha];
        probar(f.nombre, 3);
        probar(NOMBRE_TIPO[f.tipo], 2);
        probar(u.para, 1);
      });
      z.anatomia.forEach((a) => probar(a, 2));
      probar(z.resumen, 1);
      if (!mejor) {
        todas = false;
        break;
      }
      total += mejor;
      if (!motivo) motivo = porQue;
    }
    // el nombre exacto gana a las zonas que solo lo mencionan («Labios» frente a «Labio superior»)
    if (todas && sinTildes(z.nombre) === sinTildes(q)) total += 5;
    if (todas) salida.push({ id, peso: total, motivo });
  }
  const max = Math.max(...salida.map((c) => c.peso), 1);
  return salida
    .map((c) => ({ ...c, peso: Math.max(0.35, c.peso / max) }))
    .sort((a, b) => b.peso - a.peso);
}

/** dónde se usa un tratamiento: 1 donde es el de referencia, 0,6 en el resto */
export function pesosDeFicha(ficha: string): Partial<Record<ZonaId, number>> {
  const pesos: Partial<Record<ZonaId, number>> = {};
  for (const id of ZONAS_IDS) {
    const uso = ZONAS[id].usos.find((u) => u.ficha === ficha);
    if (uso) pesos[id] = uso.destacado ? 1 : 0.6;
  }
  return pesos;
}

/** las fichas agrupadas por tipo, en el orden de menos a más invasivo, con cuántas zonas tiene cada una */
export function fichasPorTipo(): {
  tipo: Tipo;
  nombre: string;
  fichas: { id: string; nombre: string; zonas: number }[];
}[] {
  const grupos = new Map<
    Tipo,
    { id: string; nombre: string; zonas: number; intensidad: number }[]
  >();
  for (const [id, f] of Object.entries(FICHAS)) {
    const zonas = Object.keys(pesosDeFicha(id)).length;
    const lista = grupos.get(f.tipo) ?? [];
    lista.push({ id, nombre: f.nombre, zonas, intensidad: f.intensidad });
    grupos.set(f.tipo, lista);
  }
  return [...grupos.entries()]
    .map(([tipo, fichas]) => ({
      tipo,
      nombre: NOMBRE_TIPO[tipo],
      intensidad: Math.min(...fichas.map((f) => f.intensidad)),
      fichas: fichas
        .sort((a, b) => b.zonas - a.zonas || a.nombre.localeCompare(b.nombre, 'es'))
        .map(({ id, nombre, zonas }) => ({ id, nombre, zonas })),
    }))
    .sort((a, b) => a.intensidad - b.intensidad || a.nombre.localeCompare(b.nombre, 'es'))
    .map(({ tipo, nombre, fichas }) => ({ tipo, nombre, fichas }));
}

/** la zona siguiente o la anterior en el orden de arriba abajo (da la vuelta) */
export function vecina(id: ZonaId, paso: 1 | -1): ZonaId {
  const i = ZONAS_IDS.indexOf(id);
  return ZONAS_IDS[(i + paso + ZONAS_IDS.length) % ZONAS_IDS.length];
}
