import { computed, effect, signal, untracked, type Signal } from '@angular/core';
import {
  CLAVE_PLAN,
  PRODUCTO,
  dosisInicial,
  guardarPlan,
  leerPlan,
  nuevoId,
  numeros,
  planVacio,
  redondear,
  totales,
  type DatosPlan,
  type Herramienta,
  type MarcaPlan,
  type Plan,
} from './plan';
import type { ZonaId } from './zonas-ids';

/** lo que necesita una marca nueva de la escena: dónde está */
export interface Sitio {
  puntos: number[];
  normales: number[];
  zona: ZonaId | null;
}

// El plan en curso con sus señales: lo comparten la pantalla (que habla con la escena) y el panel del plan. Cada cambio de marcas se puede
// deshacer; los datos del paciente no (se escriben letra a letra). Se guarda solo en este navegador, con la clave que le den: si cambia (se ha
// puesto la cabeza de otra persona), se abre el suyo. Se crea dentro de un componente.
export class PlanEstado {
  readonly plan: ReturnType<typeof signal<Plan>>;
  readonly herramienta = signal<Herramienta>('punto');
  readonly producto = signal('toxina');
  /** las marcas nuevas, también en el otro lado de la cara */
  readonly espejo = signal(true);
  /** la cantidad de las marcas nuevas, si se ha cambiado la de serie (por producto y tipo) */
  readonly dosis = signal<Record<string, number>>({});

  readonly marcas = computed(() => this.plan().marcas);
  readonly totales = computed(() => totales(this.plan()));
  readonly numeros = computed(() => numeros(this.plan().marcas));
  readonly puedeDeshacer = signal(false);
  private historial: Plan[] = [];

  constructor(clave: Signal<string> = signal(CLAVE_PLAN)) {
    let abierta = clave();
    this.plan = signal(leerPlan(abierta));
    effect(() => {
      const c = clave(), p = this.plan();
      if (c === abierta) return guardarPlan(p, c);
      abierta = c;
      untracked(() => this.plan.set(leerPlan(c)));
      this.historial = [];
      this.puedeDeshacer.set(false);
    });
  }

  private cambiar(f: (p: Plan) => Plan): void {
    this.historial.push(this.plan());
    if (this.historial.length > 60) this.historial.shift();
    this.puedeDeshacer.set(true);
    this.plan.set(f(this.plan()));
  }

  deshacer(): void {
    const antes = this.historial.pop();
    if (antes) this.plan.set(antes);
    this.puedeDeshacer.set(this.historial.length > 0);
  }

  /** la cantidad con la que nace una marca del producto elegido */
  dosisNueva(tipo: MarcaPlan['tipo'], producto = this.producto()): number | null {
    const propia = this.dosis()[`${producto}:${tipo}`];
    return PRODUCTO[producto]?.unidad ? (propia ?? dosisInicial(producto, tipo)) : null;
  }

  ponerDosisNueva(tipo: MarcaPlan['tipo'], valor: number): void {
    if (!Number.isFinite(valor) || valor < 0) return;
    this.dosis.update((d) => ({ ...d, [`${this.producto()}:${tipo}`]: redondear(valor) }));
  }

  anadir(tipo: 'punto' | 'linea', sitio: Sitio): void {
    const m: MarcaPlan = {
      id: nuevoId(),
      tipo,
      producto: this.producto(),
      cantidad: this.dosisNueva(tipo),
      zona: sitio.zona,
      puntos: sitio.puntos.map((x) => Math.round(x * 1e4) / 1e4),
      normales: sitio.normales.map((x) => Math.round(x * 1e3) / 1e3),
      // en el centro de la cara (nariz, entrecejo, labios) el espejo caería encima: ahí va sola
      espejo: this.espejo() && Math.abs(sitio.puntos[0]) > 0.02,
    };
    this.cambiar((p) => ({ ...p, marcas: [...p.marcas, m] }));
  }

  /** marca la zona entera con el producto elegido; si ya lo estaba, la quita */
  alternarZona(zona: ZonaId): void {
    const producto = this.producto();
    const ya = this.plan().marcas.find((m) => m.tipo === 'zona' && m.zona === zona && m.producto === producto);
    if (ya) return this.borrar(ya.id);
    const m: MarcaPlan = {
      id: nuevoId(),
      tipo: 'zona',
      producto,
      cantidad: this.dosisNueva('zona'),
      zona,
      puntos: [],
      normales: [],
      espejo: false,
    };
    this.cambiar((p) => ({ ...p, marcas: [...p.marcas, m] }));
  }

  borrar(id: string): void {
    this.cambiar((p) => ({ ...p, marcas: p.marcas.filter((m) => m.id !== id) }));
  }

  ponerCantidad(id: string, valor: number): void {
    if (!Number.isFinite(valor) || valor < 0) return;
    this.cambiar((p) => ({
      ...p,
      marcas: p.marcas.map((m) => (m.id === id ? { ...m, cantidad: redondear(valor) } : m)),
    }));
  }

  ponerEspejo(id: string, si: boolean): void {
    this.cambiar((p) => ({ ...p, marcas: p.marcas.map((m) => (m.id === id ? { ...m, espejo: si } : m)) }));
  }

  ponerEnvase(producto: string, valor: number): void {
    if (!Number.isFinite(valor) || valor <= 0) return;
    this.plan.update((p) => ({ ...p, envases: { ...p.envases, [producto]: redondear(valor) } }));
  }

  ponerDatos(cambio: Partial<DatosPlan>): void {
    this.plan.update((p) => ({ ...p, datos: { ...p.datos, ...cambio } }));
  }

  /** un plan en blanco (el anterior se puede recuperar con «Deshacer») */
  nuevo(): void {
    this.cambiar((p) => ({ ...planVacio(), datos: { ...planVacio().datos, profesional: p.datos.profesional }, envases: p.envases }));
  }
}
