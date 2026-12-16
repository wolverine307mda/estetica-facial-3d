import type * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ANCLA, ENFOQUE, QUINTOS, TERCIOS, zonaDe } from './zonas-malla';
import { ZONAS_IDS, type ZonaId } from './zonas-ids';
import { biseccion, campo, contorno as contornoDe, fronteras } from './fronteras';
import type { FotoPlan } from './informe';
import { PRODUCTO, type Herramienta, type MarcaPlan } from './plan';
import type { CaraPaciente } from './cara/modelo';
import type { FormaCara } from './cara/aplicar';

type Tres = typeof import('three');

export type Luz = 'estudio' | 'rasante' | 'clinica';

/** lo que se ve resaltado: la zona bajo el puntero, la elegida y un peso 0–1 por zona (búsqueda o tratamiento) */
export interface Marcas {
  hover: ZonaId | null;
  sel: ZonaId | null;
  pesos: Partial<Record<ZonaId, number>>;
  bordes: boolean;
  proporciones: boolean;
}

/** Lo que la pantalla necesita de la escena. */
export interface EscenaCara {
  marcar(m: Marcas): void;
  /** vuela a una zona, a la vista general o, con frente, a la cara de frente (proporciones y plan) */
  enfocar(id: ZonaId | null, frente?: boolean): void;
  luz(modo: Luz): void;
  /** la vuelta lenta cuando nadie la toca */
  girar(si: boolean): void;
  /** una imagen PNG de lo que se ve ahora (con fondo, para compartirla) */
  foto(fondo: string): Promise<Blob | null>;
  /** qué hace tocar o arrastrar sobre la cara en el modo «Plan» */
  herramienta(h: Herramienta): void;
  /** las marcas del plan de tratamiento (se ven solo con visible) */
  plan(marcas: MarcaPlan[], visible: boolean): void;
  /** la cara de frente y de los dos lados con las marcas numeradas, en JPEG cuadrado, para el PDF */
  fotos(numeros: Map<string, number>, fondo: string): Promise<FotoPlan[]>;
  /** pone la cara del paciente (forma y piel) sobre la cabeza, o la quita con null */
  cara(c: CaraPaciente | null): Promise<void>;
  /** la cabeza de siempre: posiciones y triángulos */
  malla(): { pos: Float32Array; indices: ArrayLike<number> };
  liberar(): void;
}

export class SinWebGL extends Error {}

/** un punto de la piel: dónde, hacia dónde mira y de qué zona es (en el marco de la cabeza) */
export interface Golpe {
  pos: [number, number, number];
  nor: [number, number, number];
  zona: ZonaId | null;
}

// glTF binario con extensión .bin: el servidor de la app no entrega .glb. Va sin comprimir porque la CSP no deja compilar WebAssembly.
// La versión va en el nombre: el service worker guarda los archivos sin huella y así uno nuevo no se confunde con el viejo.
const MODELO = 'figuras/cabeza-v1.bin'; // relativo a <base href>: así funciona también en una subcarpeta (GitHub Pages)
const N = ZONAS_IDS.length;
const indice = new Map<ZonaId, number>(ZONAS_IDS.map((id, i) => [id, i]));
const VISTA: { mira: [number, number, number]; desde: [number, number, number] } = {
  mira: [0, 0.12, 0],
  desde: [1.1, 0.3, 4.1],
};
// las proporciones se miran de frente, a la altura de los ojos
const FRENTE: typeof VISTA = { mira: [0, 0.22, 0], desde: [0, 0.26, 4.3] };

// La cabeza de «Estética facial»: escultura blanca tipo porcelana, sin texturas. Cada vértice sabe a qué zona pertenece (se calcula al cargar
// con zonaDe) y el material, con un añadido al sombreador, tiñe la zona elegida, la que hay bajo el puntero y las que pesan en una búsqueda;
// los vértices que separan dos zonas dibujan las líneas del mapa. El puntero y la cámara son de OrbitControls; tocar sin arrastrar elige zona.
export async function montarCara(
  T: Tres,
  Orbita: typeof OrbitControls,
  canvas: HTMLCanvasElement,
  op: {
    acento: string;
    linea: string;
    quieto: boolean;
    /** la etiqueta que sigue a la zona elegida: la escena solo la mueve */
    etiqueta: HTMLElement;
    /** el aviso que sigue al ratón */
    globo: HTMLElement;
    alPasar(id: ZonaId | null): void;
    alTocar(id: ZonaId | null): void;
    /** con la herramienta «punto»: dónde se ha tocado la cara */
    alPunto(g: Golpe): void;
    /** con la herramienta «línea»: el trazo hecho arrastrando sobre la cara */
    alTrazo(t: { puntos: number[]; normales: number[]; zona: ZonaId | null }): void;
    /** con la herramienta «borrar»: la marca más cercana al toque */
    alBorrar(id: string): void;
    alListo(): void;
  },
): Promise<EscenaCara> {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: false,
    });
  } catch {
    throw new SinWebGL();
  }
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.outputColorSpace = T.SRGBColorSpace;

  let geo: THREE.BufferGeometry;
  let Entorno: typeof import('three/examples/jsm/environments/RoomEnvironment.js').RoomEnvironment;
  try {
    const [{ GLTFLoader }, ent] = await Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      import('three/examples/jsm/environments/RoomEnvironment.js'),
    ]);
    Entorno = ent.RoomEnvironment;
    const gltf = await new GLTFLoader().loadAsync(MODELO);
    let malla: THREE.Mesh | undefined;
    gltf.scene.traverse((o) => {
      if (!malla && (o as THREE.Mesh).isMesh) malla = o as THREE.Mesh;
    });
    if (!malla) throw new Error('El modelo no trae malla');
    gltf.scene.updateMatrixWorld(true);
    geo = malla.geometry.clone();
    geo.applyMatrix4(malla.matrixWorld); // por si el archivo trae alguna transformación: todo en el marco canónico
    if (!geo.attributes['normal']) geo.computeVertexNormals();
  } catch (e) {
    renderer.dispose();
    throw e;
  }

  // —— a qué zona pertenece cada vértice, y por dónde pasa exactamente cada frontera (fronteras.ts: así son curvas, no dientes) ——
  const pos = geo.attributes['position'] as THREE.BufferAttribute;
  const nor = geo.attributes['normal'] as THREE.BufferAttribute;
  const nv = pos.count;
  // copias planas (x, y, z seguidos): en el archivo posición y normal pueden ir intercaladas en el mismo búfer
  const posArr = new Float32Array(nv * 3);
  const norArr = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    posArr.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3);
    norArr.set([nor.getX(i), nor.getY(i), nor.getZ(i)], i * 3);
  }
  const zonaEn = (x: number, y: number, z: number, nx: number, ny: number, nz: number): number => {
    const id = zonaDe(x, y, z, nx, ny, nz);
    return id ? indice.get(id)! : -1;
  };
  const zonas = new Float32Array(nv);
  for (let i = 0; i < nv; i++) zonas[i] = zonaEn(posArr[i * 3], posArr[i * 3 + 1], posArr[i * 3 + 2], norArr[i * 3], norArr[i * 3 + 1], norArr[i * 3 + 2]);
  const indices: ArrayLike<number> = geo.index
    ? geo.index.array
    : Uint32Array.from({ length: nv }, (_, i) => i);
  await new Promise((r) => setTimeout(r)); // deja respirar a la página entre lo que cuesta
  const front = fronteras(indices, zonas, nv, (a, b) =>
    biseccion((t) => {
      const q = (k: number): number => posArr[a * 3 + k] + (posArr[b * 3 + k] - posArr[a * 3 + k]) * t;
      const m = (k: number): number => norArr[a * 3 + k] + (norArr[b * 3 + k] - norArr[a * 3 + k]) * t;
      return zonaEn(q(0), q(1), q(2), m(0), m(1), m(2)) === zonas[a];
    }, 10),
  );
  const SEPARA = 0.0025; // las líneas, un pelo por fuera de la piel para que no parpadeen
  // lo que se ve: la cabeza de siempre o, con la cara del paciente, la deformada (las zonas y las fronteras son las mismas: cada vértice
  // sigue siendo el mismo, solo que movido)
  let posVis: Float32Array = posArr;
  let norVis: Float32Array = norArr;
  let forma: FormaCara | null = null;
  const linea = (dentro: (e: number) => boolean): Float32Array =>
    contornoDe(front, indices, zonas, dentro, posVis, norVis, SEPARA);
  /** un punto (y su normal) de la cabeza de siempre, donde se ve ahora */
  const verP = (x: number, y: number, z: number): [number, number, number] => (forma ? forma.deformar(x, y, z) : [x, y, z]);
  const verN = (p: [number, number, number], n: [number, number, number]): [number, number, number] => {
    if (!forma) return n;
    const a = forma.deformar(...p);
    const b = forma.deformar(p[0] + n[0] * 0.01, p[1] + n[1] * 0.01, p[2] + n[2] * 0.01);
    const d: [number, number, number] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...d) || 1;
    return [d[0] / l, d[1] / l, d[2] / l];
  };

  // lo que tiñe la GPU: dentro/fuera de la zona elegida, de la que está bajo el ratón y del grupo de la búsqueda (con su peso)
  const aSel = new T.BufferAttribute(new Float32Array(nv).fill(-1), 1);
  const aHover = new T.BufferAttribute(new Float32Array(nv).fill(-1), 1);
  const aPeso = new T.BufferAttribute(new Float32Array(nv).fill(-1), 1);
  const aFuerza = new T.BufferAttribute(new Float32Array(nv), 1);
  for (const a of [aSel, aHover, aPeso, aFuerza]) a.setUsage(T.DynamicDrawUsage);
  geo.setAttribute('aSel', aSel);
  geo.setAttribute('aHover', aHover);
  geo.setAttribute('aPeso', aPeso);
  geo.setAttribute('aFuerza', aFuerza);
  // las zonas del plan, cada una con el color de su producto
  const aPlan = new T.BufferAttribute(new Float32Array(nv).fill(-1), 1);
  const aPlanCol = new T.BufferAttribute(new Float32Array(nv * 3), 3);
  aPlan.setUsage(T.DynamicDrawUsage);
  aPlanCol.setUsage(T.DynamicDrawUsage);
  geo.setAttribute('aPlan', aPlan);
  geo.setAttribute('aPlanCol', aPlanCol);
  // la piel del paciente: hasta 6 vistas por vértice (su sitio en el atlas y su peso) y cuánto se ve la foto; en ceros sin cara
  const bufUv = new T.InterleavedBuffer(new Float32Array(nv * 12), 12);
  const bufPeso = new T.InterleavedBuffer(new Float32Array(nv * 8), 8);
  geo.setAttribute('aCaraA', new T.InterleavedBufferAttribute(bufUv, 4, 0));
  geo.setAttribute('aCaraB', new T.InterleavedBufferAttribute(bufUv, 4, 4));
  geo.setAttribute('aCaraC', new T.InterleavedBufferAttribute(bufUv, 4, 8));
  geo.setAttribute('aCaraPA', new T.InterleavedBufferAttribute(bufPeso, 4, 0));
  geo.setAttribute('aCaraPB', new T.InterleavedBufferAttribute(bufPeso, 4, 4));
  const campos = new Map<number, Float32Array>(); // el de cada zona sola, según se piden
  const campoDe = (z: number): Float32Array => {
    let d = campos.get(z);
    if (!d) campos.set(z, (d = campo(front, zonas, (e) => e === z, posArr)));
    return d;
  };
  const poner = (attr: THREE.BufferAttribute, z: number): void => {
    (attr.array as Float32Array).set(z >= 0 ? campoDe(z) : new Float32Array(nv).fill(-1));
    attr.needsUpdate = true;
  };
  let clavePesos = '';
  const ponerPesos = (pesos: number[]): void => {
    const clave = pesos.join(',');
    if (clave === clavePesos) return;
    clavePesos = clave;
    const enGrupo = (e: number): boolean => e >= 0 && pesos[e] > 0;
    (aPeso.array as Float32Array).set(campo(front, zonas, enGrupo, posArr));
    // la fuerza de cada vértice es la de su zona; los de fuera pegados a la frontera toman la de la zona de al lado, para que el tinte
    // llegue entero hasta el borde en vez de apagarse a mitad de triángulo
    const f = aFuerza.array as Float32Array;
    for (let i = 0; i < nv; i++) f[i] = enGrupo(zonas[i]) ? pesos[zonas[i]] : 0;
    for (let k = 0; k < front.a.length; k++) {
      const a = front.a[k];
      const b = front.b[k];
      if (enGrupo(zonas[a]) && !enGrupo(zonas[b])) f[b] = Math.max(f[b], pesos[zonas[a]]);
      else if (enGrupo(zonas[b]) && !enGrupo(zonas[a])) f[a] = Math.max(f[a], pesos[zonas[b]]);
    }
    aPeso.needsUpdate = aFuerza.needsUpdate = true;
  };
  geo.setAttribute('zona', new T.BufferAttribute(zonas, 1));
  geo.computeBoundingSphere();

  // —— el material: porcelana mate con un velo de satén, y el añadido que tiñe zonas ——
  const uni = {
    uTiempo: { value: 0 },
    uAcento: { value: new T.Color(op.acento) },
    uPlan: { value: 0 },
    uCara: { value: 0 },
    tCara: { value: null as THREE.Texture | null },
  };
  const mat = new T.MeshPhysicalMaterial({
    color: 0xe8e4de,
    roughness: 0.52,
    metalness: 0,
    sheen: 0.35,
    sheenRoughness: 0.6,
    sheenColor: new T.Color(0xffffff),
    clearcoat: 0.12,
    clearcoatRoughness: 0.5,
  });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uni);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aSel;
        attribute float aHover;
        attribute float aPeso;
        attribute float aFuerza;
        attribute float aPlan;
        attribute vec3 aPlanCol;
        attribute vec4 aCaraA;
        attribute vec4 aCaraB;
        attribute vec4 aCaraC;
        attribute vec4 aCaraPA;
        attribute vec4 aCaraPB;
        varying vec4 vCaraA;
        varying vec4 vCaraB;
        varying vec4 vCaraC;
        varying vec4 vCaraPA;
        varying vec4 vCaraPB;
        varying float vSel;
        varying float vHover;
        varying float vPeso;
        varying float vFuerza;
        varying float vPlan;
        varying vec3 vPlanCol;
`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vSel = aSel; vHover = aHover; vPeso = aPeso; vFuerza = aFuerza; vPlan = aPlan; vPlanCol = aPlanCol;
        vCaraA = aCaraA; vCaraB = aCaraB; vCaraC = aCaraC; vCaraPA = aCaraPA; vCaraPB = aCaraPB;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTiempo;
        uniform vec3 uAcento;
        uniform float uPlan;
        uniform float uCara;
        uniform sampler2D tCara;
        varying vec4 vCaraA;
        varying vec4 vCaraB;
        varying vec4 vCaraC;
        varying vec4 vCaraPA;
        varying vec4 vCaraPB;
        varying float vPlan;
        varying vec3 vPlanCol;
        varying float vSel;
        varying float vHover;
        varying float vPeso;
        varying float vFuerza;
        // dentro (> 0) o fuera, con el borde suavizado justo un píxel: nítido pero sin dientes
        float dentro(float d) { float e = max(fwidth(d), 1e-4); return smoothstep(-e, e, d); }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // la piel del paciente: la mezcla de las vistas que mejor ven este punto, fundida con la porcelana fuera de la cara
        if (uCara > 0.5) {
          vec3 piel = texture2D(tCara, vCaraA.xy).rgb * vCaraPA.x + texture2D(tCara, vCaraA.zw).rgb * vCaraPA.y
            + texture2D(tCara, vCaraB.xy).rgb * vCaraPA.z + texture2D(tCara, vCaraB.zw).rgb * vCaraPA.w
            + texture2D(tCara, vCaraC.xy).rgb * vCaraPB.x + texture2D(tCara, vCaraC.zw).rgb * vCaraPB.y;
          diffuseColor.rgb = mix(diffuseColor.rgb, piel, clamp(vCaraPB.z, 0.0, 1.0));
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vPlanCol, dentro(vPlan) * uPlan * 0.6);
        float pulso = 0.5 + 0.5 * sin(uTiempo * 2.6);
        float w = max(max(dentro(vSel) * (0.78 + 0.22 * pulso), dentro(vHover) * 0.5), dentro(vPeso) * vFuerza * 0.82);
        diffuseColor.rgb = mix(diffuseColor.rgb, uAcento, w * 0.6);
        totalEmissiveRadiance += uAcento * w * 0.16;
        // un filo de luz en el contorno, como en las fotos de estudio
        float filo = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);
        totalEmissiveRadiance += vec3(0.05, 0.055, 0.065) * filo;`,
      );
  };
  const cabeza = new T.Mesh(geo, mat);
  const escena = new T.Scene();
  escena.add(cabeza);

  // el mapa de zonas (todas las fronteras, discretas; se calcula la primera vez que se pide) y el contorno de la elegida, del color del tema
  const geoMapa = new T.BufferGeometry();
  let mapaHecho = false;
  const hacerMapa = (): void => {
    if (mapaHecho) return;
    mapaHecho = true;
    // el contorno de cada zona: una frontera la dibujan sus dos zonas casi en el mismo sitio; como la línea es opaca, no se nota
    const trozos: Float32Array[] = [];
    for (let z = 0; z < N; z++) trozos.push(linea((e) => e === z));
    const total = trozos.reduce((n, t) => n + t.length, 0);
    const todo = new Float32Array(total);
    let o = 0;
    for (const t of trozos) {
      todo.set(t, o);
      o += t.length;
    }
    geoMapa.setAttribute('position', new T.BufferAttribute(todo, 3));
    geoMapa.computeBoundingSphere();
  };
  // opaco (sin transparencia, para que donde se cruzan dos fronteras no salga más oscuro): el gris del tema mezclado con la porcelana
  const matMapa = new T.LineBasicMaterial({
    color: new T.Color(op.linea).lerp(new T.Color(0xe8e4de), 0.35),
  });
  const mapa = new T.LineSegments(geoMapa, matMapa);
  mapa.visible = false;
  escena.add(mapa);
  const geoContorno = new T.BufferGeometry();
  const matContorno = new T.LineBasicMaterial({
    color: new T.Color(op.acento),
    transparent: true,
    opacity: 0.95,
  });
  const contorno = new T.LineSegments(geoContorno, matContorno);
  contorno.renderOrder = 2;
  escena.add(contorno);
  const trazarContorno = (z: number): void => {
    geoContorno.setAttribute(
      'position',
      new T.BufferAttribute(z >= 0 ? linea((e) => e === z) : new Float32Array(0), 3),
    );
    geoContorno.computeBoundingSphere();
  };

  // —— el plan de tratamiento: bolitas en los pinchazos, tubos finos en las líneas y las zonas teñidas con su contorno ——
  const grupoPlan = new T.Group();
  escena.add(grupoPlan);
  const geoBola = new T.SphereGeometry(0.0105, 16, 12);
  const geoCabo = new T.SphereGeometry(0.0062, 12, 8); // la entrada de una línea (por donde entra la aguja o el hilo)
  const matsPlan = new Map<string, THREE.MeshStandardMaterial>();
  const matDe = (color: string): THREE.MeshStandardMaterial => {
    let m = matsPlan.get(color);
    if (!m) {
      const c = new T.Color(color);
      m = new T.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.3, roughness: 0.45, metalness: 0 });
      matsPlan.set(color, m);
    }
    return m;
  };
  const geoContornoPlan = new T.BufferGeometry();
  const matContornoPlan = new T.LineBasicMaterial({ vertexColors: true });
  const contornoPlan = new T.LineSegments(geoContornoPlan, matContornoPlan);
  contornoPlan.renderOrder = 3;
  escena.add(contornoPlan);
  // el trazo mientras se dibuja: una línea simple, encima de todo
  const geoTrazo = new T.BufferGeometry();
  const matTrazo = new T.LineBasicMaterial({ color: new T.Color(op.acento), depthTest: false, transparent: true });
  const trazoVivo = new T.Line(geoTrazo, matTrazo);
  trazoVivo.renderOrder = 12;
  escena.add(trazoVivo);
  const FUERA = 0.004; // las marcas, un pelo por fuera de la piel
  let marcasPlan: MarcaPlan[] = [];
  const lados = (m: MarcaPlan): number[] => (m.espejo && m.tipo !== 'zona' ? [1, -1] : [1]);
  const pintarPlan = (marcas: MarcaPlan[], visible: boolean): void => {
    marcasPlan = marcas;
    for (const o of [...grupoPlan.children]) {
      const g = (o as THREE.Mesh).geometry;
      if (g !== geoBola && g !== geoCabo) g.dispose();
      grupoPlan.remove(o);
    }
    grupoPlan.visible = contornoPlan.visible = visible;
    uni.uPlan.value = visible ? 1 : 0;
    const colorZona = new Map<number, THREE.Color>();
    for (const m of marcas) {
      const color = PRODUCTO[m.producto]?.color ?? '#888888';
      if (m.tipo === 'zona') {
        if (m.zona) colorZona.set(indice.get(m.zona)!, new T.Color(color));
        continue;
      }
      const mat = matDe(color);
      for (const lado of lados(m)) {
        // las marcas se guardan en la cabeza de siempre y se pintan donde se ve cada punto
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i + 2 < m.puntos.length; i += 3) {
          const p: [number, number, number] = [m.puntos[i] * lado, m.puntos[i + 1], m.puntos[i + 2]];
          const v = verP(...p);
          const n = verN(p, [m.normales[i] * lado, m.normales[i + 1], m.normales[i + 2]]);
          pts.push(new T.Vector3(v[0] + n[0] * FUERA, v[1] + n[1] * FUERA, v[2] + n[2] * FUERA));
        }
        if (m.tipo === 'punto' && pts.length) {
          const b = new T.Mesh(geoBola, mat);
          b.position.copy(pts[0]);
          grupoPlan.add(b);
        } else if (pts.length >= 2) {
          const curva = new T.CatmullRomCurve3(pts, false, 'centripetal');
          grupoPlan.add(new T.Mesh(new T.TubeGeometry(curva, Math.min(240, pts.length * 4), 0.0042, 6, false), mat));
          const cabo = new T.Mesh(geoCabo, mat);
          cabo.position.copy(pts[0]);
          grupoPlan.add(cabo);
        }
      }
    }
    // las zonas: el mismo borde exacto que la zona elegida, con el color de su producto hasta el filo
    const enPlan = (e: number): boolean => colorZona.has(e);
    (aPlan.array as Float32Array).set(colorZona.size ? campo(front, zonas, enPlan, posArr) : new Float32Array(nv).fill(-1));
    const col = aPlanCol.array as Float32Array;
    col.fill(0);
    for (let i = 0; i < nv; i++) {
      const c = colorZona.get(zonas[i]);
      if (c) col.set([c.r, c.g, c.b], i * 3);
    }
    for (let k = 0; k < front.a.length; k++) {
      const a = front.a[k];
      const b = front.b[k];
      const ca = colorZona.get(zonas[a]);
      const cb = colorZona.get(zonas[b]);
      if (ca && !cb) col.set([ca.r, ca.g, ca.b], b * 3);
      else if (cb && !ca) col.set([cb.r, cb.g, cb.b], a * 3);
    }
    aPlan.needsUpdate = aPlanCol.needsUpdate = true;
    const trozos: Float32Array[] = [];
    const colores: number[] = [];
    for (const [z, c] of colorZona) {
      const l = linea((e) => e === z);
      trozos.push(l);
      for (let i = 0; i < l.length / 3; i++) colores.push(c.r, c.g, c.b);
    }
    const todo = new Float32Array(trozos.reduce((n, t) => n + t.length, 0));
    let o = 0;
    for (const t of trozos) {
      todo.set(t, o);
      o += t.length;
    }
    geoContornoPlan.setAttribute('position', new T.BufferAttribute(todo, 3));
    geoContornoPlan.setAttribute('color', new T.BufferAttribute(new Float32Array(colores), 3));
    geoContornoPlan.computeBoundingSphere();
  };

  const pmrem = new T.PMREMGenerator(renderer);
  const entorno = pmrem.fromScene(new Entorno(), 0.04).texture;
  pmrem.dispose();
  escena.environment = entorno;

  // —— luces: tres montajes (estudio, rasante para ver el relieve y clínica, plana) que se funden al cambiar ——
  const cielo = new T.HemisphereLight(0xf4f6ff, 0x30302c, 1);
  const clave = new T.DirectionalLight(0xfff4ea, 2);
  const relleno = new T.DirectionalLight(0xdfe8ff, 0.6);
  const contra = new T.DirectionalLight(0xffffff, 1.2);
  escena.add(cielo, clave, relleno, contra);
  const MONTAJES: Record<
    Luz,
    {
      cielo: number;
      clave: [number, number, number, number];
      relleno: number;
      contra: number;
      env: number;
    }
  > = {
    estudio: { cielo: 0.55, clave: [-3, 3.2, 4, 2.3], relleno: 0.55, contra: 1.4, env: 0.55 },
    rasante: { cielo: 0.12, clave: [5.5, 0.6, 0.6, 3.4], relleno: 0.05, contra: 0.5, env: 0.12 },
    clinica: { cielo: 1.05, clave: [0, 2, 5, 1.6], relleno: 0.9, contra: 0.5, env: 0.85 },
  };
  relleno.position.set(3.5, 0.4, 3);
  contra.position.set(-1.5, 2.5, -4);
  let montaje = MONTAJES.estudio;
  const aplicarLuz = (k: number): void => {
    cielo.intensity += (montaje.cielo - cielo.intensity) * k;
    const [x, y, z, i] = montaje.clave;
    clave.position.lerp(new T.Vector3(x, y, z), k);
    clave.intensity += (i - clave.intensity) * k;
    relleno.intensity += (montaje.relleno - relleno.intensity) * k;
    contra.intensity += (montaje.contra - contra.intensity) * k;
    escena.environmentIntensity += (montaje.env - escena.environmentIntensity) * k;
  };
  aplicarLuz(1);

  // —— las proporciones: tercios (horizontales) y quintos (verticales) en un plano delante de la cara ——
  const guias = new T.Group();
  const matGuia = new T.LineBasicMaterial({
    color: new T.Color(op.acento),
    transparent: true,
    opacity: 0.85,
    depthTest: false,
  });
  const matGuia2 = new T.LineDashedMaterial({
    color: new T.Color(op.linea),
    transparent: true,
    opacity: 0.7,
    dashSize: 0.03,
    gapSize: 0.02,
    depthTest: false,
  });
  const delante = 0.42; // a la profundidad media de los puntos que marcan (ojos, glabela, subnasale): de frente casi no hay paralaje; se pintan encima
  const alturas = [TERCIOS.trichion, TERCIOS.glabela, TERCIOS.subnasale, TERCIOS.menton];
  const anchoCara = Math.max(...QUINTOS.map(Math.abs)) + 0.12;
  for (const y of alturas) {
    const g = new T.BufferGeometry().setFromPoints([
      new T.Vector3(-anchoCara, y, delante),
      new T.Vector3(anchoCara, y, delante),
    ]);
    guias.add(new T.Line(g, matGuia));
  }
  for (const x of QUINTOS) {
    const g = new T.BufferGeometry().setFromPoints([
      new T.Vector3(x, alturas[1] + 0.06, delante),
      new T.Vector3(x, alturas[2] - 0.02, delante),
    ]);
    const l = new T.Line(g, matGuia2);
    l.computeLineDistances();
    guias.add(l);
  }
  guias.visible = false;
  guias.renderOrder = 10;
  escena.add(guias);

  // —— cámara y órbita ——
  const camara = new T.PerspectiveCamera(30, 1, 0.05, 60);
  camara.position.set(...VISTA.desde);
  const orbita = new Orbita(camara, canvas);
  orbita.target.set(...VISTA.mira);
  orbita.enableDamping = true;
  orbita.dampingFactor = 0.08;
  orbita.enablePan = false;
  orbita.minDistance = 1.6;
  orbita.maxDistance = 8;
  orbita.rotateSpeed = 0.7;
  orbita.zoomSpeed = 0.8;
  orbita.minPolarAngle = 0.35; // ni por encima de la coronilla ni por debajo de la base del cuello
  orbita.maxPolarAngle = Math.PI - 0.5;
  orbita.autoRotateSpeed = 0.55;
  orbita.update();

  // el viaje de la cámara a una zona: interpola destino y posición con una curva suave
  let viaje: {
    t0: number;
    dur: number;
    m0: THREE.Vector3;
    m1: THREE.Vector3;
    d0: THREE.Vector3;
    d1: THREE.Vector3;
  } | null = null;
  const enfocar = (id: ZonaId | null, frente = false): void => {
    const e = frente ? FRENTE : id ? ENFOQUE[id] : VISTA;
    const m1 = new T.Vector3(...e.mira);
    // un poco más lejos de lo que marca ENFOQUE: se ve la zona con su contexto alrededor
    const d1 = new T.Vector3(...e.desde)
      .sub(m1)
      .multiplyScalar(id ? 1.6 : 1)
      .add(m1);
    if (op.quieto) {
      orbita.target.copy(m1);
      camara.position.copy(d1);
      orbita.update();
      return;
    }
    viaje = {
      t0: performance.now(),
      dur: 1100,
      m0: orbita.target.clone(),
      m1,
      d0: camara.position.clone(),
      d1,
    };
  };
  const suave = (x: number): number => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

  // —— el puntero: pasar (solo con ratón) y tocar sin arrastrar ——
  const rayo = new T.Raycaster();
  const p = new T.Vector2();
  const golpe = (x: number, y: number): Golpe | null => {
    const r = canvas.getBoundingClientRect();
    p.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    rayo.setFromCamera(p, camara);
    const h = rayo.intersectObject(cabeza, false)[0];
    if (!h?.face) return null;
    // la zona del punto exacto tocado (con la misma regla que dibuja las fronteras), no la del primer vértice del triángulo
    let q = cabeza.worldToLocal(h.point.clone());
    let n = h.face.normal.clone().normalize();
    if (forma) {
      // con la cara del paciente, el mismo sitio del triángulo en la cabeza de siempre: ahí se guardan las marcas
      const V = (arr: Float32Array, i: number): THREE.Vector3 => new T.Vector3(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]);
      const { a, b, c } = h.face;
      const bar = T.Triangle.getBarycoord(q, V(posVis, a), V(posVis, b), V(posVis, c), new T.Vector3());
      if (bar) {
        const A = V(posArr, a);
        const B = V(posArr, b);
        const C = V(posArr, c);
        q = A.clone().multiplyScalar(bar.x).add(B.clone().multiplyScalar(bar.y)).add(C.clone().multiplyScalar(bar.z));
        n = new T.Triangle(A, B, C).getNormal(new T.Vector3());
      }
    }
    const z = zonaEn(q.x, q.y, q.z, n.x, n.y, n.z);
    return { pos: [q.x, q.y, q.z], nor: [n.x, n.y, n.z], zona: z >= 0 ? ZONAS_IDS[z] : null };
  };
  const zonaBajo = (x: number, y: number): ZonaId | null => golpe(x, y)?.zona ?? null;

  // —— las herramientas del plan ——
  let herr: Herramienta = 'mover';
  // la línea se dibuja arrastrando sobre la cara: mientras, la órbita se aparta (si se empieza fuera de la cara, se gira como siempre)
  let trazo: { puntos: number[]; normales: number[]; zonas: (ZonaId | null)[]; id: number; t: number } | null = null;
  const verTrazo = (): void => {
    geoTrazo.setAttribute('position', new T.BufferAttribute(new Float32Array(trazo?.puntos ?? []), 3));
    geoTrazo.computeBoundingSphere();
  };
  const alBajarTrazo = (e: PointerEvent): void => {
    if (herr !== 'linea' || e.button > 0) return;
    const g = golpe(e.clientX, e.clientY);
    if (!g) return;
    orbita.enabled = false;
    trazo = { puntos: [...g.pos], normales: [...g.nor], zonas: [g.zona], id: e.pointerId, t: 0 };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ya no está */
    }
    verTrazo();
  };
  const alMoverTrazo = (e: PointerEvent): void => {
    if (!trazo || e.pointerId !== trazo.id) return;
    const ahora = performance.now();
    if (ahora - trazo.t < 16) return; // un rayo por cuadro basta
    trazo.t = ahora;
    const g = golpe(e.clientX, e.clientY);
    if (!g) return;
    const n = trazo.puntos.length;
    const d = Math.hypot(g.pos[0] - trazo.puntos[n - 3], g.pos[1] - trazo.puntos[n - 2], g.pos[2] - trazo.puntos[n - 1]);
    if (d < 0.008) return;
    trazo.puntos.push(...g.pos);
    trazo.normales.push(...g.nor);
    trazo.zonas.push(g.zona);
    verTrazo();
  };
  const alSoltarTrazo = (e: PointerEvent): void => {
    if (!trazo || e.pointerId !== trazo.id) return;
    const t = trazo;
    trazo = null;
    orbita.enabled = true;
    verTrazo();
    let largo = 0;
    for (let i = 3; i < t.puntos.length; i += 3)
      largo += Math.hypot(t.puntos[i] - t.puntos[i - 3], t.puntos[i + 1] - t.puntos[i - 2], t.puntos[i + 2] - t.puntos[i - 1]);
    if (largo < 0.02) return; // un toque o un temblor: no es una línea
    // la zona de la línea: la que más pisa
    const veces = new Map<ZonaId | null, number>();
    for (const z of t.zonas) veces.set(z, (veces.get(z) ?? 0) + 1);
    const zona = [...veces.entries()].filter(([z]) => z).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    op.alTrazo({ puntos: t.puntos, normales: t.normales, zona });
  };
  /** la marca que queda más cerca del toque (en pantalla), mirando hacia la cámara; si no, la zona marcada que hay debajo */
  const marcaCerca = (x: number, y: number): string | null => {
    const r = canvas.getBoundingClientRect();
    const v = new T.Vector3();
    const n = new T.Vector3();
    let mejor: string | null = null;
    let dmin = 22;
    for (const m of marcasPlan) {
      if (m.tipo === 'zona') continue;
      for (const lado of lados(m))
        for (let i = 0; i + 2 < m.puntos.length; i += 3) {
          const p: [number, number, number] = [m.puntos[i] * lado, m.puntos[i + 1], m.puntos[i + 2]];
          v.set(...verP(...p));
          n.set(...verN(p, [m.normales[i] * lado, m.normales[i + 1], m.normales[i + 2]]));
          if (n.dot(camara.position.clone().sub(v)) <= 0) continue;
          v.project(camara);
          const d = Math.hypot(((v.x + 1) / 2) * r.width + r.left - x, ((1 - v.y) / 2) * r.height + r.top - y);
          if (d < dmin) {
            dmin = d;
            mejor = m.id;
          }
        }
    }
    if (mejor) return mejor;
    const z = zonaBajo(x, y);
    return (z && [...marcasPlan].reverse().find((m) => m.tipo === 'zona' && m.zona === z)?.id) || null;
  };
  let pendiente: PointerEvent | null = null; // el raycast va a lo sumo una vez por cuadro
  let hoverActual: ZonaId | null = null;
  let arrastrando = false;
  let inicio: { x: number; y: number; t: number } | null = null;
  const alMover = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse') return;
    pendiente = e;
    op.globo.style.transform = `translate(${e.clientX - canvas.getBoundingClientRect().left}px, ${e.clientY - canvas.getBoundingClientRect().top}px)`;
  };
  const alSalir = (): void => {
    pendiente = null;
    if (hoverActual) op.alPasar((hoverActual = null));
  };
  const alBajar = (e: PointerEvent): void => {
    inicio = { x: e.clientX, y: e.clientY, t: performance.now() };
    viaje = null; // si estaba volando, manda el usuario
  };
  const alSubir = (e: PointerEvent): void => {
    if (!inicio) return;
    const quieto =
      Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) < 7 &&
      performance.now() - inicio.t < 500;
    inicio = null;
    if (!quieto) return;
    if (herr === 'punto') {
      const g = golpe(e.clientX, e.clientY);
      if (g) op.alPunto(g);
    } else if (herr === 'borrar') {
      const id = marcaCerca(e.clientX, e.clientY);
      if (id) op.alBorrar(id);
    } else if (herr !== 'linea') op.alTocar(zonaBajo(e.clientX, e.clientY));
  };
  orbita.addEventListener('start', () => (arrastrando = true));
  orbita.addEventListener('end', () => (arrastrando = false));
  // el trazo escucha antes que la órbita (fase de captura): así puede apartarla antes de que empiece a girar
  canvas.addEventListener('pointerdown', alBajarTrazo, { capture: true });
  canvas.addEventListener('pointermove', alMoverTrazo);
  canvas.addEventListener('pointerup', alSoltarTrazo);
  canvas.addEventListener('pointercancel', alSoltarTrazo);
  canvas.addEventListener('pointermove', alMover);
  canvas.addEventListener('pointerleave', alSalir);
  canvas.addEventListener('pointerdown', alBajar);
  canvas.addEventListener('pointerup', alSubir);

  // —— tamaño y visibilidad ——
  let w = 0;
  let h = 0;
  const ajustar = (): void => {
    const r = canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    w = r.width;
    h = r.height;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camara.aspect = w / h;
    // en pantallas altas y estrechas (móvil) se abre el ángulo para que quepa la cabeza entera
    camara.fov = w / h < 0.8 ? 38 : 30;
    camara.updateProjectionMatrix();
  };
  const obs = new ResizeObserver(ajustar);
  obs.observe(canvas);
  ajustar();
  let visible = true;
  const inter = new IntersectionObserver((e) => (visible = e.some((x) => x.isIntersecting)));
  inter.observe(canvas);

  // —— la etiqueta de la zona elegida: su ancla proyectada en pantalla; se esconde si queda detrás de la cabeza ——
  let sel: ZonaId | null = null;
  const ancla = new T.Vector3();
  const haciaCam = new T.Vector3();
  const centro = new T.Vector3(0, 0.1, 0);
  const moverEtiqueta = (): void => {
    if (!sel) return;
    ancla.set(...verP(...ANCLA[sel]));
    // la normal aproximada del ancla: desde el centro de la cabeza hacia fuera
    haciaCam.copy(camara.position).sub(ancla).normalize();
    const fuera = ancla.clone().sub(centro).normalize();
    const delanteDeCam = haciaCam.dot(fuera) > -0.05;
    const v = ancla.clone().project(camara);
    op.etiqueta.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
    op.etiqueta.toggleAttribute('data-oculta', !delanteDeCam);
  };

  let raf = 0;
  let girarSi = false;
  let listo = false;
  let ultimo = performance.now();
  const cuadro = (ahora: number): void => {
    raf = requestAnimationFrame(cuadro);
    if (!visible || document.hidden || !w) return;
    const dt = Math.min(0.05, (ahora - ultimo) / 1000);
    ultimo = ahora;
    uni.uTiempo.value = op.quieto ? 0 : ahora / 1000;
    aplicarLuz(Math.min(1, dt * 4));
    if (viaje) {
      const k = Math.min(1, (ahora - viaje.t0) / viaje.dur);
      const s = suave(k);
      orbita.target.lerpVectors(viaje.m0, viaje.m1, s);
      camara.position.lerpVectors(viaje.d0, viaje.d1, s);
      // por el camino se separa un poco de la cara, para no atravesarla al rodearla
      const radio = viaje.d0.distanceTo(viaje.m0) * (1 - s) + viaje.d1.distanceTo(viaje.m1) * s;
      const dir = camara.position.clone().sub(orbita.target);
      dir.setLength(radio + Math.sin(s * Math.PI) * 0.6);
      camara.position.copy(orbita.target).add(dir);
      if (k >= 1) viaje = null;
    }
    orbita.autoRotate = girarSi && !viaje && !arrastrando && !op.quieto;
    orbita.update(dt);
    if (pendiente && !arrastrando) {
      const z = zonaBajo(pendiente.clientX, pendiente.clientY);
      pendiente = null;
      if (z !== hoverActual) op.alPasar((hoverActual = z));
    }
    renderer.render(escena, camara);
    moverEtiqueta();
    if (!listo) {
      listo = true;
      op.alListo();
    }
  };
  raf = requestAnimationFrame(cuadro);

  let hoverPuesto = -1;
  let selPuesta = -1;
  let cursor = '';
  const ponerCursor = (): void => {
    canvas.style.cursor = herr === 'punto' || herr === 'linea' || herr === 'borrar' ? 'crosshair' : cursor;
  };

  // las marcas numeradas sobre una foto: un círculo con su número, apartado del punto hacia fuera de la cara y unido con un hilo
  // (k agranda las etiquetas en las vistas que van pequeñas en el PDF)
  const numerar = (g: CanvasRenderingContext2D, L: number, nums: Map<string, number>, k = 1): void => {
    const c = new T.Vector3(0, 0.15, 0.3).project(camara);
    const cx = ((c.x + 1) / 2) * L;
    const cy = ((1 - c.y) / 2) * L;
    const v = new T.Vector3();
    const n = new T.Vector3();
    const dir = new T.Vector3();
    const centroCabeza = new T.Vector3(0, 0.1, 0);
    const etiquetas: { sx: number; sy: number; lx: number; ly: number; color: string; n: string }[] = [];
    for (const m of marcasPlan) {
      const color = PRODUCTO[m.producto]?.color ?? '#888888';
      const anclas: { p: [number, number, number]; n: [number, number, number] }[] = [];
      if (m.tipo === 'zona') {
        if (!m.zona) continue;
        const a = ANCLA[m.zona];
        const fuera = (p: [number, number, number]): [number, number, number] => {
          const d = new T.Vector3(...p).sub(centroCabeza).normalize();
          return [d.x, d.y, d.z];
        };
        anclas.push({ p: verP(...a), n: fuera(a) });
        if (Math.abs(a[0]) > 0.01) anclas.push({ p: verP(-a[0], a[1], a[2]), n: fuera([-a[0], a[1], a[2]]) });
      } else {
        const k = Math.floor(m.puntos.length / 6) * 3; // en las líneas, el punto del medio
        for (const lado of lados(m)) {
          const p: [number, number, number] = [m.puntos[k] * lado, m.puntos[k + 1], m.puntos[k + 2]];
          anclas.push({ p: verP(...p), n: verN(p, [m.normales[k] * lado, m.normales[k + 1], m.normales[k + 2]]) });
        }
      }
      for (const a of anclas) {
        v.set(...a.p);
        n.set(...a.n);
        dir.copy(camara.position).sub(v);
        const dist = dir.length();
        if (n.dot(dir.normalize()) < 0.12) continue; // de espaldas a la cámara
        rayo.set(camara.position, v.clone().sub(camara.position).normalize());
        const h = rayo.intersectObject(cabeza, false)[0];
        if (h && h.distance < dist - 0.03) continue; // tapada por otra parte de la cara
        v.project(camara);
        const sx = ((v.x + 1) / 2) * L;
        const sy = ((1 - v.y) / 2) * L;
        let dx = sx - cx;
        let dy = sy - cy;
        const l = Math.hypot(dx, dy) || 1;
        dx /= l;
        dy /= l;
        if (l < 2) [dx, dy] = [0.7, -0.7];
        const off = L * 0.05 * k;
        etiquetas.push({ sx, sy, lx: sx + dx * off, ly: sy + dy * off, color, n: String(nums.get(m.id) ?? '') });
      }
    }
    // las etiquetas que se pisan (marcas juntas, como el entrecejo o los labios) se empujan unas a otras hasta que caben
    const radio = L * 0.018 * k;
    const hueco = radio * 2 + L * 0.006 * k;
    for (let vuelta = 0; vuelta < 60; vuelta++) {
      let movida = false;
      for (let i = 0; i < etiquetas.length; i++)
        for (let j = i + 1; j < etiquetas.length; j++) {
          const a = etiquetas[i];
          const b = etiquetas[j];
          let ex = b.lx - a.lx;
          let ey = b.ly - a.ly;
          const d = Math.hypot(ex, ey);
          if (d >= hueco) continue;
          if (d < 0.01) [ex, ey] = [j % 2 ? 1 : -1, 0.3];
          const l = Math.hypot(ex, ey);
          const empuje = (hueco - d) / 2 + 0.5;
          a.lx -= (ex / l) * empuje;
          a.ly -= (ey / l) * empuje;
          b.lx += (ex / l) * empuje;
          b.ly += (ey / l) * empuje;
          movida = true;
        }
      if (!movida) break;
    }
    for (const e of etiquetas) {
      g.strokeStyle = e.color;
      g.lineWidth = L * 0.0028 * k;
      g.beginPath();
      g.moveTo(e.sx, e.sy);
      g.lineTo(e.lx, e.ly);
      g.stroke();
    }
    for (const e of etiquetas) {
      g.strokeStyle = e.color;
      g.beginPath();
      g.arc(e.lx, e.ly, radio, 0, Math.PI * 2);
      g.fillStyle = '#ffffff';
      g.fill();
      g.lineWidth = L * 0.0042 * k;
      g.stroke();
      g.fillStyle = '#1a1a1e';
      g.font = `600 ${Math.round(L * 0.019 * k)}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(e.n, e.lx, e.ly + 1);
    }
  };

  return {
    marcar(m) {
      const hv = m.hover ? indice.get(m.hover)! : -1;
      if (hv !== hoverPuesto) poner(aHover, (hoverPuesto = hv));
      if (m.bordes) hacerMapa();
      mapa.visible = m.bordes;
      const s = m.sel ? indice.get(m.sel)! : -1;
      if (s !== selPuesta || !geoContorno.attributes['position']) {
        trazarContorno(s);
        poner(aSel, (selPuesta = s));
      }
      ponerPesos(ZONAS_IDS.map((id) => m.pesos[id] ?? 0));
      if (m.proporciones && !guias.visible) enfocar(null, true);
      guias.visible = m.proporciones;
      sel = m.sel;
      op.etiqueta.toggleAttribute('data-oculta', !sel);
      cursor = m.hover ? 'pointer' : '';
      ponerCursor();
    },
    enfocar,
    luz(modo) {
      montaje = MONTAJES[modo];
      if (op.quieto) aplicarLuz(1);
    },
    girar(si) {
      girarSi = si;
    },
    foto(fondo) {
      // se pinta sobre un lienzo con el fondo de la pantalla: el WebGL es transparente
      renderer.render(escena, camara);
      const c = document.createElement('canvas');
      c.width = canvas.width;
      c.height = canvas.height;
      const g = c.getContext('2d');
      if (!g) return Promise.resolve(null);
      g.fillStyle = fondo;
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(canvas, 0, 0);
      return new Promise((res) => c.toBlob(res, 'image/png'));
    },
    herramienta(h) {
      herr = h;
      if (h !== 'linea' && trazo) {
        trazo = null;
        orbita.enabled = true;
        verTrazo();
      }
      ponerCursor();
    },
    plan(marcas, visible) {
      pintarPlan(marcas, visible);
    },
    async fotos(nums, fondo) {
      // tres cámaras fijas, con luz clínica y sin guías ni mapa; se pinta, se copia y se deja todo como estaba antes de que se vea nada
      const L = 900;
      // los lados se miran más de cerca y algo por delante del centro de la cabeza: en el PDF van a la mitad de tamaño
      const vistas: { titulo: string; desde: [number, number, number]; mira: [number, number, number]; k: number }[] = [
        { titulo: 'Frente', desde: [0, 0.22, 3.75], mira: [0, 0.17, 0], k: 1 },
        // la cara mira hacia +Z: su lado derecho es el de -X
        { titulo: 'Lado derecho', desde: [-2.05, 0.24, 2.3], mira: [0, 0.16, 0.12], k: 1.65 },
        { titulo: 'Lado izquierdo', desde: [2.05, 0.24, 2.3], mira: [0, 0.16, 0.12], k: 1.65 },
      ];
      const antes = {
        pos: camara.position.clone(),
        montaje,
        guias: guias.visible,
        mapa: mapa.visible,
        plan: uni.uPlan.value,
        grupo: grupoPlan.visible,
        contorno: contornoPlan.visible,
      };
      montaje = MONTAJES.clinica;
      aplicarLuz(1);
      guias.visible = mapa.visible = false;
      uni.uPlan.value = 1;
      grupoPlan.visible = contornoPlan.visible = true;
      renderer.setPixelRatio(1);
      renderer.setSize(L, L, false);
      camara.aspect = 1;
      camara.fov = 30;
      camara.updateProjectionMatrix();
      const lienzos = vistas.map((vista) => {
        camara.position.set(...vista.desde);
        camara.lookAt(...vista.mira);
        camara.updateMatrixWorld();
        renderer.render(escena, camara);
        const c = document.createElement('canvas');
        c.width = c.height = L;
        const g = c.getContext('2d')!;
        g.fillStyle = fondo;
        g.fillRect(0, 0, L, L);
        g.drawImage(canvas, 0, 0, L, L);
        numerar(g, L, nums, vista.k);
        return { titulo: vista.titulo, c };
      });
      montaje = antes.montaje;
      aplicarLuz(1);
      guias.visible = antes.guias;
      mapa.visible = antes.mapa;
      uni.uPlan.value = antes.plan;
      grupoPlan.visible = antes.grupo;
      contornoPlan.visible = antes.contorno;
      camara.position.copy(antes.pos);
      ajustar();
      orbita.update();
      renderer.render(escena, camara);
      return Promise.all(
        lienzos.map(async ({ titulo, c }) => {
          const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.9));
          if (!blob) throw new Error('No se pudo hacer la foto');
          return { titulo, lado: L, jpeg: new Uint8Array(await blob.arrayBuffer()) };
        }),
      );
    },
    malla: () => ({ pos: posArr, indices }),
    async cara(c) {
      let nueva: FormaCara | null = null;
      let tex: THREE.Texture | null = null;
      if (c) {
        const [{ formaDeCara }, img] = await Promise.all([
          import('./cara/aplicar'),
          new Promise<HTMLImageElement>((res, rej) => {
            const i = new Image();
            i.onload = () => res(i);
            i.onerror = () => rej(new Error('El atlas de la piel no se puede leer'));
            i.src = c.atlas;
          }),
        ]);
        nueva = await formaDeCara(c, posArr, indices);
        tex = new T.Texture(img);
        tex.flipY = false; // las coordenadas del atlas van con v hacia abajo, como la imagen
        tex.colorSpace = T.SRGBColorSpace;
        tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        tex.needsUpdate = true;
      }
      uni.tCara.value?.dispose();
      uni.tCara.value = tex;
      uni.uCara.value = nueva ? 1 : 0;
      forma = nueva;
      posVis = nueva ? nueva.pos : posArr;
      norVis = nueva ? nueva.nor : norArr;
      // las posiciones y normales del archivo pueden ir intercaladas: se copian una a una
      for (let i = 0; i < nv; i++) {
        pos.setXYZ(i, posVis[i * 3], posVis[i * 3 + 1], posVis[i * 3 + 2]);
        nor.setXYZ(i, norVis[i * 3], norVis[i * 3 + 1], norVis[i * 3 + 2]);
      }
      pos.needsUpdate = nor.needsUpdate = true;
      (bufUv.array as Float32Array).set(nueva ? nueva.uv : new Float32Array(nv * 12));
      (bufPeso.array as Float32Array).set(nueva ? nueva.pesos : new Float32Array(nv * 8));
      bufUv.needsUpdate = bufPeso.needsUpdate = true;
      geo.computeBoundingSphere();
      geo.boundingBox = null;
      // con piel, menos velo de porcelana
      mat.sheen = nueva ? 0.12 : 0.35;
      mat.clearcoat = nueva ? 0.05 : 0.12;
      // las líneas y las marcas, otra vez sobre la superficie nueva
      mapaHecho = false;
      if (mapa.visible) hacerMapa();
      if (geoContorno.attributes['position']) trazarContorno(selPuesta);
      pintarPlan(marcasPlan, grupoPlan.visible);
    },
    liberar() {
      cancelAnimationFrame(raf);
      uni.tCara.value?.dispose();
      canvas.removeEventListener('pointerdown', alBajarTrazo, { capture: true });
      canvas.removeEventListener('pointermove', alMoverTrazo);
      canvas.removeEventListener('pointerup', alSoltarTrazo);
      canvas.removeEventListener('pointercancel', alSoltarTrazo);
      pintarPlan([], false);
      [geoBola, geoCabo, geoContornoPlan, geoTrazo].forEach((x) => x.dispose());
      [matContornoPlan, matTrazo, ...matsPlan.values()].forEach((x) => x.dispose());
      obs.disconnect();
      inter.disconnect();
      canvas.removeEventListener('pointermove', alMover);
      canvas.removeEventListener('pointerleave', alSalir);
      canvas.removeEventListener('pointerdown', alBajar);
      canvas.removeEventListener('pointerup', alSubir);
      orbita.dispose();
      guias.children.forEach((l) => (l as THREE.Line).geometry.dispose());
      [matGuia, matGuia2, mat, matMapa, matContorno].forEach((x) => x.dispose());
      geoMapa.dispose();
      geoContorno.dispose();
      geo.dispose();
      entorno.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
