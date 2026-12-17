import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { resolverColor } from '../../core/color-css';
import { ICONO_GIRAR, ICONO_PAUSA, guardarGiroSolo, leerGiroSolo } from '../comun';
import { informe } from './informe';
import { PlanEstado } from './plan-estado';
import { PlanBarra, PlanPanel } from './plan-panel';
import { NOMBRE_TIPO, buscar, fichasPorTipo, pesosDeFicha, vecina } from './busqueda';
import type { EscenaCara, Luz } from './escena';
import { AVISO, FICHAS, ZONAS, type Intensidad, type Uso, type Zona } from './zonas-catalogo';
import { ZONAS_IDS, type Tercio, type ZonaId } from './zonas-ids';
import { TERCIOS } from './zonas-malla';
import { loAproximado, type Busto } from './busto/tipos';
import { borrarBusto, guardarBusto, leerBusto } from './busto/guardado';
import { CapturaCara } from './cara/captura';

type Modo = 'zonas' | 'tratamientos' | 'proporciones' | 'plan';
type Estado = 'cargando' | 'listo' | 'fallo' | 'sin-3d';

const NOMBRE_TERCIO: Record<Tercio, string> = {
  cabeza: 'Cuero cabelludo',
  superior: 'Tercio superior',
  medio: 'Tercio medio',
  inferior: 'Tercio inferior',
  cuello: 'Cuello',
};
const INTENSIDAD: Record<Intensidad, string> = {
  1: 'Sin agujas',
  2: 'Mínimamente invasivo',
  3: 'Cirugía',
};
// lo que suele preguntar alguien en consulta: solo salen los que encuentran algo en el catálogo
const DUDAS = [
  'Arrugas',
  'Volumen',
  'Flacidez',
  'Manchas',
  'Ojeras',
  'Papada',
  'Cicatrices',
  'Caída del cabello',
];

/** las caras de los métodos anteriores se borran (son fotos de una persona: no se quedan olvidadas en el navegador) y se dice */
function retirarCaraVieja(): string {
  const viejas = ['estetica-facial-cara-v1', 'estetica-facial-cara-v2', 'estetica-facial-cara-v3'];
  try {
    if (!viejas.some((k) => localStorage.getItem(k))) return '';
    viejas.forEach((k) => localStorage.removeItem(k));
    return 'La cara del paciente se hace ahora de otra manera y se parece mucho más: vuelve a capturarla.';
  } catch {
    return '';
  }
}

// «Estética facial»: la cabeza en 3D en el centro; se gira, se acerca y, al tocar una zona, la cámara vuela hasta ella y el panel cuenta
// qué es, qué suele preocupar, qué músculos hay debajo y qué tratamientos se usan, de menos a más invasivo. Tres modos: por zonas, por
// tratamiento (pinta todas las zonas donde se usa) y proporciones (tercios y quintos). Se puede buscar por lo que preocupa y la cara
// enseña dónde. El cuarto modo, «Plan», es la hoja de tratamiento de consulta: se marcan pinchazos, líneas y zonas con su producto y su dosis
// y sale un PDF con la cara marcada y los viales. Con «reducir movimiento» no gira sola ni vuela: salta.
@Component({
  selector: 'app-estetica',
  imports: [RouterLink, PlanPanel, PlanBarra, CapturaCara],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './estetica.html',
  styleUrl: './estetica.css',
  host: { '(keydown)': 'tecla($event)' },
})
export class Estetica {
  private readonly lienzo = viewChild.required<ElementRef<HTMLCanvasElement>>('lienzo');
  private readonly etiqueta = viewChild.required<ElementRef<HTMLElement>>('etiqueta');
  private readonly globo = viewChild.required<ElementRef<HTMLElement>>('globo');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly captura = viewChild.required(CapturaCara);
  private readonly destruir = inject(DestroyRef);
  private escena: EscenaCara | null = null;

  protected readonly ids = ZONAS_IDS;
  protected readonly zonas = ZONAS;
  protected readonly fichas = FICHAS;
  protected readonly aviso = AVISO;
  protected readonly nombreTipo = NOMBRE_TIPO;
  protected readonly nombreTercio = NOMBRE_TERCIO;
  protected readonly intensidad = INTENSIDAD;
  protected readonly grupos = fichasPorTipo();
  protected readonly totalFichas = Object.keys(FICHAS).length;
  protected readonly totalUsos = ZONAS_IDS.reduce((n, id) => n + ZONAS[id].usos.length, 0);
  protected readonly dudas = DUDAS.filter((d) => buscar(d).length > 0);
  protected readonly porTercio = (['cabeza', 'superior', 'medio', 'inferior', 'cuello'] as Tercio[])
    .map((t) => ({ tercio: t, zonas: ZONAS_IDS.filter((id) => ZONAS[id].tercio === t) }))
    .filter((g) => g.zonas.length);

  protected readonly estado = signal<Estado>('cargando');
  protected readonly modo = signal<Modo>('zonas');
  protected readonly sel = signal<ZonaId | null>(null);
  protected readonly hover = signal<ZonaId | null>(null);
  protected readonly ficha = signal<string | null>(null);
  protected readonly consulta = signal('');
  protected readonly luz = signal<Luz>('estudio');
  protected readonly mapa = signal(false); // el mapa de todas las fronteras, a demanda: de serie la cara se ve limpia
  protected readonly recorrido = signal(false);
  /** el giro solo de la cabeza cuando no se toca nada; se recuerda (lo comparten todas las figuras) */
  protected readonly giroSolo = signal(leerGiroSolo());
  protected readonly iconoPausa = ICONO_PAUSA;
  protected readonly iconoGirar = ICONO_GIRAR;
  protected readonly abierto = signal<string | null>(null); // el tratamiento desplegado en el panel
  /** el plan de tratamiento (modo «Plan») */
  protected readonly plan = new PlanEstado();
  protected readonly generando = signal(false);
  /** el busto del paciente (hecho con su vídeo o sus fotos), si lo hay; se guarda en este navegador */
  protected readonly caraPaciente = signal<Busto | null>(null);
  /** se puede comparar con la cabeza de porcelana sin perder la cara */
  protected readonly verCara = signal(true);
  /** la cara del paciente en arcilla, sin su piel: para fijarse solo en la forma */
  protected readonly arcilla = signal(false);
  protected readonly conPaciente = computed(() => !!this.caraPaciente() && this.verCara());
  protected readonly poniendoCara = signal(false);
  protected readonly avisoCara = signal(retirarCaraVieja());
  private colaCara: Promise<void> = Promise.resolve();
  protected readonly enPlan = computed(() => this.modo() === 'plan');
  protected readonly quieto =
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  protected readonly zona = computed<Zona | null>(() => {
    const id = this.sel();
    return id ? ZONAS[id] : null;
  });
  protected readonly coincidencias = computed(() => buscar(this.consulta()));
  protected readonly zonasFicha = computed(() => {
    const f = this.ficha();
    return f ? ZONAS_IDS.filter((id) => ZONAS[id].usos.some((u) => u.ficha === f)) : [];
  });
  /** los pesos que tiñen la cara: la búsqueda manda; si no, el tratamiento elegido */
  private readonly pesos = computed<Partial<Record<ZonaId, number>>>(() => {
    const c = this.coincidencias();
    if (c.length) return Object.fromEntries(c.map((x) => [x.id, x.peso]));
    if (this.modo() === 'tratamientos' && this.ficha()) return pesosDeFicha(this.ficha()!);
    return {};
  });
  /** las proporciones de la cabeza que se ve: lo que ocupa cada tercio del total */
  protected readonly tercios = signal(repartoTercios([TERCIOS.trichion, TERCIOS.glabela, TERCIOS.subnasale, TERCIOS.menton]));

  constructor() {
    if (this.avisoCara()) setTimeout(() => this.avisoCara.set(''), 12000); // tapa los mandos: se quita solo
    // la escena refleja el estado: qué se resalta, qué luz y si gira sola
    effect(() => {
      const m = {
        hover: this.hover(),
        sel: this.sel(),
        pesos: this.pesos(),
        bordes: this.mapa(),
        proporciones: this.modo() === 'proporciones',
      };
      this.escena?.marcar(m);
    });
    // el plan: las marcas se ven solo en su modo y cada herramienta cambia qué hace tocar la cara
    // (las señales se leen antes de mirar la escena: con «escena?.» delante no se leerían y el efecto no volvería a saltar)
    effect(() => {
      const marcas = this.plan.marcas();
      const visible = this.enPlan();
      this.escena?.plan(marcas, visible);
    });
    effect(() => {
      const h = this.enPlan() ? this.plan.herramienta() : 'mover';
      this.escena?.herramienta(h);
    });
    effect(() => {
      const luz = this.luz();
      this.escena?.luz(luz);
    });
    effect(() => {
      const gira =
        this.giroSolo() &&
        !this.sel() &&
        !this.recorrido() &&
        this.modo() !== 'proporciones' &&
        this.modo() !== 'plan';
      this.escena?.girar(gira);
    });
    effect(() => guardarGiroSolo(this.giroSolo()));
    // la cara del paciente sobre la cabeza (o la de porcelana)
    effect(() => {
      const c = this.verCara() ? this.caraPaciente() : null;
      if (this.escena) this.ponerEnEscena(c);
    });
    effect(() => {
      const si = this.arcilla();
      this.escena?.arcilla(si);
    });
    leerBusto()
      .then((b) => {
        if (b && !this.caraPaciente()) this.caraPaciente.set(b);
      })
      .catch(() => undefined); // sin almacenamiento (ventana privada): se empieza con la porcelana
    // la cámara va a la zona elegida, o vuelve a la vista general
    effect(() => {
      const id = this.sel();
      untracked(() => this.escena?.enfocar(id));
    });
    // el recorrido guiado: una zona cada pocos segundos, de arriba abajo
    effect((alLimpiar) => {
      if (!this.recorrido()) return;
      if (!untracked(this.sel)) this.sel.set(ZONAS_IDS[0]);
      const t = setInterval(() => this.sel.update((id) => vecina(id ?? ZONAS_IDS[0], 1)), 5200);
      alLimpiar(() => clearInterval(t));
    });

    afterNextRender(() => {
      let vivo = true;
      this.destruir.onDestroy(() => {
        vivo = false;
        this.escena?.liberar();
        this.escena = null;
      });
      const canvas = this.lienzo().nativeElement;
      const estilo = getComputedStyle(canvas);
      Promise.all([
        import('three'),
        import('three/examples/jsm/controls/OrbitControls.js'),
        import('./escena'),
      ])
        .then(async ([T, { OrbitControls }, { montarCara }]) => {
          if (!vivo) return;
          const escena = await montarCara(T, OrbitControls, canvas, {
            acento: resolverColor(estilo.getPropertyValue('--brand'), '#3fb6ff'),
            linea: resolverColor(estilo.getPropertyValue('--soft'), '#8d979e'),
            quieto: this.quieto,
            etiqueta: this.etiqueta().nativeElement,
            globo: this.globo().nativeElement,
            alPasar: (id) => this.hover.set(id),
            alTocar: (id) => this.tocar(id),
            alPunto: (g) => this.plan.anadir('punto', { puntos: g.pos, normales: g.nor, zona: g.zona }),
            alTrazo: (t) => this.plan.anadir('linea', t),
            alBorrar: (id) => this.plan.borrar(id),
            alListo: () => this.estado.set('listo'),
          });
          if (!vivo) return escena.liberar();
          this.escena = escena;
          escena.luz(this.luz());
          escena.girar(this.giroSolo() && !this.sel() && !this.enPlan());
          escena.plan(this.plan.marcas(), this.enPlan());
          escena.herramienta(this.enPlan() ? this.plan.herramienta() : 'mover');
          escena.marcar({
            hover: null,
            sel: this.sel(),
            pesos: this.pesos(),
            bordes: this.mapa(),
            proporciones: this.modo() === 'proporciones',
          });
          if (this.sel()) escena.enfocar(this.sel());
          if (this.caraPaciente() && this.verCara()) this.ponerEnEscena(this.caraPaciente());
        })
        .catch((e: unknown) => {
          if (vivo)
            this.estado.set((e as Error)?.constructor?.name === 'SinWebGL' ? 'sin-3d' : 'fallo');
        });
    });
  }

  /** pone (o quita) la cara en la escena, en orden: si se pide otra antes de acabar, va detrás */
  private ponerEnEscena(c: Busto | null): void {
    const escena = this.escena;
    if (!escena) return;
    this.poniendoCara.set(!!c);
    this.colaCara = this.colaCara
      .then(() => escena.busto(c))
      .then(() => this.tercios.set(repartoTercios(escena.tercios())))
      .catch(() => {
        this.avisoCara.set('No se pudo poner la cara del paciente.');
        setTimeout(() => this.avisoCara.set(''), 5000);
      })
      .finally(() => this.poniendoCara.set(false));
  }

  protected abrirCaptura(): void {
    this.captura().abrir();
  }

  /** la cara recién hecha: se ve de frente y se guarda (si cabe en el almacenamiento del navegador) */
  protected async caraLista(c: Busto): Promise<void> {
    this.caraPaciente.set(c);
    this.verCara.set(true);
    this.arcilla.set(false);
    const falta = loAproximado(c);
    this.avisoCara.set(falta);
    if (falta) setTimeout(() => this.avisoCara() === falta && this.avisoCara.set(''), 9000);
    if (!this.sel()) this.escena?.enfocar(null);
    try {
      await guardarBusto(c);
    } catch {
      this.avisoCara.set('La cara no cabe en el almacenamiento del navegador: se verá solo hasta que cierres la página.');
      setTimeout(() => this.avisoCara.set(''), 6000);
    }
  }

  protected quitarCara(): void {
    this.caraPaciente.set(null);
    this.arcilla.set(false);
    borrarBusto().catch(() => {
      this.avisoCara.set('No se ha podido borrar la cara de este navegador: inténtalo otra vez.');
      setTimeout(() => this.avisoCara.set(''), 6000);
    });
  }

  /** tocar la cara: elige la zona (o la suelta si se toca fuera); cualquier toque para el recorrido */
  protected tocar(id: ZonaId | null): void {
    this.recorrido.set(false);
    if (this.enPlan()) {
      // en el plan, con la herramienta «zona» se marca la zona entera; con «mover», tocar no hace nada
      if (id && this.plan.herramienta() === 'zona') this.plan.alternarZona(id);
      return;
    }
    if (this.modo() === 'proporciones' && id) this.modo.set('zonas');
    this.elegir(id);
  }

  protected elegir(id: ZonaId | null): void {
    this.abierto.set(null);
    this.sel.set(id);
    if (id)
      this.panel()?.nativeElement.scrollTo({ top: 0, behavior: this.quieto ? 'auto' : 'smooth' });
  }

  protected cambiarModo(m: Modo): void {
    this.modo.set(m);
    this.recorrido.set(false);
    if (m !== 'tratamientos') this.ficha.set(null);
    if (m === 'proporciones' || m === 'plan') this.sel.set(null);
    if (m === 'plan') {
      this.consulta.set('');
      this.mapa.set(false);
      this.escena?.enfocar(null, true); // de frente, como la hoja de papel de consulta
    }
  }

  /** el PDF del plan: tres fotos de la cara marcada, los totales y el detalle; se hace aquí mismo, sin pasar por el servidor */
  protected async descargarPdf(): Promise<void> {
    if (!this.escena || this.generando()) return;
    this.generando.set(true);
    try {
      const fotos = await this.escena.fotos(this.plan.numeros(), '#f4f2ee');
      const bytes = informe(this.plan.plan(), fotos, (id) => ZONAS[id].nombre, this.conPaciente());
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      const d = this.plan.plan().datos;
      const nombre = d.paciente
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .toLowerCase();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `plan-tratamiento${nombre ? '-' + nombre : ''}-${d.fecha}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } finally {
      this.generando.set(false);
    }
  }

  /** «¿dónde más se usa?»: pasa al modo tratamiento con esa ficha */
  protected verFicha(ficha: string): void {
    this.consulta.set('');
    this.modo.set('tratamientos');
    this.ficha.set(ficha);
    this.sel.set(null);
  }

  protected buscarDuda(d: string): void {
    this.consulta.set(this.consulta() === d ? '' : d);
    this.sel.set(null);
  }

  protected alternarRecorrido(): void {
    const si = !this.recorrido();
    if (si) this.cambiarModo('zonas');
    this.recorrido.set(si);
    if (!si) this.sel.set(null);
  }

  protected restablecer(): void {
    this.recorrido.set(false);
    if (this.enPlan()) return this.escena?.enfocar(null, true); // en el plan solo se recoloca la cámara: el modo y las marcas se quedan
    this.consulta.set('');
    this.ficha.set(null);
    this.modo.set('zonas');
    this.sel.set(null);
    this.escena?.enfocar(null);
  }

  protected async guardarImagen(): Promise<void> {
    const fondo = resolverColor(
      getComputedStyle(this.lienzo().nativeElement).getPropertyValue('--fondo-escena') ||
        'var(--fondo)',
      '#0b0b0d',
    );
    const blob = await this.escena?.foto(fondo);
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `estetica-facial-${this.sel() ?? 'vista'}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  protected tecla(e: KeyboardEvent): void {
    if (this.enPlan() && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !(e.target as HTMLElement).closest('input, textarea')) {
      this.plan.deshacer();
      e.preventDefault();
      return;
    }
    if ((e.target as HTMLElement).closest('input, textarea')) {
      if (e.key === 'Escape') this.consulta.set('');
      return;
    }
    const id = this.sel();
    if (e.key === 'Escape' && (id || this.consulta() || this.ficha())) {
      this.restablecer();
      e.preventDefault();
    } else if (
      id &&
      (e.key === 'ArrowRight' || e.key === 'ArrowDown') &&
      !(e.target as HTMLElement).closest('.zonas-lista')
    ) {
      this.recorrido.set(false);
      this.elegir(vecina(id, 1));
      e.preventDefault();
    } else if (
      id &&
      (e.key === 'ArrowLeft' || e.key === 'ArrowUp') &&
      !(e.target as HTMLElement).closest('.zonas-lista')
    ) {
      this.recorrido.set(false);
      this.elegir(vecina(id, -1));
      e.preventDefault();
    }
  }

  protected siguiente(paso: 1 | -1): void {
    const id = this.sel();
    if (!id) return;
    this.recorrido.set(false);
    this.elegir(vecina(id, paso));
  }

  protected numero(id: ZonaId): string {
    return String(ZONAS_IDS.indexOf(id) + 1).padStart(2, '0');
  }

  protected motivo(id: ZonaId): string | null {
    return this.coincidencias().find((c) => c.id === id)?.motivo ?? null;
  }

  protected usoDe(id: ZonaId, ficha: string): Uso | undefined {
    return ZONAS[id].usos.find((u) => u.ficha === ficha);
  }

  protected puntos(n: Intensidad): number[] {
    return [1, 2, 3].map((i) => (i <= n ? 1 : 0));
  }
}

/** lo que ocupa cada tercio, en %, a partir de las alturas de sus cuatro líneas */
function repartoTercios([a, b, c, d]: number[]): number[] {
  return [a - b, b - c, c - d].map((x) => Math.round((x / (a - d)) * 100));
}
