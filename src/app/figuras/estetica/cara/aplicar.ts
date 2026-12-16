import type { V3 } from './algebra';
import { ANCLAS_CABEZA } from './anclas-cabeza';
import { ajustarRbf, evaluarMuchos, evaluarRbf, type Rbf } from './deformar';
import { agrupar, tirones, type FotoContorno } from './contornos';
import { confianzaDe, piel, rellenarPapada, type CaraPaciente, type PielVertices } from './modelo';
import { CONTORNO, PUNTOS_CARA } from './reconstruir';

// La cara del paciente puesta sobre la malla: posiciones y normales nuevas de cada vértice, la piel (atlas y pesos) y cómo llevar un
// punto cualquiera de la cabeza de siempre a la deformada (para las marcas del plan, que se guardan en la de siempre).

export interface FormaCara extends PielVertices {
  pos: Float32Array;
  nor: Float32Array;
  /** un punto de la cabeza de siempre → dónde queda en la del paciente */
  deformar(x: number, y: number, z: number): V3;
}

/** los dos niveles de la deformación (radio en unidades de la cabeza: 1 ≈ 18 cm) */
const GENERAL = { radio: 0.7, suavizado: 0.2 };
const DETALLE = { radio: 0.2, suavizado: 0.2 };
/** lo mismo para lo que falta hasta el contorno de las fotos: la papada y el cuello se mueven enteros; la punta de la nariz, sola */
const AJUSTE_GENERAL = { radio: 0.6, suavizado: 0.15 };
const AJUSTE_DETALLE = { radio: 0.18, suavizado: 0.1 };
/** el alisado de los movimientos entre puntos vecinos: cada vuelta va y vuelve un poco más (Taubin), que quita el temblor sin encoger la cara */
const VUELTAS_CONTORNO = 4;
const ALISADO = { vueltas: 6, va: 0.5, vuelve: -0.53 };

/** los centros fijos: puntos de la cabeza lejos de la cara (coronilla, nuca, cuello) que no se mueven, para que la deformación no se escape */
function quietos(pos: ArrayLike<number>, centros: number[], max = 90): number[] {
  const n = pos.length / 3;
  const lejos = (x: number, y: number, z: number): number => {
    let m = Infinity;
    for (let i = 0; i < centros.length; i += 3) m = Math.min(m, Math.hypot(x - centros[i], y - centros[i + 1], z - centros[i + 2]));
    return m;
  };
  const cand: number[] = [];
  for (let j = 0; j < n; j += 61) {
    const x = pos[j * 3], y = pos[j * 3 + 1], z = pos[j * 3 + 2];
    if (lejos(x, y, z) > 0.32) cand.push(x, y, z);
  }
  // muestreo del más lejano: repartidos por toda la parte de atrás
  const elegidos: number[] = [];
  const dmin = new Float64Array(cand.length / 3).fill(Infinity);
  let k = 0;
  for (let e = 0; e < max && e < cand.length / 3; e++) {
    elegidos.push(cand[k * 3], cand[k * 3 + 1], cand[k * 3 + 2]);
    let mejor = 0;
    for (let i = 0; i < dmin.length; i++) {
      dmin[i] = Math.min(dmin[i], Math.hypot(cand[i * 3] - cand[k * 3], cand[i * 3 + 1] - cand[k * 3 + 1], cand[i * 3 + 2] - cand[k * 3 + 2]));
      if (dmin[i] > dmin[mejor]) mejor = i;
    }
    k = mejor;
  }
  return elegidos;
}

/** con quién está unido cada punto de la malla de MediaPipe */
function vecinosDe(triangulos: ArrayLike<number>): Set<number>[] {
  const vec = Array.from({ length: PUNTOS_CARA }, () => new Set<number>());
  for (let t = 0; t + 2 < triangulos.length; t += 3)
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      vec[triangulos[t + a]].add(triangulos[t + b]);
      vec[triangulos[t + b]].add(triangulos[t + a]);
    }
  return vec;
}

/**
 * Cuánto del sesgo del método se descuenta en cada punto: todo por dentro de la cara y nada en el contorno (de sien a sien por la barbilla).
 * Allí MediaPipe pone los puntos en la silueta de la persona, pero en la cabeza de porcelana, de mandíbula muy fina, los ponía por fuera:
 * descontarlo dejaba a todo el mundo con la mandíbula estrecha. En medio, la mitad, para que no haya escalón.
 */
function cuantoSesgo(vec: Set<number>[]): Float64Array {
  const c = new Float64Array(PUNTOS_CARA).fill(1);
  for (const i of CONTORNO) for (const j of vec[i]) c[j] = 0.5;
  for (const i of CONTORNO) c[i] = 0;
  return c;
}

/**
 * Los desplazamientos, alisados sobre la malla de MediaPipe (cada punto, medio camino hacia la media de sus vecinos fiables, y vuelta):
 * los puntos tiemblan un par de milímetros de una vista a otra, y ese ruido entre vecinos tan juntos (párpados, labios) haría ondas.
 */
function suavizar(d: ArrayLike<number>, vec: Set<number>[], conf: ArrayLike<number>): Float64Array {
  let x = Float64Array.from(d);
  for (let paso = 0; paso < ALISADO.vueltas * 2; paso++) {
    const l = paso % 2 ? ALISADO.vuelve : ALISADO.va;
    const y = x.slice();
    for (let i = 0; i < PUNTOS_CARA; i++) {
      let w = 0;
      const m = [0, 0, 0];
      for (const j of vec[i]) {
        if (conf[j] < 1) continue;
        w++;
        for (let k = 0; k < 3; k++) m[k] += x[j * 3 + k];
      }
      if (!w) continue;
      for (let k = 0; k < 3; k++) y[i * 3 + k] = (1 - l) * x[i * 3 + k] + (l * m[k]) / w;
    }
    x = y;
  }
  return x;
}

/** normales suaves de una malla (por área) */
export function normalesMalla(pos: ArrayLike<number>, indices: ArrayLike<number>): Float32Array {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      n[i] += nx;
      n[i + 1] += ny;
      n[i + 2] += nz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
  }
  return n;
}

/** dos niveles de RBF: uno amplio y otro corto con lo que le falta (cuanto: qué parte) */
function dosNiveles(cen: Float64Array, val: Float64Array, m: number, g: typeof GENERAL, d: typeof GENERAL, cuanto: (x: number, y: number) => number = () => 1): [Rbf, Rbf] {
  const general = ajustarRbf(cen, val, m, g.suavizado, g.radio);
  const resto = val.slice();
  const a = new Float64Array(m);
  for (let i = 0; general && i < cen.length / 3; i++) {
    evaluarRbf(general, cen[i * 3], cen[i * 3 + 1], cen[i * 3 + 2], a);
    const c = cuanto(cen[i * 3], cen[i * 3 + 1]);
    for (let k = 0; k < m; k++) resto[i * m + k] = c * (resto[i * m + k] - a[k]);
  }
  const detalle = general && ajustarRbf(cen, resto, m, d.suavizado, d.radio);
  if (!general || !detalle) throw new Error('No se pudo ajustar la deformación');
  return [general, detalle];
}

async function sumar(niveles: Rbf[], pos: Float32Array, m: number, ceder: () => Promise<void>): Promise<Float32Array> {
  const total = new Float32Array((pos.length / 3) * m);
  const uno = new Float32Array(total.length);
  for (const r of niveles) {
    await evaluarMuchos(r, pos, uno, ceder);
    for (let i = 0; i < total.length; i++) total[i] += uno[i];
  }
  return total;
}

/** el detalle es para el perfil (nariz, labios, barbilla); hacia las mejillas y en el cuello, solo lo general, o salen bultos y surcos */
const cuantoDetalle = (x: number, y: number): number => Math.max(0, Math.min(1, (y + 0.34) / 0.14)) * Math.exp(-((x / 0.12) ** 4));

/** el ajuste al contorno (x, y, z, dx, dy, dz de cada grupo) repartido por la malla: lejos de lo medido, la cara y la nuca se quedan quietas */
function nivelesAjuste(ajuste: ArrayLike<number>, pos: ArrayLike<number>): [Rbf, Rbf] {
  const centros: number[] = [];
  const valores: number[] = [];
  for (let i = 0; i < ajuste.length; i += 6) {
    centros.push(ajuste[i], ajuste[i + 1], ajuste[i + 2]);
    valores.push(ajuste[i + 3], ajuste[i + 4], ajuste[i + 5]);
  }
  const medidos = centros.length;
  const an = ANCLAS_CABEZA.anclas;
  for (let i = 0; i < PUNTOS_CARA; i++) {
    let min = Infinity;
    // lejos de lo medido y unos de otros
    for (let j = 0; j < centros.length; j += 3)
      min = Math.min(min, Math.hypot(an[i * 3] - centros[j], an[i * 3 + 1] - centros[j + 1], an[i * 3 + 2] - centros[j + 2]) / (j < medidos ? 0.1 : 0.04));
    if (min < 1) continue;
    centros.push(an[i * 3], an[i * 3 + 1], an[i * 3 + 2]);
    valores.push(0, 0, 0);
  }
  const fijos = quietos(pos, centros);
  centros.push(...fijos);
  valores.push(...fijos.map(() => 0));
  return dosNiveles(new Float64Array(centros), new Float64Array(valores), 3, AJUSTE_GENERAL, AJUSTE_DETALLE, cuantoDetalle);
}

/** Mide el contorno en las fotos y deja en cara.ajuste lo que hay que mover para que el de la malla caiga encima. Devuelve los puntos medidos. */
export async function ajustarContorno(
  cara: Omit<CaraPaciente, 'atlas'>,
  fotos: FotoContorno[],
  pos: Float32Array,
  indices: ArrayLike<number>,
  ceder: () => Promise<void> = () => new Promise((r) => setTimeout(r)),
): Promise<number> {
  const nor = normalesMalla(pos, indices);
  const { campo } = await camposDe(cara, pos, ceder);
  const sin = Float32Array.from(pos, (p, j) => p + campo[Math.floor(j / 3) * 6 + (j % 3)]);
  let niveles: Rbf[] = [];
  let def = sin;
  const a = new Float64Array(3);
  for (let vuelta = 0; vuelta < VUELTAS_CONTORNO; vuelta++) {
    const grupos = agrupar(tirones(fotos, def, indices, pos, nor), pos);
    if (grupos.length < 60) break;
    // lo que ya se había movido ahí, más lo que falta
    for (let i = 0; i < grupos.length; i += 6)
      for (const r of niveles) {
        evaluarRbf(r, grupos[i], grupos[i + 1], grupos[i + 2], a);
        for (let k = 0; k < 3; k++) grupos[i + 3 + k] += a[k];
      }
    cara.ajuste = grupos.map((v) => Math.round(v * 1e4) / 1e4);
    niveles = nivelesAjuste(cara.ajuste, pos);
    if (vuelta === VUELTAS_CONTORNO - 1) break;
    const mas = await sumar(niveles, pos, 3, ceder);
    def = sin.map((v, j) => v + mas[j]);
  }
  return (cara.ajuste?.length ?? 0) / 6;
}

/** la deformación que dicen los puntos de MediaPipe: lo que se mueve cada vértice (3) y el sesgo del método ahí (3) */
async function camposDe(cara: Pick<CaraPaciente, 'desplaz'>, pos: Float32Array, ceder: () => Promise<void>): Promise<{ niveles: Rbf[]; campo: Float32Array }> {
  const cab = ANCLAS_CABEZA;
  const conf = confianzaDe(cab);
  const vec = vecinosDe(cab.triangulos);
  const cuanto = cuantoSesgo(vec);
  // lo que se descuenta en cada punto, y hasta dónde se lleva el ancla: su sitio en la cara del paciente más ese sesgo
  const sesgo = Float64Array.from({ length: PUNTOS_CARA * 3 }, (_, j) => cuanto[Math.floor(j / 3)] * (cab.anclas[j] - cab.xCabeza[j]));
  const desplaz = suavizar(
    Float64Array.from(sesgo, (b, j) => cara.desplaz[j] + cab.xCabeza[j] + b - cab.anclas[j]),
    vec,
    conf,
  );
  // centros: los puntos fiables de la cara (con lo que se mueven y su sesgo) y los fijos de atrás
  const centros: number[] = [];
  const valores: number[] = [];
  for (let i = 0; i < PUNTOS_CARA; i++) {
    if (conf[i] < 1) continue;
    // dos centros casi en el mismo sitio con movimientos distintos (los labios por dentro, con la boca cerrada) harían saltar la malla:
    // se queda el primero
    let cerca = false;
    for (let j = 0; j < centros.length && !cerca; j += 3)
      cerca = Math.hypot(cab.anclas[i * 3] - centros[j], cab.anclas[i * 3 + 1] - centros[j + 1], cab.anclas[i * 3 + 2] - centros[j + 2]) < 0.012;
    if (cerca) continue;
    centros.push(cab.anclas[i * 3], cab.anclas[i * 3 + 1], cab.anclas[i * 3 + 2]);
    valores.push(
      desplaz[i * 3], desplaz[i * 3 + 1], desplaz[i * 3 + 2],
      sesgo[i * 3], sesgo[i * 3 + 1], sesgo[i * 3 + 2],
    );
  }
  const fijos = quietos(pos, centros);
  for (let i = 0; i < fijos.length; i += 3) {
    centros.push(fijos[i], fijos[i + 1], fijos[i + 2]);
    valores.push(0, 0, 0, 0, 0, 0);
  }
  await ceder();
  // en dos niveles: primero la forma general (ancho de la cara, mandíbula, mentón), con un radio grande que lleva consigo orejas, sienes y
  // cuello; después, con uno pequeño, lo que falta para clavar nariz, labios y párpados. Solo con el pequeño cambiaba la cara como una
  // careta y el resto de la cabeza se quedaba como estaba
  const niveles = dosNiveles(new Float64Array(centros), new Float64Array(valores), 6, GENERAL, DETALLE);
  return { niveles, campo: await sumar(niveles, pos, 6, ceder) };
}

export async function formaDeCara(
  cara: CaraPaciente,
  pos: Float32Array,
  indices: ArrayLike<number>,
  ceder: () => Promise<void> = () => new Promise((r) => setTimeout(r)),
): Promise<FormaCara> {
  const { niveles, campo } = await camposDe(cara, pos, ceder);
  const ajuste = cara.ajuste?.length ? nivelesAjuste(cara.ajuste, pos) : [];
  const mas = ajuste.length ? await sumar(ajuste, pos, 3, ceder) : null;
  const nv = pos.length / 3;
  const def = new Float32Array(nv * 3);
  const q = new Float32Array(nv * 3);
  for (let j = 0; j < nv; j++)
    for (let k = 0; k < 3; k++) {
      def[j * 3 + k] = pos[j * 3 + k] + campo[j * 6 + k] + (mas ? mas[j * 3 + k] : 0);
      q[j * 3 + k] = def[j * 3 + k] - campo[j * 6 + 3 + k];
    }
  const nor = normalesMalla(def, indices);
  await ceder();
  const p = piel(q, nor, cara, indices);
  rellenarPapada(p, pos, indices);
  return {
    pos: def,
    nor,
    ...p,
    deformar(x, y, z) {
      const r: V3 = [x, y, z];
      const a = new Float64Array(6);
      for (const n of [...niveles, ...ajuste]) {
        evaluarRbf(n, x, y, z, a);
        for (let k = 0; k < 3; k++) r[k] += a[k];
      }
      return r;
    },
  };
}
