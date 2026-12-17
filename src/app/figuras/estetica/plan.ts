import type { ZonaId } from './zonas-ids';

// El plan de tratamiento (lo que en consulta se dibuja a boli sobre una cara en papel): puntos de pinchazo, líneas (retroinyecciones,
// hilos, vectores) y zonas enteras, cada uno con su producto y su cantidad. Aquí solo hay datos y cuentas; dibujarlos es cosa de escena.ts
// y el PDF, de informe.ts. Las dosis de partida son orientativas y se cambian en cada marca: el que manda es el profesional.

export type TipoMarca = 'punto' | 'linea' | 'zona';
export type Herramienta = 'mover' | TipoMarca | 'borrar';

export interface Producto {
  id: string;
  nombre: string;
  color: string;
  /** null = se marca sin cantidad (láser, peeling: importa dónde, no cuánto) */
  unidad: string | null;
  /** lo que lleva de partida cada marca nueva, según su tipo */
  dosis: Partial<Record<TipoMarca, number>>;
  /** el envase habitual, para contar cuántos hacen falta (se puede cambiar en el plan) */
  envase?: { cantidad: number; nombre: string };
  paso: number;
}

const p = (x: Producto): Producto => x;

export const PRODUCTOS: Producto[] = [
  p({ id: 'toxina', nombre: 'Toxina botulínica', color: '#3d7bff', unidad: 'U', dosis: { punto: 4, linea: 4, zona: 10 }, envase: { cantidad: 100, nombre: 'vial' }, paso: 1 }),
  p({ id: 'hialuronico', nombre: 'Ácido hialurónico', color: '#ff4f86', unidad: 'ml', dosis: { punto: 0.1, linea: 0.2, zona: 1 }, envase: { cantidad: 1, nombre: 'jeringa' }, paso: 0.05 }),
  p({ id: 'hidroxiapatita', nombre: 'Hidroxiapatita cálcica', color: '#f5a524', unidad: 'ml', dosis: { punto: 0.2, linea: 0.3, zona: 1.5 }, envase: { cantidad: 1.5, nombre: 'jeringa' }, paso: 0.1 }),
  p({ id: 'polilactico', nombre: 'Ácido poliláctico', color: '#a26bff', unidad: 'ml', dosis: { punto: 0.2, linea: 0.5, zona: 2 }, envase: { cantidad: 8, nombre: 'vial reconstituido' }, paso: 0.1 }),
  p({ id: 'polinucleotidos', nombre: 'Polinucleótidos', color: '#14b8a6', unidad: 'ml', dosis: { punto: 0.05, linea: 0.1, zona: 1 }, envase: { cantidad: 2, nombre: 'jeringa' }, paso: 0.05 }),
  p({ id: 'mesoterapia', nombre: 'Mesoterapia / skinbooster', color: '#4cc45a', unidad: 'ml', dosis: { punto: 0.05, linea: 0.1, zona: 1 }, envase: { cantidad: 2, nombre: 'vial' }, paso: 0.05 }),
  p({ id: 'prp', nombre: 'Plasma rico en plaquetas', color: '#d32f2f', unidad: 'ml', dosis: { punto: 0.1, linea: 0.2, zona: 2 }, paso: 0.1 }),
  p({ id: 'desoxicolico', nombre: 'Ácido desoxicólico', color: '#b8962e', unidad: 'ml', dosis: { punto: 0.2, linea: 0.2, zona: 2 }, envase: { cantidad: 2, nombre: 'vial' }, paso: 0.1 }),
  p({ id: 'hilos', nombre: 'Hilos tensores', color: '#ff7a1a', unidad: 'hilos', dosis: { punto: 1, linea: 1, zona: 4 }, paso: 1 }),
  p({ id: 'laser', nombre: 'Láser', color: '#e040c8', unidad: null, dosis: {}, paso: 1 }),
  p({ id: 'radiofrecuencia', nombre: 'Radiofrecuencia / microagujas', color: '#00a8e8', unidad: null, dosis: {}, paso: 1 }),
  p({ id: 'peeling', nombre: 'Peeling', color: '#8fbf2a', unidad: null, dosis: {}, paso: 1 }),
  p({ id: 'nota', nombre: 'Nota (sin producto)', color: '#3a3a40', unidad: null, dosis: {}, paso: 1 }),
];

export const PRODUCTO: Record<string, Producto> = Object.fromEntries(PRODUCTOS.map((x) => [x.id, x]));

export interface MarcaPlan {
  id: string;
  tipo: TipoMarca;
  producto: string;
  /** por punto o por línea (y por lado si va en espejo); en las zonas, el total de la zona. null = sin cantidad */
  cantidad: number | null;
  zona: ZonaId | null;
  /** x, y, z seguidos en el marco de la cabeza: uno en los puntos, el trazo en las líneas, nada en las zonas */
  puntos: number[];
  normales: number[];
  /** también en el otro lado de la cara (la cabeza es simétrica: basta cambiar el signo de x) */
  espejo: boolean;
  nota?: string;
}

export interface DatosPlan {
  paciente: string;
  profesional: string;
  fecha: string; // AAAA-MM-DD
  notas: string;
}

export interface Plan {
  datos: DatosPlan;
  marcas: MarcaPlan[];
  /** el tamaño de envase que usa la clínica, si no es el de serie */
  envases: Record<string, number>;
}

export const hoy = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const planVacio = (): Plan => ({
  datos: { paciente: '', profesional: '', fecha: hoy(), notas: '' },
  marcas: [],
  envases: {},
});

let cuenta = 0;
export const nuevoId = (): string => `m${Date.now().toString(36)}${(cuenta++).toString(36)}`;

/** cuántas veces cuenta una marca: las que van en espejo, dos */
export const veces = (m: MarcaPlan): number => (m.espejo && m.tipo !== 'zona' ? 2 : 1);

/** la cantidad con la que nace una marca de ese producto */
export function dosisInicial(producto: string, tipo: TipoMarca): number | null {
  const pr = PRODUCTO[producto];
  if (!pr?.unidad) return null;
  return pr.dosis[tipo] ?? pr.dosis.punto ?? 1;
}

/** redondea a lo que tiene sentido escribir (centésimas) */
export const redondear = (x: number): number => Math.round(x * 100) / 100;

/** «0,15 ml», «24 U», «3 hilos» */
export function cantidadTexto(x: number | null, unidad: string | null): string {
  if (x == null || !unidad) return '—';
  return `${redondear(x).toLocaleString('es-ES', { maximumFractionDigits: 2 })} ${unidad}`;
}

export interface Total {
  producto: Producto;
  marcas: number;
  /** puntos o líneas sueltos (contando el espejo) y zonas */
  pinchazos: number;
  total: number | null;
  envase: { cantidad: number; nombre: string } | null;
  envases: number | null;
}

/** lo que suma cada producto del plan, en el orden de la lista de productos */
export function totales(plan: Plan): Total[] {
  const out: Total[] = [];
  for (const pr of PRODUCTOS) {
    const suyas = plan.marcas.filter((m) => m.producto === pr.id);
    if (!suyas.length) continue;
    const total = pr.unidad
      ? redondear(suyas.reduce((s, m) => s + (m.cantidad ?? 0) * veces(m), 0))
      : null;
    const tam = plan.envases[pr.id] ?? pr.envase?.cantidad;
    const envase = pr.envase && tam ? { cantidad: tam, nombre: pr.envase.nombre } : null;
    out.push({
      producto: pr,
      marcas: suyas.length,
      pinchazos: suyas.reduce((s, m) => s + veces(m), 0),
      total,
      envase,
      // se redondea hacia arriba: un vial empezado es un vial que se abre
      envases: envase && total ? Math.ceil(total / envase.cantidad - 1e-9) : null,
    });
  }
  return out;
}

/** el número de cada marca en el dibujo y en la lista: por orden de creación */
export const numeros = (marcas: MarcaPlan[]): Map<string, number> =>
  new Map(marcas.map((m, i) => [m.id, i + 1]));

/** la misma marca al otro lado de la cara */
export const reflejar = (xs: number[]): number[] => xs.map((v, i) => (i % 3 === 0 ? -v : v));

export const CLAVE_PLAN = 'estetica-facial-plan-v1';

/** el plan en curso se guarda solo en este navegador (lleva el nombre del paciente: no sale del dispositivo) */
export function guardarPlan(plan: Plan, clave = CLAVE_PLAN): void {
  try {
    localStorage.setItem(clave, JSON.stringify(plan));
  } catch {
    /* sin espacio o en privado: se pierde al cerrar, nada más */
  }
}

export function leerPlan(clave = CLAVE_PLAN): Plan {
  try {
    const crudo = JSON.parse(localStorage.getItem(clave) ?? 'null') as Partial<Plan> | null;
    if (!crudo || !Array.isArray(crudo.marcas)) return planVacio();
    const base = planVacio();
    return {
      datos: { ...base.datos, ...(crudo.datos ?? {}) },
      marcas: crudo.marcas.filter(
        (m): m is MarcaPlan =>
          !!m && typeof m.id === 'string' && !!PRODUCTO[m.producto] && ['punto', 'linea', 'zona'].includes(m.tipo) && Array.isArray(m.puntos),
      ),
      envases: crudo.envases && typeof crudo.envases === 'object' ? crudo.envases : {},
    };
  } catch {
    return planVacio();
  }
}
