// Una vuelta de Catmull-Clark: cada cuadro se parte en cuatro y la superficie queda lisa. La cabeza base trae pocos puntos (es lo que se
// ajusta); la que se ve y se esculpe con el relieve tiene cuatro veces más. Como la regla es lineal, se calcula una sola vez como una matriz
// dispersa («este punto fino es 0,56 de aquel y 0,09 de estos otros») y sirve para la forma, las coordenadas de la porcelana y lo que haga falta.

export interface Subdivision {
  /** vértices finos: primero los de la base (en su orden), luego los de las aristas y luego los de los cuadros */
  nv: number;
  /** cuadros finos (4 índices) y los mismos partidos en triángulos */
  cuadros: Uint32Array;
  tri: Uint32Array;
  /** la matriz, en lista comprimida: el punto fino v es Σ peso[e]·base[de[e]], e de ini[v] a ini[v + 1] */
  ini: Uint32Array;
  de: Uint32Array;
  peso: Float32Array;
  /** para interpolar sin alisar: los puntos de la base de los que sale cada uno (−1 si no hay más) */
  padres: Int32Array;
}

/** Parte los cuadros. `liso = false` interpola sin más (para las coordenadas de la imagen, que no se alisan). */
export function subdividir(nv: number, cuadros: ArrayLike<number>, liso = true): Subdivision {
  const nq = cuadros.length / 4;
  // aristas: de la más baja a la más alta, con sus dos cuadros
  const aristas = new Map<number, number>();
  const ea: number[] = [], eb: number[] = [], ef: number[] = [], eg: number[] = [];
  const deCuadro = new Uint32Array(nq * 4);
  for (let q = 0; q < nq; q++)
    for (let k = 0; k < 4; k++) {
      const a = cuadros[q * 4 + k], b = cuadros[q * 4 + ((k + 1) & 3)];
      const clave = a < b ? a * nv + b : b * nv + a;
      let e = aristas.get(clave);
      if (e === undefined) {
        e = ea.length;
        aristas.set(clave, e);
        ea.push(Math.min(a, b));
        eb.push(Math.max(a, b));
        ef.push(q);
        eg.push(-1);
      } else eg[e] = q;
      deCuadro[q * 4 + k] = e;
    }
  const ne = ea.length;
  const total = nv + ne + nq;
  const padres = new Int32Array(total * 4).fill(-1);
  for (let v = 0; v < nv; v++) padres[v * 4] = v;
  for (let e = 0; e < ne; e++) padres.set([ea[e], eb[e]], (nv + e) * 4);
  for (let q = 0; q < nq; q++) for (let k = 0; k < 4; k++) padres[(nv + ne + q) * 4 + k] = cuadros[q * 4 + k];

  // lo que rodea a cada vértice de la base
  const carasDe: number[][] = Array.from({ length: nv }, () => []);
  const aristasDe: number[][] = Array.from({ length: nv }, () => []);
  for (let q = 0; q < nq; q++) for (let k = 0; k < 4; k++) carasDe[cuadros[q * 4 + k]].push(q);
  for (let e = 0; e < ne; e++) {
    aristasDe[ea[e]].push(e);
    aristasDe[eb[e]].push(e);
  }

  const ini = new Uint32Array(total + 1);
  const de: number[] = [], peso: number[] = [];
  const suma = new Map<number, number>();
  const mas = (v: number, w: number): void => void suma.set(v, (suma.get(v) ?? 0) + w);
  const cierra = (v: number): void => {
    for (const [i, w] of suma) {
      de.push(i);
      peso.push(w);
    }
    suma.clear();
    ini[v + 1] = de.length;
  };
  const cara = (q: number, w: number): void => {
    for (let k = 0; k < 4; k++) mas(cuadros[q * 4 + k], w / 4);
  };
  for (let v = 0; v < nv; v++) {
    const ar = aristasDe[v];
    const borde = ar.filter((e) => eg[e] < 0);
    if (!liso || !ar.length) mas(v, 1);
    else if (borde.length === 2) {
      // en el borde, la regla de las curvas: no tira de él lo de dentro
      mas(v, 0.75);
      for (const e of borde) mas(ea[e] === v ? eb[e] : ea[e], 0.125);
    } else if (borde.length) mas(v, 1);
    else {
      const n = ar.length;
      for (const q of carasDe[v]) cara(q, 1 / (n * n));
      for (const e of ar) {
        mas(ea[e], 1 / (n * n));
        mas(eb[e], 1 / (n * n));
      }
      mas(v, (n - 3) / n);
    }
    cierra(v);
  }
  for (let e = 0; e < ne; e++) {
    if (!liso || eg[e] < 0) {
      mas(ea[e], 0.5);
      mas(eb[e], 0.5);
    } else {
      mas(ea[e], 0.25);
      mas(eb[e], 0.25);
      cara(ef[e], 0.25);
      cara(eg[e], 0.25);
    }
    cierra(nv + e);
  }
  for (let q = 0; q < nq; q++) {
    cara(q, 1);
    cierra(nv + ne + q);
  }

  const finos = new Uint32Array(nq * 16);
  const tri = new Uint32Array(nq * 24);
  for (let q = 0; q < nq; q++)
    for (let k = 0; k < 4; k++) {
      // el cuadro de la esquina k: ella, la arista que sale, el centro y la arista que llega
      const a = cuadros[q * 4 + k], b = nv + deCuadro[q * 4 + k], c = nv + ne + q, d = nv + deCuadro[q * 4 + ((k + 3) & 3)];
      const o = q * 16 + k * 4, t = q * 24 + k * 6;
      finos[o] = a;
      finos[o + 1] = b;
      finos[o + 2] = c;
      finos[o + 3] = d;
      tri[t] = a;
      tri[t + 1] = b;
      tri[t + 2] = c;
      tri[t + 3] = a;
      tri[t + 4] = c;
      tri[t + 5] = d;
    }
  return { nv: total, cuadros: finos, tri, ini, de: Uint32Array.from(de), peso: Float32Array.from(peso), padres };
}

/** El punto fino que cae al otro lado de la cara de cada uno, a partir del espejo de los de la base (él mismo, si no lo hay). */
export function espejar(s: Subdivision, espejo: ArrayLike<number>): Uint32Array {
  const clave = (v: number, f: (x: number) => number): string => Array.from(s.padres.subarray(v * 4, v * 4 + 4)).map((x) => (x < 0 ? -1 : f(x))).sort((a, b) => a - b).join();
  const por = new Map<string, number>();
  for (let v = 0; v < s.nv; v++) por.set(clave(v, (x) => x), v);
  return Uint32Array.from({ length: s.nv }, (_, v) => por.get(clave(v, (x) => espejo[x])) ?? v);
}

/** Aplica la matriz a m datos por vértice. */
export function afinar(s: Subdivision, dato: ArrayLike<number>, m: number, sal = new Float32Array(s.nv * m)): Float32Array {
  for (let v = 0; v < s.nv; v++)
    for (let q = 0; q < m; q++) {
      let x = 0;
      for (let e = s.ini[v]; e < s.ini[v + 1]; e++) x += s.peso[e] * dato[s.de[e] * m + q];
      sal[v * m + q] = x;
    }
  return sal;
}

/**
 * Catmull-Clark encoge lo picudo (la punta de la nariz, el borde de la oreja). Se corrige la base para que sus puntos, una vez alisados, caigan
 * donde estaban: unas pocas vueltas de «suma lo que falta» bastan.
 */
export function sinEncoger(s: Subdivision, base: ArrayLike<number>, m = 3, vueltas = 6): Float32Array {
  const n = base.length / m;
  const c = Float32Array.from(base);
  const d = new Float32Array(base.length);
  for (let it = 0; it < vueltas; it++) {
    for (let v = 0; v < n; v++)
      for (let q = 0; q < m; q++) {
        let x = 0;
        for (let e = s.ini[v]; e < s.ini[v + 1]; e++) x += s.peso[e] * c[s.de[e] * m + q];
        d[v * m + q] = base[v * m + q] - x;
      }
    for (let i = 0; i < c.length; i++) c[i] += d[i];
  }
  return c;
}

/** Interpolación sin alisar de m datos por vértice (máscaras, coordenadas de la imagen). */
export function repartir(s: Subdivision, dato: ArrayLike<number>, m: number, sal = new Float32Array(s.nv * m)): Float32Array {
  for (let v = 0; v < s.nv; v++) {
    let n = 0;
    while (n < 4 && s.padres[v * 4 + n] >= 0) n++;
    for (let q = 0; q < m; q++) {
      let x = 0;
      for (let k = 0; k < n; k++) x += dato[s.padres[v * 4 + k] * m + q];
      sal[v * m + q] = x / n;
    }
  }
  return sal;
}
