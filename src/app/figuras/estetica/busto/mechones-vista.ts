import type * as THREE from 'three';
import type { Mechones } from './mechones';
import { conRevelado } from './revelado';

// Los pelos en la tarjeta gráfica: una cinta finísima por pelo, siempre de cara a la cámara, doblada por su curva. Se dibujan todas de una vez
// (instancias). De lejos un pelo mide menos que un píxel: se pinta de un píxel y medio transparente, y así no chisporrotea.
// El brillo va a lo largo del pelo (Kajiya y Kay, 1989): uno blanco y estrecho y otro del color del pelo, más ancho y algo corrido.

type Tres = typeof import('three');

export interface VistaMechones {
  malla: THREE.Object3D;
  /** lo que mide un píxel a distancia 1, para el grosor mínimo */
  pixel(alto: number, fov: number): void;
  /** qué parte de los pelos se dibuja (0–1): en un equipo flojo, menos */
  parte(x: number): void;
  /** otras curvas para los mismos pelos (las pestañas con los ojos cerrados) */
  curvas(c: Float32Array): void;
  liberar(): void;
}

export function montarMechones(T: Tres, m: Mechones, propias: Record<string, { value: unknown }>): VistaMechones {
  const PASOS = 5;
  const geo = new T.InstancedBufferGeometry();
  // la cinta: t a lo largo y −1 o 1 a cada lado
  const tira = new Float32Array((PASOS + 1) * 2 * 3);
  for (let i = 0; i <= PASOS; i++) for (let j = 0; j < 2; j++) tira.set([i / PASOS, j * 2 - 1, 0], (i * 2 + j) * 3);
  const idx: number[] = [];
  for (let i = 0; i < PASOS; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  geo.setAttribute('position', new T.BufferAttribute(tira, 3));
  geo.setAttribute('normal', new T.BufferAttribute(tira, 3)); // la de verdad se calcula en el sombreador; sin ella, three sombrea a caras planas
  geo.setIndex(idx);
  const curva = new T.InstancedInterleavedBuffer(m.curva, 9);
  geo.setAttribute('aP0', new T.InterleavedBufferAttribute(curva, 3, 0));
  geo.setAttribute('aP1', new T.InterleavedBufferAttribute(curva, 3, 3));
  geo.setAttribute('aP2', new T.InterleavedBufferAttribute(curva, 3, 6));
  geo.setAttribute('aN', new T.InstancedBufferAttribute(m.nor, 3, true));
  const color = new T.InstancedInterleavedBuffer(m.color, 6);
  geo.setAttribute('aC0', new T.InterleavedBufferAttribute(color, 3, 0, true));
  geo.setAttribute('aC1', new T.InterleavedBufferAttribute(color, 3, 3, true));
  geo.setAttribute('aAncho', new T.InstancedBufferAttribute(m.ancho, 1));
  geo.setAttribute('aTramo', new T.InstancedBufferAttribute(m.tramo ?? new Uint8Array(m.n).map((_, i) => ((i * 2654435761) >>> 26) << 2), 1));
  geo.instanceCount = m.n;
  geo.boundingSphere = new T.Sphere(new T.Vector3(0, 0.1, 0), 1.6);
  const uPixel = { value: 0.001 };
  const uParte = { value: 1 };
  const mat = new T.MeshStandardMaterial({ roughness: 0.72, metalness: 0, side: T.DoubleSide, alphaToCoverage: true });
  mat.envMapIntensity = 1;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, propias, { uPixel, uParte });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aP0;
        attribute vec3 aP1;
        attribute vec3 aP2;
        attribute vec3 aN;
        attribute vec3 aC0;
        attribute vec3 aC1;
        attribute float aAncho;
        attribute float aTramo;
        uniform float uPixel;
        uniform float uParte;
        varying vec3 vColorPelo;
        varying vec3 vHebra;
        varying float vLargo;
        varying float vCubre;
        varying float vSuerte;
        varying float vAlto;
        varying float vRaiz;
        vec3 aLineal(vec3 c) { return pow(c, vec3(2.2)); }`)
      .replace('#include <beginnormal_vertex>', `
        float t = position.x;
        vec3 p01 = mix(aP0, aP1, t), p12 = mix(aP1, aP2, t);
        vec3 punto = mix(p01, p12, t);
        vec3 hebra = normalize(p12 - p01 + vec3(1e-6));
        vec3 camara = (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 ver = punto - camara;
        vec3 lado = normalize(cross(hebra, ver) + vec3(1e-7));
        float minimo = uPixel * -(modelViewMatrix * vec4(punto, 1.0)).z;
        // un pelo largo son varias curvas seguidas: solo la primera tiene raíz y solo la última, punta
        float viene = mod(aTramo, 2.0), sigue = mod(floor(aTramo * 0.5), 2.0);
        float suAncho = aAncho * (1.0 - 0.72 * t * t * (1.0 - sigue));
        float dibujo = max(suAncho, minimo * 1.15);
        // son menos pelos de los que hay de verdad: de lejos cada uno tapa por varios, y más en la silueta, donde se miran muchos a la vez de canto
        float canto = 1.0 - abs(dot(normalize(aN), normalize(ver)));
        vCubre = min(1.0, (2.1 + 5.0 * canto * canto) * suAncho / dibujo);
        punto += lado * position.y * dibujo * 0.5;
        vLargo = mix(mix(t, 0.75 * t, sigue), mix(mix(0.75, 1.0, t), 0.75, sigue), viene);
        // abajo, entre los demás pelos, llega menos luz: a uno corto, más que a uno largo, que va tumbado por encima
        vRaiz = mix(0.42, 0.85, max(viene, sigue));
        vSuerte = fract(sin(floor(aTramo * 0.25) * 12.9898) * 43758.5453);
        // en equipos flojos se dibuja solo una parte
        if (vSuerte > uParte) punto = vec3(0.0, -9.0, 0.0);
        vAlto = punto.y;
        vHebra = normalMatrix * hebra;
        vColorPelo = mix(aLineal(aC0), aLineal(aC1), mix(smoothstep(0.0, 0.75, t), t, max(viene, sigue)));
        // la luz le llega como a la piel de la que sale, y algo por el lado que enseña
        vec3 deFrente = normalize(-ver - hebra * dot(-ver, hebra));
        vec3 objectNormal = normalize(aN + 0.35 * deFrente);`)
      .replace('#include <begin_vertex>', 'vec3 transformed = punto;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uArcilla;
        uniform vec3 uTierra;
        uniform float uNivel;
        varying vec3 vColorPelo;
        varying vec3 vHebra;
        varying float vLargo;
        varying float vCubre;
        varying float vSuerte;
        varying float vAlto;
        varying float vRaiz;`)
      .replace('#include <map_fragment>', `
        if (vAlto > uNivel || uArcilla > 0.5) discard;
        diffuseColor.rgb = vColorPelo * mix(vRaiz, 1.0, smoothstep(0.0, 0.65, vLargo));
        diffuseColor.a = vCubre * (1.0 - smoothstep(0.82, 1.0, vLargo) * 0.6) * (1.0 - uArcilla);`)
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        {
          vec3 H = normalize(vHebra), V = normalize(vViewPosition);
          vec3 brillo = vec3(0.0);
          for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
            vec3 M = normalize(directionalLights[i].direction + V);
            float da = max(0.0, dot(normal, directionalLights[i].direction) + 0.25);
            float corre = (vSuerte - 0.5) * 0.16;
            float a = dot(normalize(H + normal * (corre - 0.06)), M), b = dot(normalize(H + normal * (corre + 0.1)), M);
            float uno = smoothstep(-1.0, 0.0, a) * pow(max(0.0, 1.0 - a * a), 45.0);
            float dos = smoothstep(-1.0, 0.0, b) * pow(max(0.0, 1.0 - b * b), 9.0);
            brillo += directionalLights[i].color * da * (vec3(0.014) * uno + diffuseColor.rgb * 0.15 * dos);
          }
          // nada de brillo de superficie: un pelo no es un plano
          reflectedLight.directSpecular = brillo * smoothstep(0.1, 0.7, vLargo);
          reflectedLight.indirectSpecular *= 0.12;
        }
        #endif`);
    conRevelado(s);
  };
  const malla = new T.Mesh(geo, mat);
  malla.receiveShadow = true;
  const lleno = rellenarAlfa(T);
  malla.add(lleno);
  return {
    malla,
    pixel(alto, fov) {
      uPixel.value = (2 * Math.tan((fov * Math.PI) / 360)) / alto;
    },
    parte(x) {
      uParte.value = x;
    },
    curvas(c) {
      curva.array = c;
      curva.needsUpdate = true;
    },
    liberar() {
      geo.dispose();
      mat.dispose();
      lleno.geometry.dispose();
      (lleno.material as THREE.Material).dispose();
    },
  };
}

/**
 * El lienzo es transparente y deja ver la página. Un pelo que tapa medio píxel ya se reparte entre las muestras de ese píxel, pero cada muestra se
 * queda además con su media transparencia y la página se colaba entre el pelo. Esto dobla cuatro veces la opacidad de lo ya pintado (sin tocar el
 * color): lo vacío sigue vacío y lo que tiene algo queda entero. La piel va después, con su propia transparencia en los hombros.
 */
function rellenarAlfa(T: Tres): THREE.Mesh {
  const geo = new T.BufferGeometry();
  const tri = [-1, -1, 0, 3, -1, 0, -1, 3, 0];
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array([...tri, ...tri, ...tri, ...tri]), 3));
  const mat = new T.ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.ZeroFactor, blendDst: T.OneFactor, blendSrcAlpha: T.DstAlphaFactor, blendDstAlpha: T.OneFactor,
  });
  const m = new T.Mesh(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = -5; // lo primero de lo transparente
  return m;
}
