import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { resolverColor } from '../../core/color-css';
import { ICONO_GIRAR, ICONO_PAUSA, guardarGiroSolo, leerGiroSolo } from '../comun';
import { ENTORNO } from './entorno';
import { informe } from './informe';
import { PlanEstado } from './plan-estado';
import { PlanBarra, PlanPanel } from './plan-panel';
import { NOMBRE_TIPO, buscar, fichasPorTipo, pesosDeFicha, vecina } from './busqueda';
import type { EscenaCara, Luz } from './escena';
import { AVISO, FICHAS, ZONAS, type Intensidad, type Uso, type Zona } from './zonas-catalogo';
import { ZONAS_IDS, type Tercio, type ZonaId } from './zonas-ids';
import { TERCIOS } from './zonas-malla';
import { loAproximado, type Busto } from './busto/tipos';
import { CapturaCara, type CaraHecha } from './cara/captura';
import type { FotosCara } from './cara/fotos-cara';

type Modo = 'zonas' | 'tratamientos' | 'proporciones' | 'plan';
type Estado = 'cargando' | 'listo' | 'fallo' | 'sin-3d';
type Piel = 'piel' | 'arcilla' | 'porcelana';

const MODOS: { id: Modo; nombre: string; icono: string }[] = [
  {
    id: 'zonas',
    nombre: 'Zonas',
    icono:
      'M12 3c-4.2 0-7 2.6-7 6.6C5 15 8.6 21 12 21s7-6 7-11.4C19 5.6 16.2 3 12 3zM9 10.5h.01M15 10.5h.01M10 16h4',
  },
  {
    id: 'tratamientos',
    nombre: 'Tratamientos',
    icono: 'M17 3l4 4M19 5l-3 3M14 6l4 4-8 8H6v-4zM6 18l-3 3M9.5 10.5l2 2M12 8l2 2',
  },
  {
    id: 'proporciones',
    nombre: 'Proporciones',
    icono:
      'M12 3c-4.2 0-7 2.6-7 6.6C5 15 8.6 21 12 21s7-6 7-11.4C19 5.6 16.2 3 12 3zM2.5 9h19M2.5 15h19',
  },
  {
    id: 'plan',
    nombre: 'Plan',
    icono:
      'M8 4H6a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1h-2M9 2.5h6v3H9zM9 11h6M9 15h4',
  },
];
const LUCES: { id: Luz; nombre: string; pista: string }[] = [
  { id: 'estudio', nombre: 'Estudio', pista: 'Luz de estudio' },
  { id: 'rasante', nombre: 'Rasante', pista: 'Luz rasante: marca el relieve' },
  { id: 'clinica', nombre: 'Clínica', pista: 'Luz clínica, plana' },
];
const PIELES: { id: Piel; nombre: string; pista: string }[] = [
  { id: 'piel', nombre: 'Piel', pista: 'La cara con su piel' },
  { id: 'arcilla', nombre: 'Arcilla', pista: 'Solo la forma, sin la piel' },
  { id: 'porcelana', nombre: 'Porcelana', pista: 'La cabeza de siempre, para comparar' },
];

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
const CLAVE_PISTA = 'estetica-facial-pista';
const CLAVE_LLENA = 'estetica-facial-llena';
const CLAVE_CERRADOS = 'estetica-facial-ojos-cerrados';
const pausa = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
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
  host: {
    '(keydown)': 'tecla($event)',
    '(window:resize)': 'medirLlena()',
    '[class.aparte]': 'aparte()',
    '[class.llena]': 'llena()',
  },
})
export class Estetica {
  /** llena la ventana y lleva la cabecera de quien la pone (se le da con los huecos «marca» y «acciones») */
  readonly aparte = input(false, { transform: booleanAttribute });
  /** lo que se está esperando fuera (abrir una cara, guardarla): se dice sobre la cabeza */
  readonly espera = input('');

  protected readonly entorno = inject(ENTORNO);
  private readonly lienzo = viewChild.required<ElementRef<HTMLCanvasElement>>('lienzo');
  private readonly etiqueta = viewChild.required<ElementRef<HTMLElement>>('etiqueta');
  private readonly globo = viewChild.required<ElementRef<HTMLElement>>('globo');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly captura = viewChild.required(CapturaCara);
  private readonly escenario = viewChild.required<ElementRef<HTMLElement>>('escenario');
  private readonly anfitrion = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destruir = inject(DestroyRef);
  private escena: EscenaCara | null = null;

  protected readonly modos = MODOS;
  protected readonly luces = LUCES;
  protected readonly pieles = PIELES;
  protected readonly zonas = ZONAS;
  protected readonly fichas = FICHAS;
  protected readonly aviso = AVISO;
  protected readonly nombreTipo = NOMBRE_TIPO;
  protected readonly nombreTercio = NOMBRE_TERCIO;
  protected readonly intensidad = INTENSIDAD;
  protected readonly grupos = fichasPorTipo();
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
  protected readonly plan = new PlanEstado(this.entorno.plan);
  protected readonly generando = signal(false);
  /** el busto del paciente (hecho con su vídeo o sus fotos), si lo hay */
  protected readonly caraPaciente = signal<Busto | null>(null);
  /** cómo se ve: con su piel, en arcilla (solo la forma) o, para comparar sin perderla, la cabeza de porcelana */
  protected readonly piel = signal<Piel>('piel');
  protected readonly conPaciente = computed(
    () => !!this.caraPaciente() && this.piel() !== 'porcelana',
  );
  protected readonly poniendoCara = signal(false);
  protected readonly avisoCara = signal('');
  protected readonly aviso3d = computed(
    () => this.avisoCara() || this.espera() || (this.poniendoCara() ? 'Poniendo la cara…' : ''),
  );
  private colaCara: Promise<void> = Promise.resolve();
  /** la cara que ya está puesta en la escena */
  private enEscena: Busto | null = null;
  /** en el móvil y la tableta, la cabeza a toda la pantalla (entre la cabecera y la barra de abajo) y la información escondida: se ve mejor la cara.
   *  Es como se empieza; lo que se elija se recuerda. En el escritorio no cambia nada (hay sitio para todo) */
  protected readonly llena = signal(leerLlena());
  /** la cara del paciente con los ojos cerrados (cuando el ojo de la foto sale mal); se recuerda para cada cara */
  protected readonly ojosCerrados = signal(false);
  /** en el móvil, la luz y la vista van en un panel que se abre */
  protected readonly ajustes = signal(false);
  /** cómo se maneja: solo hasta que se toca la cabeza por primera vez */
  protected readonly pista =
    typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
      ? 'Arrastra para girarla y toca una zona'
      : 'Arrastra para girarla, acerca con la rueda y pulsa una zona';
  private readonly sinTocar = signal(leerPista());
  protected readonly conPista = computed(
    () =>
      this.sinTocar() &&
      !this.zona() &&
      !this.caraPaciente() &&
      this.estado() === 'listo' &&
      !this.aviso3d(),
  );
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
  protected readonly tercios = signal(
    repartoTercios([TERCIOS.trichion, TERCIOS.glabela, TERCIOS.subnasale, TERCIOS.menton]),
  );

  constructor() {
    this.decir(retirarCaraVieja(), 12000);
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
    // cada cara, con los ojos como se dejaron la última vez
    effect(() => {
      const c = this.caraPaciente();
      untracked(() => this.ojosCerrados.set(!!c && leerCerrados().includes(c.fecha)));
    });
    effect(() => {
      const si = this.ojosCerrados();
      untracked(() => {
        if (this.escena && !this.escena.ojosCerrados(si)) return this.sinCerrar();
        const c = this.caraPaciente();
        if (c) guardarCerrados(c.fecha, si);
      });
    });
    effect(() => {
      const si = this.llena();
      try {
        localStorage.setItem(CLAVE_LLENA, si ? '1' : '0');
      } catch {
        /* sin almacenamiento: se empieza otra vez con la cara llena */
      }
      untracked(() => setTimeout(() => this.medirLlena()));
    });
    // la cara del paciente sobre la cabeza (o la de porcelana)
    effect(() => {
      const c = this.conPaciente() ? this.caraPaciente() : null;
      if (this.escena) this.ponerEnEscena(c);
    });
    effect(() => {
      const si = this.piel() === 'arcilla';
      this.escena?.arcilla(si);
    });
    this.entorno
      .leer()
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
      this.medirLlena();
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
            alPunto: (g) =>
              this.plan.anadir('punto', { puntos: g.pos, normales: g.nor, zona: g.zona }),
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
          escena.ojosCerrados(this.ojosCerrados());
          if (this.conPaciente()) this.ponerEnEscena(this.caraPaciente());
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
      .then(() => {
        this.enEscena = c;
        if (c && this.ojosCerrados() && !escena.ojosCerrados(true)) this.sinCerrar();
        this.tercios.set(repartoTercios(escena.tercios()));
      })
      .catch(() => this.decir('No se pudo poner la cara del paciente.', 5000))
      .finally(() => this.poniendoCara.set(false));
  }

  /** en esta cara no se encuentra el hueco de los ojos: se quedan abiertos y se dice */
  private sinCerrar(): void {
    this.ojosCerrados.set(false);
    this.decir('En esta cara no se pueden cerrar los ojos.', 5000);
  }

  /** un aviso sobre la cabeza, que se quita solo */
  decir(texto: string, ms: number): void {
    if (!texto) return;
    this.avisoCara.set(texto);
    setTimeout(() => this.avisoCara() === texto && this.avisoCara.set(''), ms);
  }

  /** pone una cara (o, con null, vuelve a la porcelana) */
  ponerCara(b: Busto | null): void {
    this.caraPaciente.set(b);
    this.piel.set('piel');
    if (!this.sel()) this.escena?.enfocar(null, this.enPlan());
  }

  /** la cara en pequeño, para reconocerla en una lista; null si entretanto se ha puesto otra cosa */
  async retratar(b: Busto): Promise<Blob | null> {
    for (let i = 0; i < 100 && this.enEscena !== b; i++) await pausa(100);
    return this.enEscena === b ? (this.escena?.retrato() ?? null) : null;
  }

  protected tocada(): void {
    this.ajustes.set(false);
    if (!this.sinTocar()) return;
    this.sinTocar.set(false);
    try {
      localStorage.setItem(CLAVE_PISTA, '0');
    } catch {
      /* sin almacenamiento: se vuelve a decir la próxima vez */
    }
  }

  /** en el móvil la cabeza queda arriba: al elegir algo desde abajo, se vuelve a ella */
  protected arriba(): void {
    if (this.lienzo().nativeElement.getBoundingClientRect().top < -40 || scrollY > 200)
      scrollTo({ top: 0, behavior: this.quieto ? 'auto' : 'smooth' });
  }

  /** lo que mide la cabeza a pantalla llena: desde donde empieza hasta la barra fija de abajo (la de los modos en la pantalla suelta, o la de
   *  la app que la lleve dentro), con el alto real de la ventana. Con CSS solo no se puede: lo de arriba cambia según dónde esté la herramienta */
  protected medirLlena(): void {
    const esc = this.escenario()?.nativeElement;
    if (!esc || typeof innerHeight === 'undefined') return;
    const alto = visualViewport?.height ?? innerHeight;
    const arriba = esc.getBoundingClientRect().top + scrollY;
    let abajo = 0;
    for (const b of document.querySelectorAll<HTMLElement>('.barra-movil, app-estetica .modos')) {
      const r = b.getBoundingClientRect();
      // (la de la app no es fija ella: lo es la caja que la envuelve)
      const fija = getComputedStyle(b).position === 'fixed' || (b.parentElement && getComputedStyle(b.parentElement).position === 'fixed');
      if (r.height && fija) abajo = Math.max(abajo, alto - r.top);
    }
    this.anfitrion.nativeElement.style.setProperty('--alto-llena', `${Math.max(300, Math.round(alto - arriba - abajo - 6))}px`);
  }

  /** sale de la cara llena y baja a la información (de la zona elegida, del modo o del plan) */
  protected verInfo(): void {
    this.llena.set(false);
    setTimeout(() => this.panel()?.nativeElement.scrollIntoView({ behavior: this.quieto ? 'auto' : 'smooth', block: 'start' }), 60);
  }

  /** vuelve a la cara llena, arriba del todo */
  protected soloCara(): void {
    this.ajustes.set(false);
    this.llena.set(true);
    scrollTo({ top: 0, behavior: 'auto' });
  }

  abrirCaptura(): void {
    this.captura().abrir();
  }

  /** otra vez una cara con las fotos que se guardaron con ella */
  rehacerCara(f: FotosCara): void {
    this.captura().rehacer(f);
  }

  /** la cara recién hecha: se ve de frente, se dice qué tiene de aproximado y se guarda (con sus fotos, si se han pedido) */
  protected async caraLista({ busto: c, fotos }: CaraHecha): Promise<void> {
    this.ponerCara(c);
    this.decir(loAproximado(c), 9000);
    try {
      await this.entorno.guardar(c, () => this.retratar(c), fotos);
    } catch (e) {
      this.decir((e as Error).message, 9000);
    }
  }

  protected quitarCara(): void {
    this.ponerCara(null);
    this.entorno
      .borrar?.()
      .catch(() => this.decir('No se ha podido borrar la cara: inténtalo otra vez.', 6000));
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
    if (this.aparte()) this.arriba(); // en el móvil los modos están en la barra de abajo, siempre a mano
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
    if (e.key === 'Escape' && this.ajustes()) return this.ajustes.set(false);
    if (
      this.enPlan() &&
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === 'z' &&
      !(e.target as HTMLElement).closest('input, textarea')
    ) {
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

/** las caras (por la hora en que se hicieron) que se miran con los ojos cerrados */
function leerCerrados(): string[] {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE_CERRADOS) ?? '[]');
    return Array.isArray(x) ? x.filter((f) => typeof f === 'string') : [];
  } catch {
    return [];
  }
}

function guardarCerrados(fecha: string, si: boolean): void {
  const l = leerCerrados().filter((f) => f !== fecha);
  if (si) l.push(fecha);
  try {
    localStorage.setItem(CLAVE_CERRADOS, JSON.stringify(l.slice(-300)));
  } catch {
    /* sin almacenamiento: vale para esta vez */
  }
}

function leerLlena(): boolean {
  try {
    return localStorage.getItem(CLAVE_LLENA) !== '0';
  } catch {
    return true;
  }
}

function leerPista(): boolean {
  try {
    return localStorage.getItem(CLAVE_PISTA) !== '0';
  } catch {
    return true;
  }
}

/** lo que ocupa cada tercio, en %, a partir de las alturas de sus cuatro líneas */
function repartoTercios([a, b, c, d]: number[]): number[] {
  return [a - b, b - c, c - d].map((x) => Math.round((x / (a - d)) * 100));
}
