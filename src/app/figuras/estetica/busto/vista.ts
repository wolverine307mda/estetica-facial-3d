import type * as THREE from 'three';
import { cerrarOjos, type OjosCerrados } from './cerrar';
import { montarMechones } from './mechones-vista';
import { dibujarOjo, ejesOjo, formaOjo, mallaOjo, TOPE_OJO, type OjoMedido } from './ojos';
import { conRevelado } from './revelado';
import { hacerSuperficie, type Superficie } from './superficie';
import { tenir, type UniTinte } from './tinte';
import type { Busto } from './tipos';

// El busto del paciente en la escena: la piel (con su color, su relieve fino y la luz que le entra y sale más roja), los ojos de verdad detrás de
// los párpados y la aparición: una línea de luz sube desde el cuello y va dejando la piel a su paso.

type Tres = typeof import('three');

export interface VistaBusto {
  grupo: THREE.Group;
  /** la malla que se toca */
  piel: THREE.Mesh;
  S: Superficie;
  /** la forma sola, en arcilla, o con su piel */
  arcilla(si: boolean): void;
  /** para una foto: entera, aunque aún esté apareciendo, y con su piel si se pide. Devuelve cómo dejarla como estaba */
  posar(conPiel: boolean): () => void;
  /** lo que se anima */
  cuadro(dt: number): void;
  /** al cambiar el tamaño del lienzo (alto en píxeles de la tarjeta) o la lente: de ahí sale lo fino que puede ser un pelo */
  medida(alto: number, fov: number): void;
  /** qué parte de los pelos se dibuja (0–1) */
  pelos(parte: number): void;
  /** con los ojos cerrados (los párpados de la propia malla bajan) o abiertos; falso si en esta cara no se encuentra el hueco de los ojos */
  ojos(cerrados: boolean): boolean;
  liberar(): void;
}

const ARCILLA = 0xd9d2c8;

const textura = async (T: Tres, blob: Blob, sRGB: boolean, aniso: number): Promise<THREE.Texture> => {
  // sin conversión de color ni de alfa: en el relieve cada canal es una coordenada
  const bm = await createImageBitmap(blob, sRGB ? undefined : { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const t = new T.Texture(bm);
  t.flipY = false; // la v de las coordenadas va hacia abajo, como la imagen
  t.colorSpace = sRGB ? T.SRGBColorSpace : T.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
};

export async function montarBusto(T: Tres, renderer: THREE.WebGLRenderer, b: Busto, uni: UniTinte, quieto: boolean): Promise<VistaBusto> {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const [color, normal] = await Promise.all([textura(T, b.color, true, aniso), b.normal ? textura(T, b.normal, false, aniso) : null]);
  const grupo = new T.Group();
  const suelta: { dispose(): void }[] = [color];
  if (normal) suelta.push(normal);

  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(b.pos, 3));
  geo.setAttribute('normal', new T.BufferAttribute(b.nor, 3));
  geo.setAttribute('uv', new T.BufferAttribute(b.uv, 2));
  geo.setAttribute('aPelo', new T.BufferAttribute(b.pelo, 1));
  geo.setAttribute('aBarba', new T.BufferAttribute(b.barba, 1));
  geo.setAttribute('aLuz', new T.BufferAttribute(b.luz, 1));
  geo.setAttribute('aFin', new T.BufferAttribute(b.fin, 1));
  geo.setIndex(new T.BufferAttribute(b.idx, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  const S = hacerSuperficie(T, geo, b.idx, b.pos, b.nor, b.canon, b.canonN);
  suelta.push(geo);

  const caja = geo.boundingBox!;
  const propias = {
    uArcilla: { value: 0 },
    uTierra: { value: new T.Color(ARCILLA) },
    uNivel: { value: quieto ? 9 : caja.min.y },
    uPaso: { value: 0 },
  };
  const mat = new T.MeshPhysicalMaterial({
    map: color, normalMap: normal, normalMapType: normal ? T.ObjectSpaceNormalMap : T.TangentSpaceNormalMap,
    roughness: 0.52, metalness: 0, ior: 1.4, specularIntensity: 0.7, side: T.FrontSide, transparent: true,
  });
  mat.onBeforeCompile = (s) => {
    // la aparición y la arcilla van antes del tinte: lo que se marca se ve igual en los dos
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aPelo;
        attribute float aBarba;
        attribute float aLuz;
        attribute float aFin;
        varying float vPelo;
        varying float vBarba;
        varying float vLuz;
        varying float vAlto;
        varying float vFin;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPelo = aPelo; vBarba = aBarba; vLuz = aLuz; vAlto = position.y; vFin = aFin;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uArcilla;
        uniform vec3 uTierra;
        uniform float uNivel;
        varying float vPelo;
        varying float vBarba;
        varying float vLuz;
        varying float vAlto;
        varying float vFin;`)
      .replace('#include <map_fragment>', `
        float sube = vAlto - uNivel;
        if (sube > 0.0) discard;
        #include <map_fragment>
        float esPelo = clamp(max(vPelo, vBarba * 0.75), 0.0, 1.0);
        // debajo de los mechones, la sombra que se hacen entre ellos
        diffuseColor.rgb *= 1.0 - 0.42 * smoothstep(0.5, 0.95, vPelo);
        diffuseColor.rgb = mix(diffuseColor.rgb, uTierra, uArcilla);
        // el busto no acaba en un corte: se deshace por los hombros
        diffuseColor.a = smoothstep(0.0, 1.0, vFin);
        if (diffuseColor.a < 0.004) discard;`)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = mix(mix(roughness, 0.62, esPelo), 0.72, uArcilla);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += uAcento * exp(-abs(sube) * 46.0) * 1.6 * step(uNivel, 4.0);`)
      .replace('#include <lights_physical_pars_fragment>', luzDePiel(T.ShaderChunk.lights_physical_pars_fragment))
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        // los huecos (cuencas, aletas de la nariz, detrás de las orejas) reciben menos luz de alrededor; en la piel, además, se tiñe de rojo
        // (en la piel a medias: la foto ya trae parte de esa sombra)
        vec3 hueco = pow(vec3(max(vLuz, 0.02)), mix(vec3(0.86, 1.0, 1.03), vec3(1.0), max(uArcilla, esPelo)) * mix(0.5, 1.0, uArcilla));
        reflectedLight.indirectDiffuse *= hueco;
        reflectedLight.directDiffuse *= mix(vec3(1.0), hueco, 0.35);
        // y el brillo: en los huecos no entra, y en el pelo y la barba lo ponen los mechones
        float brilla = vLuz * vLuz * mix(1.0 - 0.85 * esPelo, 1.0, uArcilla);
        reflectedLight.indirectSpecular *= brilla;
        reflectedLight.directSpecular *= brilla;`);
    Object.assign(s.uniforms, propias);
    tenir(s, uni, false);
    conRevelado(s);
  };
  const piel = new T.Mesh(geo, mat);
  piel.castShadow = piel.receiveShadow = true;
  grupo.add(piel);
  suelta.push(mat);
  // la sombra sale de la misma piel mientras aparece: si no, la cara sin hacer ya daría sombra
  const ojos = b.ojos.map((o, k) => hacerOjo(T, o, k, aniso, propias, suelta));
  grupo.add(...ojos);
  const pelos = montarMechones(T, b.mechones, propias);
  grupo.add(pelos.malla);
  suelta.push({ dispose: () => pelos.liberar() });

  // los ojos cerrados se calculan la primera vez que se piden
  let cerrados: OjosCerrados | null | undefined;
  const ponerOjos = (c: OjosCerrados | null): void => {
    const p = geo.getAttribute('position') as THREE.BufferAttribute, n = geo.getAttribute('normal') as THREE.BufferAttribute;
    p.array = c ? c.pos : b.pos;
    n.array = c ? c.nor : b.nor;
    p.needsUpdate = n.needsUpdate = true;
    pelos.curvas(c ? c.curva : b.mechones.curva);
  };
  let nivel = propias.uNivel.value;
  let arc = 0, hacia = 0;
  return {
    grupo, piel, S,
    medida: (alto, fov) => pelos.pixel(alto, fov),
    pelos: (parte) => pelos.parte(parte),
    ojos(si) {
      if (si && cerrados === undefined) cerrados = cerrarOjos(b);
      if (si && !cerrados) return false;
      ponerOjos(si ? cerrados! : null);
      return true;
    },
    arcilla(si) {
      hacia = si ? 1 : 0;
      if (quieto) propias.uArcilla.value = arc = hacia;
    },
    posar(conPiel) {
      const [n, a] = [propias.uNivel.value, propias.uArcilla.value];
      propias.uNivel.value = 9;
      if (conPiel) propias.uArcilla.value = 0;
      return () => {
        propias.uNivel.value = n;
        propias.uArcilla.value = a;
      };
    },
    cuadro(dt) {
      if (nivel < caja.max.y + 0.2) {
        // despacio por la cara, deprisa por el cuello y la coronilla
        nivel += dt * (nivel < -0.75 ? 1.5 : 0.82);
        propias.uNivel.value = nivel >= caja.max.y + 0.2 ? 9 : nivel;
      }
      if (arc !== hacia) {
        const d = dt * 3.2;
        arc = Math.abs(hacia - arc) <= d ? hacia : arc + Math.sign(hacia - arc) * d;
        propias.uArcilla.value = arc * arc * (3 - 2 * arc);
      }
    },
    liberar() {
      for (const x of suelta) x.dispose();
    },
  };
}

/** La luz directa en la piel: entra, se reparte y sale algo más allá, así que el borde de la sombra se ablanda, y en rojo más que en azul. */
function luzDePiel(trozo: string): string {
  const linea = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
  if (!trozo.includes(linea)) return trozo; // otra versión de three: se queda la luz normal
  return trozo.replace(linea, `
    vec3 ancho = vec3(0.34, 0.13, 0.07) * (1.0 - clamp(max(vPelo, uArcilla), 0.0, 1.0));
    float nl = dot(geometryNormal, directLight.direction);
    vec3 entra = clamp((nl + ancho) / ((1.0 + ancho) * (1.0 + ancho)), 0.0, 1.0);
    reflectedLight.directDiffuse += entra * directLight.color * diffuseBRDF * (1.0 - F);`);
}

/** Un ojo: una sola malla. Lo que se ve por la córnea se busca detrás, en el plano del iris, doblando la mirada como hace el agua del ojo. */
function hacerOjo(T: Tres, o: OjoMedido, k: number, aniso: number, propias: Record<string, { value: unknown }>, suelta: { dispose(): void }[]): THREE.Mesh {
  const m = mallaOjo(o.radio, o.iris);
  const x = new T.BufferGeometry();
  x.setAttribute('position', new T.BufferAttribute(m.pos, 3));
  x.setAttribute('normal', new T.BufferAttribute(m.nor, 3));
  x.setAttribute('aLuz', new T.BufferAttribute(o.luz, 1));
  x.setIndex(new T.BufferAttribute(m.idx, 1));
  const dibujo = new T.CanvasTexture(dibujarOjo(o, 512, 7 + k * 31));
  dibujo.flipY = false;
  dibujo.colorSpace = T.SRGBColorSpace;
  dibujo.anisotropy = aniso;
  const { plano } = formaOjo(o.radio, o.iris);
  const n = (a: number): string => a.toFixed(6);
  const mat = new T.MeshPhysicalMaterial({ map: dibujo, roughness: 0.4, metalness: 0, specularIntensity: 0.25, clearcoat: 1, clearcoatRoughness: 0.035 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, propias);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aLuz;
        varying float vLuz;
        varying float vAlto;
        varying vec3 vOjo;
        varying vec3 vOjoN;
        varying vec3 vOjoV;`)
      .replace('#include <uv_vertex>', '')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLuz = aLuz;
        vAlto = (modelMatrix * vec4(position, 1.0)).y;
        vOjo = position;
        vOjoN = normal;
        vOjoV = position - (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uArcilla;
        uniform vec3 uTierra;
        uniform float uNivel;
        varying float vLuz;
        varying float vAlto;
        varying vec3 vOjo;
        varying vec3 vOjoN;
        varying vec3 vOjoV;`)
      .replace('#include <map_fragment>', `
        if (vAlto > uNivel) discard;
        const float IRIS = ${n(o.iris)};
        float lejosEje = length(vOjo.xy);
        // por la córnea: el rayo se dobla y llega al plano del iris
        vec3 doblado = refract(normalize(vOjoV), normalize(vOjoN), 0.75);
        vec2 q = (vOjo.xy + doblado.xy * ((${n(plano)} - vOjo.z) / min(doblado.z, -0.08))) / IRIS;
        q *= min(1.0, 0.985 / max(length(q), 1e-4));
        vec3 iris = texture2D(map, 0.5 + vec2(q.x, -q.y) * 0.25).rgb;
        // la luz que entra por arriba se recoge abajo
        iris *= 1.0 - 0.28 * q.y;
        float ang = atan(lejosEje, vOjo.z);
        float ro = 0.5 + 0.5 * (ang - ${n(Math.asin(o.iris / o.radio))}) / ${n(TOPE_OJO - Math.asin(o.iris / o.radio))};
        vec2 haciaFuera = vOjo.xy / max(lejosEje, 1e-5);
        vec3 blanco = texture2D(map, 0.5 + 0.5 * max(ro, 0.505) * vec2(haciaFuera.x, -haciaFuera.y)).rgb;
        float esIris = 1.0 - smoothstep(0.95, 1.03, lejosEje / IRIS);
        diffuseColor.rgb = mix(mix(blanco, iris, esIris), uTierra, uArcilla * 0.94);`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        // la sombra de los párpados, que en la carne sale rojiza
        float hueco = smoothstep(0.02, 0.95, vLuz);
        vec3 tapa = mix(mix(vec3(0.42, 0.34, 0.31), vec3(0.2), uArcilla), vec3(1.0), smoothstep(0.08, 0.92, vLuz));
        reflectedLight.indirectDiffuse *= tapa;
        reflectedLight.directDiffuse *= tapa;
        reflectedLight.indirectSpecular *= hueco;
        reflectedLight.directSpecular *= hueco;
        // del reflejo de la sala, solo las ventanas: el resto es un velo gris que apaga el iris
        clearcoatSpecularIndirect = max(vec3(0.0), clearcoatSpecularIndirect - 0.03) * 1.3 * smoothstep(0.12, 0.75, vLuz) * (1.0 - uArcilla);
        clearcoatSpecularDirect *= smoothstep(0.12, 0.6, vLuz) * (1.0 - uArcilla);`);
    conRevelado(s);
  };
  const a = new T.Mesh(x, mat);
  a.receiveShadow = true;
  const E = ejesOjo(o.mira);
  a.matrixAutoUpdate = false;
  a.matrix.set(E[0], E[3], E[6], o.centro[0], E[1], E[4], E[7], o.centro[1], E[2], E[5], E[8], o.centro[2], 0, 0, 0, 1);
  suelta.push(x, dibujo, mat);
  return a;
}
