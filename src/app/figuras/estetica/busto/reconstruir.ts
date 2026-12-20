import type { Base } from './base';
import { delBorde, lejosDe } from './camino';
import { luzAlrededor } from './cielo';
import { angulos, masDeFrente, type Camara } from './camara';
import { encajar, type Encaje } from './encajar';
import { camaraDe, prepararMapas, type FotoLista } from './mapas';
import { malla } from './forma';
import { moldear } from './moldear';
import { hacerMechones, type Mechones } from './mechones';
import { medir, type Medidas } from './medidas';
import { medirMelena, sombraDeMelena, type Melena } from './melena';
import { centroOjo, luzOjo, medirOjos, type OjoMedido } from './ojos';
import { afinarParpados, ARRIBA, cantos, COMISURAS } from './parpados';
import type { Peinado } from './peinado';
import { bajoElPelo, medirPelo } from './pelo';
import { hornear, normalesFinas, patilla, vecindad, type MallaPiel, type Pixeles } from './piel';
import { normales } from './raster';
import { aristasDe, corregirMapa, esculpir, type VistaRelieve } from './relieve';
import { afinar, espejar, repartir, sinEncoger, subdividir } from './subdividir';

// De las fotos al busto, de principio a fin: encajar la cabeza base (encajar.ts), moldearla punto a punto (moldear.ts), hincharle el pelo
// (pelo.ts), cuadruplicar los puntos y esculpir lo fino (relieve.ts), sacarle la piel (piel.ts) y ponerle los ojos (ojos.ts). Sin DOM: va en un
// Worker para que la pantalla no se quede parada.

export interface FotoBusto extends FotoLista {
  foto: Pixeles;
}

export interface Hecho {
  pos: Float32Array;
  nor: Float32Array;
  uv: Float32Array;
  idx: Uint32Array;
  canon: Float32Array;
  canonN: Float32Array;
  pelo: Float32Array;
  barba: Float32Array;
  luz: Float32Array;
  /** por vértice, lo que se ve (0–1): el busto se deshace hacia los hombros en vez de acabar en un corte */
  fin: Float32Array;
  /** RGBA del atlas y normales finas (RGB), con su lado */
  lado: number;
  color: Uint8ClampedArray;
  normal: Uint8ClampedArray;
  ojos: OjoMedido[];
  mechones: Mechones;
  giros: number[];
  /** milímetros */
  error: number;
  /** lo que se mide de esta cabeza para comparar versiones (medidas.ts) */
  medidas: Medidas;
  encaje: Encaje;
  /** la malla sin subdividir, ya moldeada */
  base: Float32Array;
}

export interface OpcionesReconstruir {
  focal?: number;
  holguraFocal?: number;
  lado?: number;
  quitarLuz?: number;
  /** la melena, si ya se sabe cómo es (las pruebas hacen así fotos de las que se conoce la respuesta); null, sin ella */
  melena?: Melena | null;
  /** cómo lleva el pelo; si no se dice, se mira en las fotos */
  peinado?: Peinado;
  avisa?: (parte: number, que: string) => void;
}

/** lo que mide una unidad de la cabeza, en milímetros */
export const MM = 193;

export function reconstruir(b: Base, tomas: FotoBusto[], op: OpcionesReconstruir = {}): Hecho {
  const avisa = op.avisa ?? (() => undefined);
  avisa(0, 'Encajando la cabeza en las fotos');
  const fotos = tomas.map((f) => ({ ...f, uv: afinarParpados(f.uv) }));
  const mapas = prepararMapas(fotos);
  const F = encajar(b, fotos, mapas, { focal: op.focal, holguraFocal: op.holguraFocal, avisa: (p) => avisa(0.5 * p, 'Encajando la cabeza en las fotos') });
  avisa(0.5, 'Moldeando la cara');
  const base = moldear(b, malla(b, F.coefs), F.camaras, fotos, mapas);
  const pelo = medirPelo(b, base, F.camaras, fotos, mapas);
  const melena = op.melena !== undefined ? op.melena : op.peinado && op.peinado !== 'suelto' ? null : medirMelena(b, base, F.camaras, fotos, mapas, pelo.hay, !!op.peinado);

  avisa(0.6, 'Esculpiendo el detalle');
  const S = subdividir(b.nv, b.cuadros);
  const liso = afinar(S, sinEncoger(S, base), 3);
  const de = (p: ArrayLike<number>): Float32Array => repartir(S, p, 1);
  const P = b.partes;
  const hay = de(pelo.hay), alto = de(pelo.alto), boca = de(P.boca), cuencas = de(P.cuencas), filo = de(P.borde), hombros = de(P.hombros), oreja = de(P.oreja);
  const vistas: VistaRelieve[] = mapas.map((m) => {
    const c = camaraDe(m, F.camaras[m.foto]);
    return { camara: c, mapa: corregirMapa(c, m.todo, m.sesgo), calidad: m.calidad };
  });
  const tapan = bajoElPelo(b, base, F.camaras, mapas, pelo.hay).map(de);
  // lo que tapa el pelo en todas las fotos que lo enseñan no tiene relieve que copiar
  const tapado = Float32Array.from(hay, (_, v) => Math.max(0, ...tapan.map((t) => t[v])));
  const libre = Float32Array.from(hay, (_, v) => Math.max(0, 1 - Math.max(boca[v] * 2, cuencas[v] * 2, filo[v] * 1.1, hombros[v])) * (1 - 0.5 * oreja[v]) * (1 - tapado[v]));
  const { pos } = esculpir(liso, S.tri, aristasDe(S.nv, S.tri), vistas, { libre, pelo: hay, hacia: alto.map((x) => 0.8 * x), escala: 0.3, vueltas: 3 });
  const nor = normales(pos, S.tri);

  avisa(0.72, 'Midiendo la luz');
  const luz = luzAlrededor(pos, nor, S.tri, 64);
  if (melena) for (let v = 0; v < S.nv; v++) if (hay[v] < 0.5 && pos[v * 3 + 1] < 0.6) luz[v] *= 0.25 + 0.75 * sombraDeMelena(melena, pos.subarray(v * 3, v * 3 + 3), nor.subarray(v * 3, v * 3 + 3));

  const { ini, vec } = vecindad(S.nv, S.tri);
  const fin = lejosDe(pos, ini, vec, [...delBorde(S.nv, S.tri)].filter((v) => pos[v * 3 + 1] < -0.3), 1).map((d) => Math.max(0, Math.min(1, (d - 0.03) / 0.3)));

  avisa(0.78, 'Sacando la piel de las fotos');
  const SU = subdividir(b.uv.length / 2, b.cuadrosUv, false);
  const uvF = repartir(SU, b.uv, 2);
  const lisa = de(P.lisa), barba = de(P.barba);
  // lo que las fotos no enseñan bien: por dentro de la boca, carne oscura; el canto del párpado de arriba, en sombra, y el de abajo, rosado
  const fijo = new Float32Array(S.nv * 4), sinDetalle = new Float32Array(S.nv);
  // la raya oscura que hacen las raíces de las pestañas: la foto la enseña por delante; la del canto hay que ponerla
  const raya = new Float32Array(b.nv), filos = cantos(b).filter((c) => c.arriba && P.cuencas[c.v] < 0.5), alLado = vecindad(b.nv, b.idx);
  for (const c of filos) raya[c.v] = 0.92 * Math.max(0, Math.min(1, c.donde / 0.08, (0.88 - c.donde) / 0.25));
  // y se deshace en la fila de vértices de encima
  for (const { v } of filos)
    for (let e = alLado.ini[v]; e < alLado.ini[v + 1]; e++) {
      const u = alLado.vec[e];
      if (P.cuencas[u] < 0.5) raya[u] = Math.max(raya[u], 0.42 * raya[v]);
    }
  const rayaF = de(raya);
  const centros = ([0, 1] as const).map((k) => centroOjo(b, k, F.coefs));
  for (let v = 0; v < S.nv; v++) {
    const enBoca = Math.max(0, Math.min(1, (boca[v] - 0.6) / 0.35)), enOjo = Math.min(1, cuencas[v] * 1.2);
    const arriba = pos[v * 3 + 1] > centros[pos[v * 3] > 0 ? 0 : 1][1] - 0.004;
    fijo.set(enBoca > enOjo ? [0.07, 0.016, 0.014, enBoca] : arriba ? [0.045, 0.018, 0.014, enOjo] : [0.4, 0.19, 0.15, enOjo], v * 4);
    sinDetalle[v] = Math.max(enBoca, enOjo);
    if (rayaF[v] > enOjo) {
      fijo.set([0.02, 0.011, 0.009, rayaF[v]], v * 4);
      sinDetalle[v] = rayaF[v];
    }
  }
  const canon = afinar(S, b.canon, 3), canonN = afinar(S, b.canonN, 3);
  const patillas = barba.map((_, v) => patilla(canon[v * 3], canon[v * 3 + 1], canon[v * 3 + 2]) * (1 - oreja[v]));
  // el cuello y, en quien va rapado, también de las orejas para atrás: de ahí solo se ven trozos de refilón, con la luz de la habitación
  const cuello = de(P.cuello).map((x, v) => Math.max(x, hombros[v], Math.max(0, Math.min(1, (-0.1 - canon[v * 3 + 2]) / 0.15)) * (1 - oreja[v]) * (1 - hay[v])));
  const m: MallaPiel = {
    pos, nor, idx: S.tri, uv: uvF, idxUv: SU.tri, lisa: lisa.map((x, v) => x * (1 - hay[v])), pelo: hay, luz, fijo, sinDetalle, oreja, cuello,
    cuero: de(P.cuero), espejo: espejar(S, b.espejo), barba: barba.map((x, v) => Math.max(x, patillas[v])), canon,
  };
  const frente = masDeFrente(F.camaras);
  const piel = hornear(m, F.camaras.map((camara, k) => ({ camara, foto: fotos[k].foto, persona: sinRopa(fotos[k]), tapa: tapan[k], calidad: fotos[k].calidad })), { lado: op.lado ?? 2048, frente, quitarLuz: op.quitarLuz });
  const fuerza = Float32Array.from(hay, (h, v) => 0.0006 + 0.0007 * Math.max(h, barba[v] * 0.7)); // los pelos de verdad ya los ponen los mechones
  const normal = normalesFinas(m, piel, fuerza);

  avisa(0.95, 'Poniendo los ojos');
  const ojos = medirOjos(b, F.coefs, base, { camara: F.camaras[frente], uv: fotos[frente].uv, foto: fotos[frente].foto });
  for (const o of ojos) o.luz = luzOjo(o, pos, S.tri);
  const medidas = medir(b, base, ojos, { pos, tri: S.tri, ignorar: Float32Array.from(boca, (x, v) => Math.max(x, cuencas[v], filo[v])), pelo: hay }, fotos[frente].uv, malla(b, F.coefs));

  // los pelos sueltos. El filo de los párpados, por los mismos puntos con los que se ha colocado
  const punto = (i: number): number[] => [0, 1, 2].map((q) => [0, 1, 2].reduce((a, w) => a + b.puntosB[i * 3 + w] * base[b.puntosV[i * 3 + w] * 3 + q], 0));
  const mechones = hacerMechones({
    pos, nor, idx: S.tri, canon, uv: uvF, idxUv: SU.tri, hay, alto, melena, peinado: op.peinado, lisa: m.lisa, barba: barba.map((x, v) => Math.max(x, piel.seguida[v])), ceja: de(P.ceja), puntas: pelo.punta && pelo.tope ? { fuerza: pelo.punta, tope: pelo.tope } : undefined, oreja, luz, piel, fotos: fotos.map((f, k) => ({ foto: f.foto, camara: F.camaras[k], uv: f.uv })),
    // el ojo 0 es el izquierdo de la persona, que en las listas de párpados va el segundo
    ojos: ojos.map((o, k) => {
      const l = 1 - k, [fuera, dentro] = COMISURAS[l].map(punto);
      return { centro: o.centro, arriba: [fuera, ...ARRIBA[l].map(punto), dentro] };
    }),
  });

  // la tarjeta gráfica quiere un vértice por cada sitio de la imagen: se parten los de las costuras
  const junta = new Map<number, number>();
  const deV: number[] = [], deUv: number[] = [];
  const nUv = uvF.length / 2;
  const idx = Uint32Array.from(S.tri, (v, i) => {
    const u = SU.tri[i], k = v * nUv + u;
    let n = junta.get(k);
    if (n === undefined) {
      junta.set(k, (n = deV.length));
      deV.push(v);
      deUv.push(u);
    }
    return n;
  });
  const toma = (d: ArrayLike<number>, k: number, por = deV): Float32Array => {
    const s = new Float32Array(por.length * k);
    por.forEach((v, i) => {
      for (let q = 0; q < k; q++) s[i * k + q] = d[v * k + q];
    });
    return s;
  };
  for (let v = 0; v < S.nv; v++) {
    const l = Math.hypot(canonN[v * 3], canonN[v * 3 + 1], canonN[v * 3 + 2]) || 1;
    for (let q = 0; q < 3; q++) canonN[v * 3 + q] /= l;
  }
  avisa(1, 'Listo');
  return {
    pos: toma(pos, 3), nor: toma(nor, 3), uv: toma(uvF, 2, deUv), idx, canon: toma(canon, 3), canonN: toma(canonN, 3), pelo: toma(hay, 1), barba: toma(barba, 1), luz: toma(luz, 1), fin: toma(fin, 1),
    lado: piel.lado, color: piel.color, normal, ojos, mechones, giros: F.camaras.map((c: Camara) => Math.round(angulos(c).giro)),
    error: MM * (F.siluetas.reduce((a, x) => a + x, 0) / Math.max(1, F.siluetas.length)), medidas, encaje: F, base,
  };
}

/** la persona sin la ropa: lo que puede ir a la piel */
function sinRopa(f: FotoLista): Uint8Array {
  return Uint8Array.from(f.persona, (p, i) => Math.max(0, p - f.ropa[i]));
}
