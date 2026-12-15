import { ChangeDetectionStrategy, Component, signal } from '@angular/core';

// Herramienta (no sale en la demo): #/anclar genera anclas-cabeza.ts para el modelo de cabeza actual. Solo hace falta repetirlo si se
// cambia el modelo (docs/05-modelo-3d.md).
@Component({
  selector: 'app-anclar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section>
      <h1>Anclar los puntos de MediaPipe a la cabeza</h1>
      <p>Pinta la cabeza desde 15 ángulos, busca la cara en cada imagen y guarda dónde cae cada punto.</p>
      <button type="button" (click)="generar()" [disabled]="trabajando()">Generar</button>
      <h2>Vistas de prueba</h2>
      <p>
        Una cabeza inventada para probar la captura sin fotos de nadie: la de porcelana con cada zona pintada de un color, la nariz más
        grande y la mandíbula más ancha, vista desde 9 ángulos. Al subirlas, la cara reconstruida tiene que salir con esa forma y con los
        colores en su sitio.
      </p>
      <button type="button" (click)="vistasPrueba()" [disabled]="trabajando()">Generar vistas de prueba</button>
      @for (v of vistas(); track v.nombre) {
        <a [href]="v.url" [download]="v.nombre">{{ v.nombre }}</a>
      }
      <p role="status">{{ estado() }}</p>
      @if (enlace(); as e) {
        <a [href]="e" download="anclas-cabeza.ts">Descargar anclas-cabeza.ts</a>
      }
    </section>
  `,
  styles: `
    section { max-width: 640px; margin: 40px auto; padding: 0 20px; }
    button, a { font: inherit; padding: 8px 16px; border-radius: 10px; }
    a { display: inline-block; }
  `,
})
export class AnclarPagina {
  protected readonly trabajando = signal(false);
  protected readonly estado = signal('');
  protected readonly enlace = signal<string | null>(null);
  protected readonly vistas = signal<{ nombre: string; url: string }[]>([]);

  async vistasPrueba(): Promise<void> {
    this.trabajando.set(true);
    try {
      const [T, { GLTFLoader }, { zonaDe }, { ZONAS_IDS }] = await Promise.all([
        import('three'),
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('./figuras/estetica/zonas-malla'),
        import('./figuras/estetica/zonas-ids'),
      ]);
      const gltf = await new GLTFLoader().loadAsync('figuras/cabeza-v1.bin');
      let malla: import('three').Mesh | undefined;
      gltf.scene.traverse((o) => (malla ??= (o as import('three').Mesh).isMesh ? (o as import('three').Mesh) : undefined));
      gltf.scene.updateMatrixWorld(true);
      const geo = malla!.geometry.clone().applyMatrix4(malla!.matrixWorld);
      if (!geo.attributes['normal']) geo.computeVertexNormals();
      const pos = geo.attributes['position'];
      const nor = geo.attributes['normal'];
      const n = pos.count;
      // colores por zona (con la cabeza sin deformar) y luego la deformación: nariz un 35 % más grande y mandíbula más ancha
      const colores = new Float32Array(n * 3);
      const paleta = [0xe8e4de, 0xf2b8a2, 0x9cc9e8, 0xc6e3a8, 0xf5d98b, 0xd9b3e6, 0xa8e0d8, 0xf0a8c0];
      const c = new T.Color();
      const nariz = new T.Vector3(0, 0.12, 0.5);
      const p = new T.Vector3();
      for (let i = 0; i < n; i++) {
        p.set(pos.getX(i), pos.getY(i), pos.getZ(i));
        const z = zonaDe(p.x, p.y, p.z, nor.getX(i), nor.getY(i), nor.getZ(i));
        c.setHex(z ? paleta[(ZONAS_IDS.indexOf(z) % (paleta.length - 1)) + 1] : paleta[0]);
        colores.set([c.r, c.g, c.b], i * 3);
        const d = p.distanceTo(nariz);
        const k = 0.35 * Math.exp(-(d * d) / 0.012);
        p.add(p.clone().sub(nariz).multiplyScalar(k));
        const bajo = Math.min(1, Math.max(0, (0.05 - p.y) / 0.25)) * Math.min(1, Math.max(0, (p.y + 0.55) / 0.2));
        p.x *= 1 + 0.12 * bajo;
        pos.setXYZ(i, p.x, p.y, p.z);
      }
      geo.setAttribute('color', new T.BufferAttribute(colores, 3));
      geo.computeVertexNormals();
      const L = 900;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = L;
      const r = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
      r.setPixelRatio(1);
      r.setSize(L, L, false);
      r.outputColorSpace = T.SRGBColorSpace;
      const escena = new T.Scene();
      escena.background = new T.Color(0x8a9096);
      escena.add(new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 })));
      escena.add(new T.HemisphereLight(0xffffff, 0x505050, 1.4));
      const luz = new T.DirectionalLight(0xffffff, 1.3);
      escena.add(luz);
      const cam = new T.PerspectiveCamera(34, 1, 0.1, 20);
      const fuera: { nombre: string; url: string }[] = [];
      const archivos: File[] = [];
      for (const g of [-55, -40, -25, -12, 0, 12, 25, 40, 55]) {
        const a = (g * Math.PI) / 180;
        cam.position.set(Math.sin(a) * 3.6, 0.2, Math.cos(a) * 3.6);
        cam.lookAt(0, 0.12, 0);
        luz.position.set(-1, 2, 4);
        r.render(escena, cam);
        const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/jpeg', 0.92));
        const nombre = `vista-prueba-${g < 0 ? 'm' : 'p'}${String(Math.abs(g)).padStart(2, '0')}.jpg`;
        archivos.push(new File([blob], nombre, { type: 'image/jpeg' }));
        fuera.push({ nombre, url: URL.createObjectURL(blob) });
      }
      r.dispose();
      (window as unknown as { vistasPrueba?: File[] }).vistasPrueba = archivos;
      this.vistas.set(fuera);
      this.estado.set('Vistas de prueba listas.');
    } catch (e) {
      this.estado.set('No se pudo: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      this.trabajando.set(false);
    }
  }

  async generar(): Promise<void> {
    this.trabajando.set(true);
    try {
      const [T, { GLTFLoader }, mp, { crearDetector }, { anclarCabeza, archivoAnclas }] = await Promise.all([
        import('three'),
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('@mediapipe/tasks-vision'),
        import('./figuras/estetica/cara/detector'),
        import('./figuras/estetica/cara/anclar'),
      ]);
      this.estado.set('Cargando el modelo y MediaPipe…');
      const modelo = 'figuras/cabeza-v1.bin';
      const gltf = await new GLTFLoader().loadAsync(modelo);
      let malla: import('three').Mesh | undefined;
      gltf.scene.traverse((o) => (malla ??= (o as import('three').Mesh).isMesh ? (o as import('three').Mesh) : undefined));
      gltf.scene.updateMatrixWorld(true);
      const geo = malla!.geometry.clone().applyMatrix4(malla!.matrixWorld);
      if (!geo.attributes['normal']) geo.computeVertexNormals();
      const det = await crearDetector('foto');
      const a = await anclarCabeza(T, geo, det, mp.FaceLandmarker.FACE_LANDMARKS_TESSELATION, (t) => this.estado.set(t));
      det.cerrar();
      const texto = archivoAnclas(a, modelo);
      (window as unknown as { anclas?: string }).anclas = texto;
      this.enlace.set(URL.createObjectURL(new Blob([texto], { type: 'text/plain' })));
      this.estado.set(`Listo: ${a.triangulos.length / 3} triángulos.`);
    } catch (e) {
      this.estado.set('No se pudo: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      this.trabajando.set(false);
    }
  }
}
