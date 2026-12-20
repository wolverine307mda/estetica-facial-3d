import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { Peinado } from '../busto/peinado';
import { loAproximado, type Busto } from '../busto/tipos';
import { ENTORNO } from '../entorno';
import { CASILLA_ARRIBA, CASILLAS, Coleccion } from './coleccion';
import { leerFoto } from './leer-foto';
import { aFotos, comoArchivos, subirFotos, type FotosCara } from './fotos-cara';
import { HttpClient } from '@angular/common/http';
import { apertura, escalar, medirCara, nitidez, PUNTOS_CARA, type Deteccion, type Detector } from './detector';
import { colocacion, queFalta, type Encuadre, type Estado } from './colocacion';

/** la cabeza recién hecha y, si se ha pedido, las fotos con las que se hizo */
export interface CaraHecha {
  busto: Busto;
  /** el número de las fotos ya guardadas en el servidor (entorno.ts), para pegarlas a la cara */
  fotos: string | null;
}

type Paso = 'inicio' | 'preparando' | 'camara' | 'analizando' | 'error';

/** lo que se espera a que la cámara dé imagen antes de volver a encenderla (o de rendirse) */
const ESPERA_IMAGEN = 6000;
const pausa = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** lo más que mide un fotograma guardado: con más no sale más detalle y la memoria del móvil es poca */
const LARGO_VIDEO = 2000;
/** grados por segundo: girando más deprisa que esto, la imagen sale movida */
const DEPRISA = 45;
/** lo que tiene que estar bien puesta la cara, quieta, antes de empezar a guardar (y al volver a estarlo) */
const QUIETO_MS = 500;
/** con los ojos cerrados más que esto ya no es un parpadeo: se avisa */
const OJOS_MS = 800;
/** lo que se ve el aviso de cada foto */
const AVISO_MS = 1800;
/** cuatro vistas de una cabeza escaneada de libre uso (creditos.json): para probar sin cámara ni fotos de nadie */
const VISTAS_EJEMPLO = ['frente', 'izquierda', 'derecha', 'arriba'].map((v) => `figuras/ejemplo/${v}-v1.jpg`);

// La captura de la cara del paciente: con la cámara (girando la cabeza despacio de un lado a otro; se van llenando las casillas del arco) o
// subiendo fotos o un vídeo. De ahí salen unas pocas imágenes, las mejores de cada ángulo, y con ellas se hace su busto (busto/hacer.ts).
@Component({
  selector: 'app-captura-cara',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './captura.html',
  styleUrl: './captura.css',
})
export class CapturaCara {
  /** la cara que hay puesta, si la hay (para decir cómo se hizo y ofrecer quitarla) */
  readonly actual = input<Busto | null>(null);
  readonly lista = output<CaraHecha>();
  readonly quitar = output<void>();

  protected readonly entorno = inject(ENTORNO);
  private readonly http = inject(HttpClient);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
  private readonly capa = viewChild<ElementRef<HTMLCanvasElement>>('capa');

  protected readonly paso = signal<Paso>('inicio');
  protected readonly permiso = signal(false);
  protected readonly frontal = signal(true);
  protected readonly llenas = signal<boolean[]>(new Array(CASILLAS).fill(false));
  /** ya se ha visto la papada, con la barbilla arriba */
  protected readonly arriba = signal(false);
  protected readonly hayCara = signal(false);
  /** cómo está puesta la cara ahora: el óvalo se pone verde o rojo */
  protected readonly estado = signal<Estado>('sin-cara');
  /** bien puesta, pero aún no lo bastante rato: no se guarda todavía */
  protected readonly quieto = signal(false);
  /** el aviso de la última foto guardada, con su miniatura */
  protected readonly aviso = signal<{ n: number; texto: string; foto: string } | null>(null);
  /** cambia con cada foto: hace el destello */
  protected readonly disparos = signal(0);
  /** el detector se carga con la cámara ya a la vista: mientras tanto se dice */
  protected readonly conDetector = signal(false);
  protected readonly mensaje = signal('');
  protected readonly progreso = signal(0);
  protected readonly porciento = computed(() => Math.round(this.progreso() * 100));
  /** lo que se sube son selfies guardados en espejo (con el texto al revés) */
  protected readonly espejo = signal(false);
  /** la cabeza gira demasiado deprisa */
  protected readonly deprisa = signal(false);
  /** las imágenes elegidas, en pequeño, mientras se hacen las cuentas */
  protected readonly miniaturas = signal<string[]>([]);
  /** el arco de casillas en pantalla: con la cámara de delante la imagen va en espejo y el arco también */
  protected readonly arco = computed(() => {
    const l = this.llenas().map((lleno, k) => ({ lleno, k }));
    return this.frontal() ? l.reverse() : l;
  });
  protected readonly cuantas = computed(
    () => this.llenas().filter(Boolean).length + Number(this.arriba()),
  );
  /** se puede terminar con la vista de frente y al menos una a cada lado */
  protected readonly basta = computed(() => {
    const l = this.llenas();
    const c = (CASILLAS - 1) / 2;
    return l[c] && l.slice(0, c).some(Boolean) && l.slice(c + 1).some(Boolean);
  });
  /** verde, rojo o nada (mientras carga el detector) */
  protected readonly color = computed(() =>
    !this.conDetector() ? '' : this.estado() === 'bien' ? 'bien' : 'mal',
  );
  protected readonly indicacion = computed(() => {
    if (!this.conDetector()) return 'Preparando el detector de caras…';
    const e = this.estado();
    if (e !== 'bien') return queFalta(e, this.frontal());
    if (this.quieto() && !this.cuantas()) return '¡Así! Quieto un momento…';
    const l = this.llenas();
    const c = (CASILLAS - 1) / 2;
    if (!l[c]) return 'Mira de frente a la cámara, con los ojos abiertos';
    const quien = this.frontal() ? 'tu' : 'su';
    // giro positivo = la cara mira hacia la derecha de la imagen sin espejo = hacia la izquierda de la persona
    if (l.slice(c + 1, c + 4).some((x) => !x))
      return `Gira despacio la cabeza hacia ${quien} izquierda`;
    if (l.slice(c - 3, c).some((x) => !x)) return `Ahora, despacio, hacia ${quien} derecha`;
    if (!this.arriba())
      return this.frontal()
        ? 'Vuelve al frente y sube la barbilla, para ver la papada'
        : 'Que vuelva al frente y suba la barbilla';
    return '¡Casi! Un poco más de lado, o pulsa «Terminar»';
  });

  /** hacia dónde de la pantalla tiene que girar la cara (con la cámara de delante la imagen va en espejo), o null */
  protected readonly flecha = computed<'izquierda' | 'derecha' | 'arriba' | null>(() => {
    if (this.color() !== 'bien' || this.quieto()) return null;
    const l = this.llenas();
    const c = (CASILLAS - 1) / 2;
    if (!l[c]) return null;
    // las casillas de detrás del centro son la izquierda de la persona: en espejo, la izquierda de la pantalla
    if (l.slice(c + 1, c + 4).some((x) => !x)) return this.frontal() ? 'izquierda' : 'derecha';
    if (l.slice(c - 3, c).some((x) => !x)) return this.frontal() ? 'derecha' : 'izquierda';
    return this.arriba() ? null : 'arriba';
  });

  /** cómo lleva el pelo; sin decirlo, se mira en las fotos */
  protected readonly peinado = signal<Peinado | undefined>(undefined);
  protected readonly peinados: { id: Peinado | undefined; nombre: string }[] = [
    { id: undefined, nombre: 'Detectarlo' },
    { id: 'corto', nombre: 'Corto' },
    { id: 'recogido', nombre: 'Recogido' },
    { id: 'suelto', nombre: 'Suelto' },
  ];

  /** guardar también las fotos con la cara (para rehacerla o para probar): marcado cada vez; quien no quiera, lo quita */
  protected readonly conFotos = signal(!!this.entorno.fotos); // sin sitio donde guardarlas (entorno.ts), ni se ofrece

  private coleccion = new Coleccion();
  private flujo: MediaStream | null = null;
  private detector: Detector | null = null;
  private modoDetector = '';
  private preparacion = 0;
  private bucle = 0;
  /** cambia al encender o apagar la cámara: lo que quede a medias de un encendido anterior se da por anulado */
  private intento = 0;
  private vivo = true;
  private quitaAviso = 0;
  /** corta las cuentas si se cierra a medias */
  private corte: AbortController | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.vivo = false;
      this.corte?.abort();
      this.pararCamara();
      this.detector?.cerrar();
    });
  }

  abrir(): void {
    this.reiniciar();
    this.dialogo().nativeElement.showModal();
  }

  /** Otra vez la cabeza con las fotos guardadas de una cara, como se hizo (espejo y peinado): sale una cara nueva, con sus fotos. */
  rehacer(f: FotosCara): void {
    this.reiniciar();
    this.dialogo().nativeElement.showModal();
    this.espejo.set(f.espejo);
    this.peinado.set(f.peinado);
    this.conFotos.set(!!this.entorno.fotos);
    void this.analizar(comoArchivos(f));
  }

  protected cerrar(): void {
    this.dialogo().nativeElement.close(); // lo demás, en alCerrar
  }

  /** al cerrarse por Escape o por el botón: que no se quede la cámara encendida ni haciendo cuentas para nada */
  protected alCerrar(): void {
    this.corte?.abort();
    this.pararCamara();
    this.reiniciar();
  }

  private reiniciar(): void {
    this.coleccion = new Coleccion();
    this.conFotos.set(!!this.entorno.fotos);
    this.arriba.set(false);
    this.llenas.set(new Array(CASILLAS).fill(false));
    this.paso.set('inicio');
    this.mensaje.set('');
    this.progreso.set(0);
    this.miniaturas.set([]);
    this.deprisa.set(false);
    this.estado.set('sin-cara');
    this.quieto.set(false);
    this.aviso.set(null);
  }

  // —— con la cámara ——

  protected async camara(): Promise<void> {
    const n = ++this.intento;
    this.hayCara.set(false);
    this.conDetector.set(false);
    this.paso.set('preparando');
    this.mensaje.set('Encendiendo la cámara…');
    this.espejo.set(false); // la cámara da la imagen del derecho: en espejo solo se enseña
    void import('../busto/hacer').then((m) => m.precargar());
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw new Error('Este navegador no deja usar la cámara (hace falta HTTPS).');
      // primero la imagen y después el detector: compilarlo ocupa la página y en el iPhone dejaba la cámara encendida y la pantalla en negro
      if (!(await this.encender(n, false)) && !(await this.encender(n, true))) {
        if (n !== this.intento) return;
        throw new Error(
          `la cámara está encendida pero no llega la imagen. Graba un vídeo girando la cabeza y súbelo (${this.estadoCamara()}).`,
        );
      }
      if (n !== this.intento) return;
      this.mirar();
      await pausa(50); // que se pinte el primer fotograma
      await this.prepararDetector('video');
      if (n === this.intento) this.conDetector.set(true);
    } catch (e) {
      if (n === this.intento) this.fallo(e, 'No se pudo usar la cámara');
    }
  }

  /** pide la cámara y espera a que dé imagen de verdad; false si no llega (o si ya no hace falta). En la app instalada en el iPhone a veces
   *  se enciende y no manda nada: la segunda vez se pide sin tamaño, por si era eso */
  private async encender(n: number, otraVez: boolean): Promise<boolean> {
    if (n !== this.intento) return false;
    if (otraVez) {
      this.apagar();
      await pausa(400);
    }
    const lado = { facingMode: this.frontal() ? 'user' : 'environment' };
    const flujo = await navigator.mediaDevices.getUserMedia({
      // 4:3: en vertical la cabeza entera, con el pelo y el cuello, llena más imagen
      video: otraVez
        ? lado
        : { ...lado, width: { ideal: 1920 }, height: { ideal: 1440 }, frameRate: { ideal: 30 } },
      audio: false,
    });
    if (n !== this.intento) {
      flujo.getTracks().forEach((t) => t.stop()); // se cerró mientras se pedía permiso: que no se quede encendida
      return false;
    }
    this.flujo = flujo;
    flujo.getVideoTracks()[0].onended = () => {
      if (n === this.intento && this.paso() === 'camara')
        this.fallo(
          new Error('se ha apagado. Vuelve a encenderla.'),
          'No se pudo seguir con la cámara',
        );
    };
    this.paso.set('camara');
    for (let i = 0; i < 20 && !this.video(); i++) await pausa(20); // que exista el <video>
    const v = this.video()?.nativeElement;
    if (!v) return false;
    // por código: puestos como atributos en la plantilla, «muted» no siempre cuenta, y sin él iOS no reproduce
    v.muted = true;
    v.autoplay = true;
    v.playsInline = true;
    v.srcObject = flujo;
    return this.esperarImagen(v, n);
  }

  /** true en cuanto un fotograma trae algo que no sea negro. play() no se espera: en iOS puede no contestar nunca */
  private async esperarImagen(v: HTMLVideoElement, n: number): Promise<boolean> {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    const fin = performance.now() + ESPERA_IMAGEN;
    while (performance.now() < fin && n === this.intento) {
      if (v.paused) v.play().catch(() => undefined);
      if (v.readyState >= 2 && v.videoWidth) {
        g.drawImage(v, 0, 0, 16, 16);
        const px = g.getImageData(0, 0, 16, 16).data;
        for (let i = 0; i < px.length; i += 4)
          if (Math.max(px[i], px[i + 1], px[i + 2]) > 12) return true;
      }
      await pausa(120);
    }
    return false;
  }

  /** para el aviso de error: con esto se sabe en qué se ha quedado */
  private estadoCamara(): string {
    const v = this.video()?.nativeElement;
    const t = this.flujo?.getVideoTracks()[0];
    return `vídeo ${v?.readyState ?? '-'}/${v?.videoWidth ?? 0}×${v?.videoHeight ?? 0}${v?.paused ? ' parado' : ''}, cámara ${t?.readyState ?? '-'}${t?.muted ? ' sin señal' : ''}`;
  }

  protected async cambiarCamara(): Promise<void> {
    this.pararCamara();
    this.frontal.set(!this.frontal());
    this.coleccion = new Coleccion();
    this.arriba.set(false);
    this.llenas.set(new Array(CASILLAS).fill(false));
    this.aviso.set(null);
    await this.camara();
  }

  private mirar(): void {
    const v = this.video()?.nativeElement;
    const capa = this.capa()?.nativeElement;
    if (!v || !capa || !this.vivo) return;
    const g = capa.getContext('2d')!;
    let visto = -1;
    let fallos = 0;
    let completa = 0;
    let ritmo = 0;
    let cuando = 0;
    let d: Deteccion | null = null;
    let cuadro = 0;
    let luz = 1;
    let abiertos = 0;
    let cerradosDesde = 0;
    let listoDesde = 0;
    let encuadre: Encuadre | null = null;
    const paso = (): void => {
      if (this.paso() !== 'camara') return;
      this.bucle = requestAnimationFrame(paso);
      if (v.paused) v.play().catch(() => undefined); // iOS lo para al salir de la app y volver
      if (v.readyState < 2 || !v.videoWidth || v.currentTime === visto) return;
      visto = v.currentTime;
      const W = v.videoWidth;
      const H = v.videoHeight;
      // para verla y para buscar la cara basta una copia más pequeña; lo que se guarda sale del vídeo
      const k = Math.min(1, 800 / Math.max(W, H));
      const w = Math.round(W * k);
      const h = Math.round(H * k);
      if (capa.width !== w) capa.width = w;
      if (capa.height !== h) capa.height = h;
      // la imagen se pinta también aquí: así se ve aunque el navegador no muestre el <video>
      g.drawImage(v, 0, 0, w, h);
      if (!this.conDetector() || !this.detector) return;
      const ahora = performance.now();
      const antes = d;
      try {
        d = this.detector.detectar(capa, w, h, ahora);
        fallos = 0;
      } catch (e) {
        d = null;
        if (++fallos === 3) {
          fallos = 0;
          void this.alProcesador(e);
        }
      }
      this.hayCara.set(!!d);
      // el visor y el óvalo cambian poco: se miden de vez en cuando
      if (!encuadre || cuadro % 30 === 0) encuadre = this.encuadre();
      cuadro++;
      if (!d || !encuadre) {
        this.estado.set('sin-cara');
        listoDesde = 0;
        return;
      }
      // lo deprisa que gira, suavizado para que un punto que tiembla no cuente
      if (antes)
        ritmo +=
          (Math.hypot(d.giro - antes.giro, d.cabeceo - antes.cabeceo) /
            Math.max(0.015, (ahora - cuando) / 1000) -
            ritmo) *
          0.35;
      cuando = ahora;
      this.deprisa.set(ritmo > (this.deprisa() ? DEPRISA * 0.6 : DEPRISA));
      // un parpadeo no cuenta; los ojos cerrados un rato, sí
      const abierto = apertura(d);
      abiertos = Math.max(abiertos * 0.999, abierto);
      if (abierto >= 0.6 * abiertos) cerradosDesde = 0;
      else if (!cerradosDesde) cerradosDesde = ahora;
      // la nitidez y la luz se miden uno de cada tres fotogramas: leer la imagen de la tarjeta gráfica para la página entera, y diez veces por
      // segundo bastan
      const medir = cuadro % 3 === 0;
      const m = medir ? medirCara(v, escalar(d, W, H)) : null;
      if (m) luz = m.luz;
      const estado = colocacion(d, encuadre, {
        luz,
        deprisa: this.deprisa(),
        ojosCerrados: !!cerradosDesde && ahora - cerradosDesde > OJOS_MS,
        antes: this.estado(),
      });
      this.estado.set(estado);
      if (estado !== 'bien') listoDesde = 0;
      else if (!listoDesde) listoDesde = ahora;
      const listo = estado === 'bien' && ahora - listoDesde >= QUIETO_MS;
      this.quieto.set(estado === 'bien' && !listo);
      // unos cuantos puntos de la malla encima de la cara, del color del óvalo: se ve que la está siguiendo
      g.fillStyle = estado === 'bien' ? 'rgba(160, 255, 190, 0.8)' : 'rgba(255, 170, 170, 0.75)';
      const r = Math.max(1.5, w / 450);
      for (let i = 0; i < PUNTOS_CARA; i += 3)
        g.fillRect(d.uv[i * 2] - r / 2, d.uv[i * 2 + 1] - r / 2, r, r);
      if (!listo || !m) return;
      const q = Math.min(1, LARGO_VIDEO / Math.max(W, H));
      const casilla = this.coleccion.anadir(
        escalar(d, Math.round(W * q), Math.round(H * q)),
        v,
        m.nitidez / (1 + (ritmo / 30) ** 2),
      );
      const nueva =
        casilla === CASILLA_ARRIBA ? !this.arriba() : casilla >= 0 && !this.llenas()[casilla];
      if (casilla === CASILLA_ARRIBA) this.arriba.set(true);
      else if (nueva) this.llenas.set(this.coleccion.llenas());
      if (nueva) this.avisar(casilla);
      // de −52° a 52° y la barbilla arriba (un rato, para quedarse con la mejor): suficiente
      const todo =
        this.arriba() &&
        this.llenas()
          .slice(1, CASILLAS - 1)
          .every(Boolean);
      if (!todo) completa = 0;
      else if (!completa) completa = performance.now();
      else if (performance.now() - completa > 1200) void this.terminar();
    };
    cancelAnimationFrame(this.bucle);
    this.bucle = requestAnimationFrame(paso);
  }

  /** el visor y el óvalo, medidos en pantalla */
  private encuadre(): Encuadre | null {
    const visor = this.capa()?.nativeElement.parentElement;
    const ovalo = visor?.querySelector<HTMLElement>('.ovalo');
    if (!visor || !ovalo) return null;
    const a = visor.getBoundingClientRect(),
      o = ovalo.getBoundingClientRect();
    if (!a.width || !o.width) return null;
    return {
      ancho: a.width,
      alto: a.height,
      ovalo: { x: o.left + o.width / 2 - a.left, y: o.top + o.height / 2 - a.top, ancho: o.width, alto: o.height },
    };
  }

  /** Una foto nueva: destello, un toque de vibración (donde lo hay) y el aviso con su miniatura y qué ángulo es. */
  private avisar(k: number): void {
    const t = this.coleccion.toma(k);
    if (!t) return;
    const uno = this.frontal() ? 'tu' : 'su';
    let texto = 'Barbilla arriba';
    if (k !== CASILLA_ARRIBA) {
      const grados = Math.round(Math.abs(k - (CASILLAS - 1) / 2) * 15);
      texto = !grados
        ? 'De frente'
        : `${grados}° hacia ${uno} ${k > (CASILLAS - 1) / 2 ? 'izquierda' : 'derecha'}`;
    }
    this.aviso.set({ n: this.cuantas(), texto, foto: recorteCara(t.lienzo, t.cara, this.frontal()) });
    this.disparos.update((x) => x + 1);
    navigator.vibrate?.(20);
    clearTimeout(this.quitaAviso);
    this.quitaAviso = window.setTimeout(() => this.aviso.set(null), AVISO_MS);
  }

  /** la tarjeta gráfica no puede con el detector: se sigue con el procesador, y si ya era él, se dice */
  private async alProcesador(e: unknown): Promise<void> {
    if (this.modoDetector === 'video-cpu')
      return this.fallo(e, 'El detector de caras no funciona en este navegador');
    const n = this.intento;
    this.conDetector.set(false);
    try {
      await this.prepararDetector('video', true);
      if (n === this.intento) this.conDetector.set(true);
    } catch (otro) {
      if (n === this.intento)
        this.fallo(otro, 'El detector de caras no funciona en este navegador');
    }
  }

  private pararCamara(): void {
    this.intento++;
    clearTimeout(this.quitaAviso);
    cancelAnimationFrame(this.bucle);
    this.apagar();
  }

  private apagar(): void {
    this.flujo?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    this.flujo = null;
    const v = this.video()?.nativeElement;
    if (v) v.srcObject = null;
  }

  // —— con archivos ——

  protected async archivos(ev: Event): Promise<void> {
    const lista = Array.from((ev.target as HTMLInputElement).files ?? []);
    (ev.target as HTMLInputElement).value = '';
    await this.analizar(lista);
  }

  protected async ejemplo(): Promise<void> {
    this.paso.set('analizando');
    this.mensaje.set('Descargando las vistas de ejemplo…');
    this.espejo.set(false);
    const n = ++this.intento;
    try {
      const lista = await Promise.all(
        VISTAS_EJEMPLO.map(async (url) => {
          const r = await fetch(url);
          if (!r.ok) throw new Error('las vistas de ejemplo no están en esta instalación.');
          return new File([await r.blob()], url.split('/').pop()!, { type: 'image/jpeg' });
        }),
      );
      if (n === this.intento) await this.analizar(lista);
    } catch (e) {
      if (n === this.intento) this.fallo(e, 'No se pudo cargar el ejemplo');
    }
  }

  private async analizar(lista: File[]): Promise<void> {
    if (!lista.length) return;
    this.paso.set('analizando');
    this.mensaje.set('Preparando el detector…');
    const n = ++this.intento;
    try {
      this.coleccion = new Coleccion();
      for (const [i, f] of lista.entries()) {
        this.mensaje.set(`Buscando la cara en ${f.name}…`);
        const video = f.type.startsWith('video/');
        await this.prepararDetector(video ? 'video' : 'foto');
        if (n !== this.intento) return;
        if (video) await this.leerVideo(f, n, (p) => this.progreso.set((i + p) / lista.length));
        else await leerFoto(this.detector!, this.coleccion, f);
        if (n !== this.intento) return;
        this.progreso.set((i + 1) / lista.length);
      }
      if (!this.coleccion.total)
        throw new Error('no se ha encontrado ninguna cara en lo que has subido.');
      await this.terminar();
    } catch (e) {
      if (n === this.intento) this.fallo(e, 'No se pudieron leer los archivos');
    }
  }

  private async leerVideo(f: File, n: number, avance: (p: number) => void): Promise<void> {
    const url = URL.createObjectURL(f);
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = url;
    try {
      // con los metadatos basta: iOS no carga la imagen (loadeddata) hasta que se reproduce o se salta a un punto
      await new Promise<void>((res, rej) => {
        const no = (): void =>
          rej(new Error(`el vídeo ${f.name} no se puede abrir en este navegador`));
        v.onloadedmetadata = () => res();
        v.onerror = no;
        setTimeout(no, 20000);
        v.load();
      });
      await Promise.race([v.play().catch(() => undefined), pausa(1500)]);
      v.pause();
      const chica = document.createElement('canvas');
      const largo = Math.max(v.videoWidth, v.videoHeight);
      const k = Math.min(1, 960 / largo);
      const q = Math.min(1, LARGO_VIDEO / largo);
      chica.width = Math.round(v.videoWidth * k);
      chica.height = Math.round(v.videoHeight * k);
      const g = chica.getContext('2d')!;
      const dur = Number.isFinite(v.duration) ? v.duration : 10;
      const paso = Math.max(0.1, dur / 100);
      for (let t = 0; t < dur && n === this.intento; t += paso) {
        const llega = new Promise<boolean>((r) => (v.onseeked = () => r(true)));
        v.currentTime = t;
        if (!(await Promise.race([llega, pausa(3000).then(() => false)]))) continue; // un punto que no carga no para lo demás
        g.drawImage(v, 0, 0, chica.width, chica.height);
        const d = this.detector!.detectar(chica, chica.width, chica.height, t * 1000);
        if (d)
          this.coleccion.anadir(
            escalar(d, Math.round(v.videoWidth * q), Math.round(v.videoHeight * q)),
            v,
            nitidez(v, escalar(d, v.videoWidth, v.videoHeight)),
          );
        avance(t / dur);
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // —— el final: de las imágenes elegidas, el busto ——

  protected async terminar(): Promise<void> {
    if (this.paso() === 'camara') this.pararCamara();
    this.paso.set('analizando');
    this.progreso.set(0);
    const corte = (this.corte = new AbortController());
    let luz: { release(): Promise<void> } | null = null;
    try {
      if (!this.coleccion.conFrente())
        throw new Error('hace falta una imagen de frente a la cámara, además de las de los lados.');
      // el móvil apaga la pantalla a los 30 segundos y las cuentas se pararían
      luz = await navigator.wakeLock?.request('screen').catch(() => null);
      const tomas = this.coleccion.elegir();
      this.miniaturas.set(tomas.map(({ lienzo }) => enPequeno(lienzo, this.espejo())));
      this.detector?.cerrar(); // su memoria hace falta ahora para otra cosa
      this.detector = null;
      // las fotos, antes que nada: al hacerla se vacían los lienzos, y si no llegan al PC la cara no se hace (que no se pierdan sin saberlo)
      let fotos: string | null = null;
      if (this.conFotos() && this.entorno.fotos) {
        this.mensaje.set('Guardando las fotos en el equipo…');
        fotos = await subirFotos(
          this.http,
          await aFotos(
            tomas.map((t) => t.lienzo),
            this.espejo(),
            this.peinado(),
          ),
        );
      }
      const { hacerBusto } = await import('../busto/hacer');
      const b = await hacerBusto(tomas, {
        espejo: this.espejo(),
        peinado: this.peinado(),
        relieve: this.entorno.relieve,
        senal: corte.signal,
        avisa: (parte, que) => {
          this.progreso.set(parte);
          this.mensaje.set(que);
        },
      });
      this.lista.emit({ busto: b, fotos });
      this.cerrar();
    } catch (e) {
      if (!corte.signal.aborted) this.fallo(e, 'No se pudo hacer la cara');
    } finally {
      void luz?.release().catch(() => undefined);
    }
  }

  protected readonly loAproximado = loAproximado;

  protected fecha(iso: string): string {
    return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
  }

  protected quitarCara(): void {
    this.quitar.emit();
    this.cerrar();
  }

  private async prepararDetector(modo: 'foto' | 'video', soloProcesador = false): Promise<void> {
    const clave = soloProcesador ? `${modo}-cpu` : modo;
    if (
      this.detector &&
      (this.modoDetector === clave || (!soloProcesador && this.modoDetector === `${modo}-cpu`))
    )
      return; // sirve el que hay
    const n = ++this.preparacion;
    this.detector?.cerrar();
    this.detector = null;
    const { crearDetector } = await import('./detector');
    const nuevo = await crearDetector(modo, soloProcesador);
    if (n !== this.preparacion || !this.vivo) return nuevo.cerrar(); // entretanto se pidió otro
    this.detector = nuevo;
    this.modoDetector = clave;
  }

  private fallo(e: unknown, titulo: string): void {
    this.pararCamara();
    const texto = e instanceof Error ? e.message : String(e);
    const nombre = e instanceof DOMException ? e.name : '';
    const permiso = /Permission|NotAllowed/i.test(texto) || nombre === 'NotAllowedError';
    // los errores de la cámara llegan en inglés y con nombre técnico: se cuentan en claro
    const sinCamara =
      nombre === 'NotFoundError' ||
      nombre === 'OverconstrainedError' ||
      /device not found/i.test(texto);
    const ocupada = nombre === 'NotReadableError';
    this.mensaje.set(
      permiso
        ? 'El navegador no ha dado permiso para usar la cámara. Puedes permitirlo en los ajustes del sitio o subir fotos.'
        : sinCamara
          ? 'No se encuentra ninguna cámara en este equipo. Puedes grabar el vídeo con el móvil y subirlo, o subir fotos.'
          : ocupada
            ? 'La cámara la está usando otra aplicación. Ciérrala y vuelve a intentarlo, o sube fotos o un vídeo.'
            : `${titulo}: ${texto}`,
    );
    this.paso.set('error');
  }
}

/** una miniatura cuadrada de la cara (con algo de pelo y de cuello alrededor), como se ve en el visor */
function recorteCara(img: HTMLCanvasElement, d: Deteccion, espejo: boolean): string {
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (let i = 0; i < PUNTOS_CARA; i++) {
    x0 = Math.min(x0, d.uv[i * 2]);
    x1 = Math.max(x1, d.uv[i * 2]);
    y0 = Math.min(y0, d.uv[i * 2 + 1]);
    y1 = Math.max(y1, d.uv[i * 2 + 1]);
  }
  const lado = Math.max(x1 - x0, y1 - y0) * 1.5;
  const c = document.createElement('canvas');
  c.width = c.height = 112;
  const g = c.getContext('2d')!;
  if (espejo) g.setTransform(-1, 0, 0, 1, c.width, 0);
  g.drawImage(img, (x0 + x1 - lado) / 2, (y0 + y1 - lado) / 2 - lado * 0.06, lado, lado, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}

/** una miniatura cuadrada del centro de la imagen, para enseñar con cuáles se está trabajando */
function enPequeno(img: HTMLCanvasElement, espejo: boolean): string {
  const c = document.createElement('canvas');
  c.width = c.height = 144;
  const g = c.getContext('2d')!;
  if (espejo) g.setTransform(-1, 0, 0, 1, c.width, 0);
  const lado = Math.min(img.width, img.height);
  g.drawImage(
    img,
    (img.width - lado) / 2,
    (img.height - lado) / 3,
    lado,
    lado,
    0,
    0,
    c.width,
    c.height,
  );
  return c.toDataURL('image/jpeg', 0.8);
}
