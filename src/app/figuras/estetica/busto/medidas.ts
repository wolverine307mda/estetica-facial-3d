import type { Base } from './base';
import { puntosDe } from './forma';
import { ejesOjo, formaOjo, type OjoMedido } from './ojos';
import { vecindad } from './piel';

// Lo que se mide de cada cabeza hecha, para saber si un cambio en la reconstrucción la mejora o la rompe. Solo números: nada de
// esto va a la pantalla del paciente. Todo en milímetros, con 1 unidad de la cabeza ≈ 193 mm.

export const MM_CABEZA = 193;

export interface Medidas {
  /** por ojo (0: el izquierdo de la persona), cuánto más por delante de los párpados queda la córnea que en la cabeza media; > 0, peor */
  ojoSalido: [number, number];
  /** lo que se aparta cada punto de la cara del de su pareja al otro lado, de media */
  asimetria: number;
  /** distancia entre los dos globos, ancho de las alas de la nariz y de las comisuras de la boca */
  pupilas: number;
  nariz: number;
  boca: number;
  /** nariz y boca, en veces la distancia entre pupilas: lo que sale del modelo menos lo que se ve en la foto de más de frente (0 = igual); null sin foto */
  contraFoto: { nariz: number; boca: number } | null;
  /** nariz y boca (mm) de la cabeza justo tras ajustar la forma a los puntos, antes de moldearla con el relieve de las fotos: si ya salen anchas aquí, el fallo es del ajuste; si no, del moldeado */
  alAjustar?: { nariz: number; boca: number };
  /** aristas abiertas por encima del cuello, y puntos que sobresalen de sus vecinos (cuántos y el mayor) */
  huecos: number;
  picos: number;
  picoMax: number;
  /** los mismos, solo en la piel (sin el pelo, que es un bulto con mechones): de aquí sale lo que se ve mal en la cara */
  picosPiel: number;
  picoMaxPiel: number;
}

// puntos de MediaPipe: alas de la nariz, comisuras de la boca e iris
const NARIZ = [129, 358], BOCA = [61, 291], IRIS = [468, 473];
/** de aquí para abajo del cuello se acaba la malla: sus bordes abiertos son los de verdad */
const CUELLO = -0.3;
/** un punto «sobresale» si se aparta tanto (1 mm) de la media de sus vecinos */
const PICO = 1 / MM_CABEZA;

const dist = (p: ArrayLike<number>, a: number, b: number): number => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
const dist2 = (p: ArrayLike<number>, a: number, b: number): number => Math.hypot(p[a * 2] - p[b * 2], p[a * 2 + 1] - p[b * 2 + 1]);

/** Cuánto asoma la córnea por delante del canto de los párpados (en unidades de la cabeza; negativo, por detrás). */
export function asomo(b: Base, pos: ArrayLike<number>, centro: ArrayLike<number>, radio: number, iris: number, mira: ArrayLike<number>): number {
  const { limbo, cornea } = formaOjo(radio, iris);
  const punta = limbo + cornea - Math.sqrt(cornea * cornea - iris * iris);
  const z = ejesOjo(mira).slice(6);
  const apex = centro[2] + z[2] * punta;
  let s = 0, n = 0;
  for (let v = 0; v < b.nv; v++) {
    if (b.partes.borde[v] < 0.6) continue;
    const d = [pos[v * 3] - centro[0], pos[v * 3 + 1] - centro[1], pos[v * 3 + 2] - centro[2]];
    // el canto que cruza por delante del iris (a lo ancho de él), sin las comisuras, que se hunden hacia los lados
    if (Math.abs(d[0]) > iris * 1.5 || Math.abs(d[1]) > radio * 1.1) continue;
    s += pos[v * 3 + 2];
    n++;
  }
  return n ? apex - s / n : 0;
}

/**
 * Las medidas de una cabeza ya moldeada.
 * @param base la malla moldeada, sin subdividir
 * @param fina la malla fina, sus triángulos y lo que no se mira en ella (los ojos, la boca: allí la curva es de verdad)
 * @param foto los puntos de MediaPipe (en píxeles) de la foto más de frente
 */
export function medir(
  b: Base,
  base: ArrayLike<number>,
  ojos: Pick<OjoMedido, 'centro' | 'radio' | 'iris' | 'mira'>[],
  fina: { pos: ArrayLike<number>; tri: ArrayLike<number>; ignorar: ArrayLike<number>; pelo?: ArrayLike<number> },
  foto: ArrayLike<number> | null,
  ajuste?: ArrayLike<number>,
): Medidas {
  // los ojos, contra lo que ya pasa en la cabeza media
  const ojoSalido = ([0, 1] as const).map((k) => {
    const o = ojos[k], m = b.ojos[k];
    return MM_CABEZA * (asomo(b, base, o.centro, o.radio, o.iris, o.mira) - asomo(b, b.media, m.centro, m.radio, m.iris, [0, 0, 1]));
  }) as [number, number];

  // la simetría: cada punto de la cara, reflejado, contra el que tiene al otro lado
  let asim = 0, na = 0;
  for (let v = 0; v < b.nv; v++) {
    if (b.partes.lisa[v] < 0.5) continue;
    const u = b.espejo[v];
    asim += Math.hypot(base[v * 3] + base[u * 3], base[v * 3 + 1] - base[u * 3 + 1], base[v * 3 + 2] - base[u * 3 + 2]);
    na++;
  }

  const P = puntosDe(b, base, 478);
  const pupilas = MM_CABEZA * Math.hypot(ojos[0].centro[0] - ojos[1].centro[0], ojos[0].centro[1] - ojos[1].centro[1], ojos[0].centro[2] - ojos[1].centro[2]);
  const nariz = MM_CABEZA * dist(P, NARIZ[0], NARIZ[1]), boca = MM_CABEZA * dist(P, BOCA[0], BOCA[1]);
  let contraFoto: Medidas['contraFoto'] = null;
  if (foto) {
    const e = dist2(foto, IRIS[0], IRIS[1]);
    if (e > 1) contraFoto = { nariz: nariz / pupilas - dist2(foto, NARIZ[0], NARIZ[1]) / e, boca: boca / pupilas - dist2(foto, BOCA[0], BOCA[1]) / e };
  }

  let alAjustar: Medidas['alAjustar'];
  if (ajuste) {
    const A = puntosDe(b, ajuste, 478);
    alAjustar = { nariz: MM_CABEZA * dist(A, NARIZ[0], NARIZ[1]), boca: MM_CABEZA * dist(A, BOCA[0], BOCA[1]) };
  }

  // la malla fina: aristas con un solo triángulo y puntos que se salen de la media de sus vecinos
  const { pos, tri, ignorar, pelo } = fina, nf = pos.length / 3;
  const cuenta = new Map<number, number>();
  for (let t = 0; t < tri.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = tri[t + e], c = tri[t + ((e + 1) % 3)];
      if (pos[a * 3 + 1] < CUELLO || pos[c * 3 + 1] < CUELLO) continue;
      const k = Math.min(a, c) * nf + Math.max(a, c);
      cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
    }
  let huecos = 0;
  for (const n of cuenta.values()) if (n === 1) huecos++;
  const { ini, vec } = vecindad(nf, tri);
  let picos = 0, picoMax = 0, picosPiel = 0, picoMaxPiel = 0;
  for (let v = 0; v < nf; v++) {
    if (pos[v * 3 + 1] < CUELLO || ignorar[v] > 0.3 || ini[v + 1] === ini[v]) continue;
    const m = [0, 0, 0];
    for (let e = ini[v]; e < ini[v + 1]; e++) for (let q = 0; q < 3; q++) m[q] += pos[vec[e] * 3 + q] / (ini[v + 1] - ini[v]);
    const d = Math.hypot(pos[v * 3] - m[0], pos[v * 3 + 1] - m[1], pos[v * 3 + 2] - m[2]);
    const enPiel = !pelo || pelo[v] < 0.3;
    if (d > PICO) {
      picos++;
      if (enPiel) picosPiel++;
    }
    picoMax = Math.max(picoMax, d);
    if (enPiel) picoMaxPiel = Math.max(picoMaxPiel, d);
  }
  return { ojoSalido, alAjustar, asimetria: (MM_CABEZA * asim) / Math.max(1, na), pupilas, nariz, boca, contraFoto, huecos, picos, picoMax: MM_CABEZA * picoMax, picosPiel, picoMaxPiel: MM_CABEZA * picoMaxPiel };
}

/** Las medidas que han empeorado respecto a la vez anterior, con lo que dice cada una; vacío si ninguna. */
export function empeoran(antes: Medidas, ahora: Medidas, margen = 0.15): string[] {
  const s: string[] = [];
  const peor = (nombre: string, a: number, b: number, tope = margen): void => void (b > a + tope && s.push(`${nombre}: ${a.toFixed(2)} → ${b.toFixed(2)}`));
  peor('ojo izquierdo salido (mm)', antes.ojoSalido[0], ahora.ojoSalido[0]);
  peor('ojo derecho salido (mm)', antes.ojoSalido[1], ahora.ojoSalido[1]);
  peor('asimetría (mm)', antes.asimetria, ahora.asimetria);
  if (antes.contraFoto && ahora.contraFoto) {
    peor('nariz contra la foto', Math.abs(antes.contraFoto.nariz), Math.abs(ahora.contraFoto.nariz), 0.01);
    peor('boca contra la foto', Math.abs(antes.contraFoto.boca), Math.abs(ahora.contraFoto.boca), 0.01);
  }
  peor('huecos', antes.huecos, ahora.huecos, 0);
  peor('picos', antes.picos, ahora.picos, Math.max(3, 0.1 * antes.picos));
  peor('pico mayor (mm)', antes.picoMax, ahora.picoMax, 0.3);
  // las referencias de antes de separar piel y pelo no traen estos dos
  if (antes.picosPiel !== undefined) {
    peor('picos en la piel', antes.picosPiel, ahora.picosPiel, Math.max(2, 0.1 * antes.picosPiel));
    peor('pico mayor en la piel (mm)', antes.picoMaxPiel, ahora.picoMaxPiel, 0.3);
  }
  return s;
}

/** Una fila de texto para el registro de casos. */
export function resumen(m: Medidas): string {
  const f = (x: number, d = 1): string => x.toFixed(d);
  const c = m.contraFoto ? `${f(m.contraFoto.nariz * 100)} % nariz, ${f(m.contraFoto.boca * 100)} % boca` : 'sin foto';
  return `ojos salidos ${f(m.ojoSalido[0])}/${f(m.ojoSalido[1])} mm · asimetría ${f(m.asimetria)} mm · pupilas ${f(m.pupilas, 0)}, nariz ${f(m.nariz, 0)}, boca ${f(m.boca, 0)} mm · contra la foto ${c}${m.alAjustar ? ` (al ajustar: nariz ${f(m.alAjustar.nariz, 0)}, boca ${f(m.alAjustar.boca, 0)} mm)` : ''} · huecos ${m.huecos}, picos ${m.picos} (máx. ${f(m.picoMax)} mm), en la piel ${m.picosPiel} (máx. ${f(m.picoMaxPiel ?? 0)} mm)`;
}
