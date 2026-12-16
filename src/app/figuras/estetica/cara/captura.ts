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
import { CASILLA_ARRIBA, CASILLAS, Coleccion } from './coleccion';
import { nitidez, type Deteccion, type Detector } from './detector';
import { LADO_ATLAS, type CaraPaciente, type Recorte } from './modelo';

/** la cabeza de la escena: posiciones y triángulos */
export interface MallaCabeza {
  pos: Float32Array;
  indices: ArrayLike<number>;
}

type Paso = 'inicio' | 'preparando' | 'camara' | 'analizando' | 'error';

/** lo que se espera a que la cámara dé imagen antes de volver a encenderla (o de rendirse) */
const ESPERA_IMAGEN = 6000;
const pausa = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** una cabeza inventada vista desde 9 ángulos (la de porcelana con las zonas pintadas, la nariz más grande y la mandíbula más ancha):
 *  para probar sin cámara ni fotos de nadie */
const VISTAS_EJEMPLO = ['m55', 'm40', 'm25', 'm12', 'p00', 'p12', 'p25', 'p40', 'p55'].map((g) => `ejemplos/vistas-prueba/vista-prueba-${g}.jpg`);

// La captura de la cara del paciente: con la cámara (girando la cabeza despacio de un lado a otro; se van llenando las casillas del arco) o
// subiendo fotos o un vídeo. Todo se procesa aquí, en el dispositivo. Al terminar se reconstruye la forma, se recortan los trozos de piel
// en un atlas y se entrega la cara lista para ponerla sobre la cabeza.
@Component({
  selector: 'app-captura-cara',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './captura.html',
  styleUrl: './captura.css',
})
export class CapturaCara {
  /** si ya hay una cara puesta (para ofrecer quitarla) */
  readonly hay = input(false);
  /** la cabeza que se va a deformar, para ajustarla al contorno de las fotos */
  readonly malla = input<() => MallaCabeza | null>(() => null);
  readonly lista = output<CaraPaciente>();
  readonly quitar = output<void>();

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
  /** el detector se carga con la cámara ya a la vista: mientras tanto se dice */
  protected readonly conDetector = signal(false);
  protected readonly mensaje = signal('');
  protected readonly progreso = signal(0);
  /** el arco de casillas en pantalla: con la cámara de delante la imagen va en espejo y el arco también */
  protected readonly arco = computed(() => {
    const l = this.llenas().map((lleno, k) => ({ lleno, k }));
    return this.frontal() ? l.reverse() : l;
  });
  protected readonly cuantas = computed(() => this.llenas().filter(Boolean).length + Number(this.arriba()));
  /** se puede terminar con la vista de frente y al menos una a cada lado */
  protected readonly basta = computed(() => {
    const l = this.llenas();
    const c = (CASILLAS - 1) / 2;
    return l[c] && l.slice(0, c).some(Boolean) && l.slice(c + 1).some(Boolean);
  });
  protected readonly indicacion = computed(() => {
    if (!this.conDetector()) return 'Preparando el detector de caras…';
    if (!this.hayCara()) return 'Pon la cara dentro del óvalo, con buena luz';
    const l = this.llenas();
    const c = (CASILLAS - 1) / 2;
    if (!l[c]) return 'Mira de frente a la cámara';
    const quien = this.frontal() ? 'tu' : 'su';
    // giro positivo = la cara mira hacia la derecha de la imagen sin espejo = hacia la izquierda de la persona
    if (l.slice(c + 1, c + 4).some((x) => !x)) return `Gira despacio la cabeza hacia ${quien} izquierda`;
    if (l.slice(c - 3, c).some((x) => !x)) return `Ahora, despacio, hacia ${quien} derecha`;
    if (!this.arriba()) return this.frontal() ? 'Vuelve al frente y sube la barbilla, para ver la papada' : 'Que vuelva al frente y suba la barbilla';
    return '¡Casi! Un poco más de lado, o pulsa «Terminar»';
  });

  private coleccion = new Coleccion();
  private flujo: MediaStream | null = null;
  private detector: Detector | null = null;
  private modoDetector = '';
  private preparacion = 0;
  private bucle = 0;
  /** cambia al encender o apagar la cámara: lo que quede a medias de un encendido anterior se da por anulado */
  private intento = 0;
  private vivo = true;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.vivo = false;
      this.pararCamara();
      this.detector?.cerrar();
    });
  }

  abrir(): void {
    this.reiniciar();
    this.dialogo().nativeElement.showModal();
  }

  protected cerrar(): void {
    this.pararCamara();
    this.dialogo().nativeElement.close();
  }

  /** al cerrarse por Escape o por el botón: que no se quede la cámara encendida */
  protected alCerrar(): void {
    this.pararCamara();
    this.reiniciar();
  }

  private reiniciar(): void {
    this.coleccion = new Coleccion();
    this.arriba.set(false);
    this.llenas.set(new Array(CASILLAS).fill(false));
    this.paso.set('inicio');
    this.mensaje.set('');
    this.progreso.set(0);
  }

  // —— con la cámara ——

  protected async camara(): Promise<void> {
    const n = ++this.intento;
    this.hayCara.set(false);
    this.conDetector.set(false);
    this.paso.set('preparando');
    this.mensaje.set('Encendiendo la cámara…');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador no deja usar la cámara (hace falta HTTPS).');
      // primero la imagen y después el detector: compilarlo ocupa la página y en el iPhone dejaba la cámara encendida y la pantalla en negro
      if (!(await this.encender(n, false)) && !(await this.encender(n, true))) {
        if (n !== this.intento) return;
        throw new Error(`la cámara está encendida pero no llega la imagen. Graba un vídeo girando la cabeza y súbelo (${this.estadoCamara()}).`);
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
      video: otraVez ? lado : { ...lado, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    if (n !== this.intento) {
      flujo.getTracks().forEach((t) => t.stop()); // se cerró mientras se pedía permiso: que no se quede encendida
      return false;
    }
    this.flujo = flujo;
    flujo.getVideoTracks()[0].onended = () => {
      if (n === this.intento && this.paso() === 'camara') this.fallo(new Error('se ha apagado. Vuelve a encenderla.'), 'No se pudo seguir con la cámara');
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
        for (let i = 0; i < px.length; i += 4) if (Math.max(px[i], px[i + 1], px[i + 2]) > 12) return true;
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
    let d: Deteccion | null = null;
    const paso = (): void => {
      if (this.paso() !== 'camara') return;
      this.bucle = requestAnimationFrame(paso);
      if (v.paused) v.play().catch(() => undefined); // iOS lo para al salir de la app y volver
      if (v.readyState < 2 || !v.videoWidth || v.currentTime === visto) return;
      visto = v.currentTime;
      const W = v.videoWidth;
      const H = v.videoHeight;
      if (capa.width !== W) capa.width = W;
      if (capa.height !== H) capa.height = H;
      // la imagen se pinta también aquí: así se ve aunque el navegador no muestre el <video>
      g.drawImage(v, 0, 0, W, H);
      if (!this.conDetector() || !this.detector) return;
      try {
        d = this.detector.detectar(v, W, H, performance.now());
        fallos = 0;
      } catch (e) {
        d = null;
        if (++fallos === 3) {
          fallos = 0;
          void this.alProcesador(e);
        }
      }
      this.hayCara.set(!!d);
      if (!d) return;
      // unos cuantos puntos de la malla encima de la cara: se ve que la está siguiendo
      g.fillStyle = 'rgba(255, 255, 255, 0.75)';
      const r = Math.max(1.5, W / 500);
      for (let i = 0; i < 468; i += 3) g.fillRect(d.uv[i * 2] - r / 2, d.uv[i * 2 + 1] - r / 2, r, r);
      const cara = d;
      const k = this.coleccion.anadir(cara, v, () => nitidez(v, cara));
      if (k === CASILLA_ARRIBA) this.arriba.set(true);
      else if (k >= 0 && !this.llenas()[k]) this.llenas.set(this.coleccion.llenas());
      // de −52° a 52° y la barbilla arriba (un rato, para quedarse con la mejor): suficiente
      const todo = this.arriba() && this.llenas().slice(1, CASILLAS - 1).every(Boolean);
      if (!todo) completa = 0;
      else if (!completa) completa = performance.now();
      else if (performance.now() - completa > 700) void this.terminar();
    };
    cancelAnimationFrame(this.bucle);
    this.bucle = requestAnimationFrame(paso);
  }

  /** la tarjeta gráfica no puede con el detector: se sigue con el procesador, y si ya era él, se dice */
  private async alProcesador(e: unknown): Promise<void> {
    if (this.modoDetector === 'video-cpu') return this.fallo(e, 'El detector de caras no funciona en este navegador');
    const n = this.intento;
    this.conDetector.set(false);
    try {
      await this.prepararDetector('video', true);
      if (n === this.intento) this.conDetector.set(true);
    } catch (otro) {
      if (n === this.intento) this.fallo(otro, 'El detector de caras no funciona en este navegador');
    }
  }

  private pararCamara(): void {
    this.intento++;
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
    try {
      const lista = await Promise.all(
        VISTAS_EJEMPLO.map(async (url) => {
          const r = await fetch(url);
          if (!r.ok) throw new Error('Las vistas de ejemplo no están en esta instalación.');
          return new File([await r.blob()], url.split('/').pop()!, { type: 'image/jpeg' });
        }),
      );
      await this.analizar(lista);
    } catch (e) {
      this.fallo(e, 'No se pudo cargar el ejemplo');
    }
  }

  private async analizar(lista: File[]): Promise<void> {
    if (!lista.length) return;
    this.paso.set('analizando');
    this.mensaje.set('Preparando el detector…');
    try {
      await this.prepararDetector('foto');
      this.coleccion = new Coleccion();
      let hechas = 0;
      for (const f of lista) {
        if (!this.vivo) return;
        this.mensaje.set(`Buscando la cara en ${f.name}…`);
        if (f.type.startsWith('video/')) await this.leerVideo(f, (p) => this.progreso.set((hechas + p) / lista.length));
        else await this.leerFoto(f);
        hechas++;
        this.progreso.set(hechas / lista.length);
      }
      if (!this.coleccion.total) throw new Error('No se ha encontrado ninguna cara en lo que has subido.');
      await this.terminar();
    } catch (e) {
      this.fallo(e, 'No se pudieron leer los archivos');
    }
  }

  private async leerFoto(f: File): Promise<void> {
    const img = await createImageBitmap(f);
    // las fotos grandes se reducen: con 1600 px sobra para la piel y va mucho más rápido
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    img.close();
    const d = this.detector!.detectar(c, c.width, c.height);
    if (d) this.coleccion.anadirFoto(d, c, nitidez(c, d));
  }

  private async leerVideo(f: File, avance: (p: number) => void): Promise<void> {
    const url = URL.createObjectURL(f);
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = url;
    try {
      // con los metadatos basta: iOS no carga la imagen (loadeddata) hasta que se reproduce o se salta a un punto
      await new Promise<void>((res, rej) => {
        const no = (): void => rej(new Error(`El vídeo ${f.name} no se puede abrir en este navegador`));
        v.onloadedmetadata = () => res();
        v.onerror = no;
        setTimeout(no, 20000);
        v.load();
      });
      await Promise.race([v.play().catch(() => undefined), pausa(1500)]);
      v.pause();
      const c = document.createElement('canvas');
      const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
      c.width = Math.round(v.videoWidth * k);
      c.height = Math.round(v.videoHeight * k);
      const g = c.getContext('2d')!;
      const dur = Number.isFinite(v.duration) ? v.duration : 10;
      const paso = Math.max(0.1, dur / 90);
      for (let t = 0; t < dur && this.vivo; t += paso) {
        const llega = new Promise<boolean>((r) => (v.onseeked = () => r(true)));
        v.currentTime = t;
        if (!(await Promise.race([llega, pausa(3000).then(() => false)]))) continue; // un punto que no carga no para lo demás
        g.drawImage(v, 0, 0, c.width, c.height);
        const d = this.detector!.detectar(c, c.width, c.height);
        if (d) this.coleccion.anadir(d, c, () => nitidez(c, d));
        avance(t / dur);
        this.llenas.set(this.coleccion.llenas());
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // —— el final: forma, atlas y listo ——

  protected async terminar(): Promise<void> {
    if (this.paso() === 'camara') this.pararCamara();
    this.paso.set('analizando');
    this.mensaje.set('Reconstruyendo la forma de la cara…');
    this.progreso.set(1);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const [{ componer }, { ANCLAS_CABEZA }, { ajustarContorno }] = await Promise.all([import('./modelo'), import('./anclas-cabeza'), import('./aplicar')]);
      const { capturas, imagenes } = this.coleccion.todas();
      const fotos = imagenes.map((c) => c && c.getContext('2d')!.getImageData(0, 0, c.width, c.height));
      const { cara, recortes, miradas } = componer(capturas, ANCLAS_CABEZA, fotos);
      if (!cara.texturas.length) throw new Error('No ha quedado ninguna foto de la cara clara.');
      const atlas = pintarAtlas(recortes, imagenes, cara.cols, cara.filas);
      // lo que no dan los puntos (nariz, mandíbula, papada, cuello): el contorno de las fotos
      const malla = this.malla()();
      if (malla) {
        this.mensaje.set('Ajustando la nariz, la barbilla y el cuello…');
        await ajustarContorno(cara, miradas.map((mirada) => ({ mirada, foto: fotos[mirada.vista]! })), malla.pos, malla.indices);
      }
      this.lista.emit({ ...cara, atlas: atlas.toDataURL('image/jpeg', 0.86) });
      this.cerrar();
    } catch (e) {
      this.fallo(e, 'No se pudo reconstruir la cara');
    }
  }

  protected quitarCara(): void {
    this.quitar.emit();
    this.cerrar();
  }

  private async prepararDetector(modo: 'foto' | 'video', soloProcesador = false): Promise<void> {
    const clave = soloProcesador ? `${modo}-cpu` : modo;
    if (this.detector && (this.modoDetector === clave || (!soloProcesador && this.modoDetector === `${modo}-cpu`))) return; // sirve el que hay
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
    const sinCamara = nombre === 'NotFoundError' || nombre === 'OverconstrainedError' || /device not found/i.test(texto);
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

/** el atlas: cada recorte de cara en su casilla de LADO_ATLAS px */
function pintarAtlas(recortes: Recorte[], imagenes: (HTMLCanvasElement | null)[], cols: number, filas: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = cols * LADO_ATLAS;
  c.height = filas * LADO_ATLAS;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c8b4a4'; // lo que caiga fuera de la foto: un tono de piel neutro (queda fuera del contorno de todos modos)
  g.fillRect(0, 0, c.width, c.height);
  for (const r of recortes) {
    const img = imagenes[r.vista];
    if (!img) continue;
    g.drawImage(img, r.x, r.y, r.lado, r.lado, r.col * LADO_ATLAS, r.fila * LADO_ATLAS, LADO_ATLAS, LADO_ATLAS);
  }
  return c;
}
