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
import { CASILLAS, Coleccion } from './coleccion';
import { nitidez, type Detector } from './detector';
import { LADO_ATLAS, type CaraPaciente, type Recorte } from './modelo';

type Paso = 'inicio' | 'preparando' | 'camara' | 'analizando' | 'error';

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
  readonly lista = output<CaraPaciente>();
  readonly quitar = output<void>();

  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
  private readonly capa = viewChild<ElementRef<HTMLCanvasElement>>('capa');

  protected readonly paso = signal<Paso>('inicio');
  protected readonly permiso = signal(false);
  protected readonly frontal = signal(true);
  protected readonly llenas = signal<boolean[]>(new Array(CASILLAS).fill(false));
  protected readonly hayCara = signal(false);
  protected readonly mensaje = signal('');
  protected readonly progreso = signal(0);
  /** el arco de casillas en pantalla: con la cámara de delante la imagen va en espejo y el arco también */
  protected readonly arco = computed(() => {
    const l = this.llenas().map((lleno, k) => ({ lleno, k }));
    return this.frontal() ? l.reverse() : l;
  });
  protected readonly cuantas = computed(() => this.llenas().filter(Boolean).length);
  /** se puede terminar con la vista de frente y al menos una a cada lado */
  protected readonly basta = computed(() => {
    const l = this.llenas();
    const c = (CASILLAS - 1) / 2;
    return l[c] && l.slice(0, c).some(Boolean) && l.slice(c + 1).some(Boolean);
  });
  protected readonly indicacion = computed(() => {
    if (!this.hayCara()) return 'Pon la cara dentro del óvalo, con buena luz';
    const l = this.llenas();
    const c = (CASILLAS - 1) / 2;
    if (!l[c]) return 'Mira de frente a la cámara';
    const quien = this.frontal() ? 'tu' : 'su';
    // giro positivo = la cara mira hacia la derecha de la imagen sin espejo = hacia la izquierda de la persona
    if (l.slice(c + 1, c + 4).some((x) => !x)) return `Gira despacio la cabeza hacia ${quien} izquierda`;
    if (l.slice(c - 3, c).some((x) => !x)) return `Ahora, despacio, hacia ${quien} derecha`;
    return '¡Casi! Un poco más de lado, o pulsa «Terminar»';
  });

  private coleccion = new Coleccion();
  private flujo: MediaStream | null = null;
  private detector: Detector | null = null;
  private bucle = 0;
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
    this.llenas.set(new Array(CASILLAS).fill(false));
    this.paso.set('inicio');
    this.mensaje.set('');
    this.progreso.set(0);
  }

  // —— con la cámara ——

  protected async camara(): Promise<void> {
    this.paso.set('preparando');
    this.mensaje.set('Encendiendo la cámara y preparando el detector…');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador no deja usar la cámara (hace falta HTTPS).');
      const [flujo] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: this.frontal() ? 'user' : 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        }),
        this.prepararDetector('video'),
      ]);
      this.flujo = flujo;
      this.paso.set('camara');
      await new Promise((r) => requestAnimationFrame(r)); // que exista el <video>
      const v = this.video()!.nativeElement;
      v.srcObject = flujo;
      await v.play();
      this.mirar();
    } catch (e) {
      this.fallo(e, 'No se pudo usar la cámara');
    }
  }

  protected async cambiarCamara(): Promise<void> {
    this.pararCamara();
    this.frontal.set(!this.frontal());
    this.coleccion = new Coleccion();
    this.llenas.set(new Array(CASILLAS).fill(false));
    await this.camara();
  }

  private mirar(): void {
    const v = this.video()?.nativeElement;
    const capa = this.capa()?.nativeElement;
    if (!v || !capa || !this.detector || !this.vivo) return;
    const paso = (): void => {
      if (this.paso() !== 'camara') return;
      this.bucle = requestAnimationFrame(paso);
      if (v.readyState < 2 || !v.videoWidth) return;
      const W = v.videoWidth;
      const H = v.videoHeight;
      const d = this.detector!.detectar(v, W, H, performance.now());
      this.hayCara.set(!!d);
      if (capa.width !== W) capa.width = W;
      if (capa.height !== H) capa.height = H;
      const g = capa.getContext('2d')!;
      g.clearRect(0, 0, W, H);
      if (!d) return;
      // unos cuantos puntos de la malla encima de la cara: se ve que la está siguiendo
      g.fillStyle = 'rgba(255, 255, 255, 0.75)';
      const r = Math.max(1.5, W / 500);
      for (let i = 0; i < 468; i += 3) g.fillRect(d.uv[i * 2] - r / 2, d.uv[i * 2 + 1] - r / 2, r, r);
      const k = this.coleccion.anadir(d, v, () => nitidez(v, d));
      if (k >= 0 && !this.llenas()[k]) this.llenas.set(this.coleccion.llenas());
      if (this.llenas().slice(1, CASILLAS - 1).every(Boolean)) void this.terminar(); // de −52° a 52°: suficiente
    };
    this.bucle = requestAnimationFrame(paso);
  }

  private pararCamara(): void {
    cancelAnimationFrame(this.bucle);
    this.flujo?.getTracks().forEach((t) => t.stop());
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
      await new Promise<void>((res, rej) => {
        v.onloadeddata = () => res();
        v.onerror = () => rej(new Error(`El vídeo ${f.name} no se puede abrir en este navegador`));
      });
      const c = document.createElement('canvas');
      const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
      c.width = Math.round(v.videoWidth * k);
      c.height = Math.round(v.videoHeight * k);
      const g = c.getContext('2d')!;
      const dur = Number.isFinite(v.duration) ? v.duration : 10;
      const paso = Math.max(0.1, dur / 90);
      for (let t = 0; t < dur && this.vivo; t += paso) {
        v.currentTime = t;
        await new Promise((r) => (v.onseeked = r));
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
      const [{ componer }, { ANCLAS_CABEZA }] = await Promise.all([import('./modelo'), import('./anclas-cabeza')]);
      const { capturas, imagenes } = this.coleccion.todas();
      const { cara, recortes } = componer(capturas, ANCLAS_CABEZA);
      if (!cara.texturas.length) throw new Error('No ha quedado ninguna foto de la cara clara.');
      const atlas = pintarAtlas(recortes, imagenes, cara.cols, cara.filas);
      this.lista.emit({ ...cara, atlas });
      this.cerrar();
    } catch (e) {
      this.fallo(e, 'No se pudo reconstruir la cara');
    }
  }

  protected quitarCara(): void {
    this.quitar.emit();
    this.cerrar();
  }

  private async prepararDetector(modo: 'foto' | 'video'): Promise<void> {
    this.detector?.cerrar();
    this.detector = null;
    const { crearDetector } = await import('./detector');
    this.detector = await crearDetector(modo);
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

/** el atlas: cada recorte de cara en su casilla de LADO_ATLAS px, en JPEG */
function pintarAtlas(recortes: Recorte[], imagenes: (HTMLCanvasElement | null)[], cols: number, filas: number): string {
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
  return c.toDataURL('image/jpeg', 0.86);
}
