import type { Base } from './base';
import { masDeFrente, proyectar, type Camara } from './camara';
import { cuadrar, type Destino } from './cuadrar';
import { camaraDe, type FotoLista, type Mapa } from './mapas';
import { Cuadrados } from './lineal';
import { ABAJO, ARRIBA, cantos, COMISURAS } from './parpados';
import { vecindad } from './piel';
import { normales, pintar } from './raster';
import { corregirMapa, medir, pesoDeVista, sesgoDelMapa, type VistaRelieve } from './relieve';
import { canto } from './silueta';

// Moldear: lo que ninguna cabeza media sabe. Partiendo de la forma ya encajada, cada punto de la malla se mueve por su cuenta en las tres
// direcciones para que la silueta caiga en el borde de la foto, los párpados y los labios en su línea y el relieve mire hacia donde dice la red.
// Cuesta apartarse de la forma encajada y que dos vecinos se muevan distinto: donde no hay medidas, la cabeza se queda como estaba.

/** los bordes de los ojos y de los labios en MediaPipe: los puntos que de verdad caen sobre una línea que se ve */
const PARPADOS = [...ARRIBA, ...ABAJO, ...COMISURAS].flat();
const LABIOS = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
/** los de por dentro: con la boca cerrada todos caen en la raya y no dicen a qué labio pertenecen; solo valen con ella abierta */
const LABIOS_DENTRO = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];

export interface OpcionesMoldear {
  vueltas?: number;
  /** de qué tamaño para abajo manda el relieve (unidades de la cabeza) */
  escala?: number;
  siluetas?: number;
  lineas?: number;
  /** cuánto cuesta que dos vecinos se muevan distinto */
  tension?: number;
  /** lo que tira de cada vértice su sitio en las fotos (cuadrar.ts) y en qué vueltas se vuelve a mirar */
  cuadre?: number;
  cuadres?: number[];
}

/** la derivada de lo que se mueve un punto en la imagen (dirección nu, nv) respecto a su sitio en la cabeza */
function haciaLaImagen(c: Camara, x: number, y: number, z: number, nu: number, nv: number): [number, number, number] {
  const { R, t, f } = c;
  const X = R[0] * x + R[1] * y + R[2] * z + t[0], Y = R[3] * x + R[4] * y + R[5] * z + t[1], Z = R[6] * x + R[7] * y + R[8] * z + t[2];
  const a = (f * nu) / Z, b = (f * nv) / Z, d = (-f * (nu * X + nv * Y)) / (Z * Z);
  return [a * R[0] + b * R[3] + d * R[6], a * R[1] + b * R[4] + d * R[7], a * R[2] + b * R[5] + d * R[8]];
}

/** en veces lo que tira la forma de partida */
const CUADRE = 8;

export function moldear(b: Base, pos0: ArrayLike<number>, camaras: Camara[], fotos: FotoLista[], mapas: Mapa[], op: OpcionesMoldear = {}): Float32Array {
  const { boca, cuencas, borde: filo, hombros } = b.partes;
  const pos = Float32Array.from(pos0);
  let D = new Float64Array(b.nv * 3);
  const k2 = (2 * Math.PI / (op.escala ?? 0.35)) ** 2;
  const dentro = (v: number): number => Math.max(boca[v], cuencas[v]);
  const largo = new Float64Array(b.aristas.length / 2);
  for (let e = 0; e < largo.length; e++) {
    const i = b.aristas[e * 2] * 3, j = b.aristas[e * 2 + 1] * 3;
    largo[e] = Math.hypot(pos0[i] - pos0[j], pos0[i + 1] - pos0[j + 1], pos0[i + 2] - pos0[j + 2]) || 1e-6;
  }
  // ¿cerrada? lo dicen los puntos de dentro de los labios en la foto más de frente
  const deFrente = masDeFrente(camaras), uvF = fotos[deFrente].uv;
  const lejos = (i: number, j: number): number => Math.hypot(uvF[i * 2] - uvF[j * 2], uvF[i * 2 + 1] - uvF[j * 2 + 1]);
  const cerrada = lejos(13, 14) < 0.06 * lejos(61, 291);
  const pares = cerrada ? labiosQueSeTocan(b) : [];
  // alrededor del ojo la red confunde las pestañas con el párpado: ahí mandan los puntos, que ya están en su sitio (parpados.ts)
  const { ini, vec } = vecindad(b.nv, b.idx);
  let ojo = Float32Array.from(filo, (x) => (x > 0.3 ? 1 : 0));
  for (let q = 0; q < 4; q++)
    ojo = ojo.map((x, v) => {
      let a = x;
      for (let e = ini[v]; e < ini[v + 1]; e++) a = Math.max(a, ojo[vec[e]] - 0.2);
      return a;
    });
  const filos = cantos(b);
  let destinos: Destino[] = [];
  for (let it = 0; it < (op.vueltas ?? 4); it++) {
    const nor = normales(pos, b.idx);
    if ((op.cuadres ?? [0, 2]).includes(it) && (op.cuadre ?? CUADRE) > 0) destinos = cuadrar(b, pos, camaras, mapas, fotos);
    const vistas: VistaRelieve[] = mapas.map((m) => {
      const c = camaraDe(m, camaras[m.foto]);
      const ve = pesoDeVista(c, pos, nor, b.idx);
      for (let v = 0; v < b.nv; v++) if (dentro(v) > 0.5 || filo[v] > 0.6) ve[v] = 0;
      m.sesgo = sesgoDelMapa(c, m.piel, pos, nor, ve, m.sesgo);
      return { camara: c, mapa: corregirMapa(c, m.piel, m.sesgo), calidad: m.calidad };
    });
    const med = medir(vistas, pos, nor, b.idx);
    for (let v = 0; v < b.nv; v++) med.peso[v] *= (1 - Math.min(1, 1.6 * dentro(v))) * (1 - 0.8 * ojo[v]);
    const S = new Cuadrados(b.nv);
    const tension = op.tension ?? 0.06;
    for (let e = 0; e < largo.length; e++) {
      const i = b.aristas[e * 2], j = b.aristas[e * 2 + 1], l2 = largo[e] ** 2;
      const p = Math.min(med.peso[i], med.peso[j]);
      // lo de dentro de la boca va pegado a su borde; lo de dentro de los ojos también, pero sin impedir que los párpados se abran o se cierren
      S.vector([i, j], [1, -1], [0, 0, 0], (tension + 0.5 * (1 - Math.min(1, p * 3)) + Math.max(3 * Math.max(boca[i], boca[j]), 0.1 * Math.max(cuencas[i], cuencas[j]))) / l2);
      if (p <= 0.03) continue;
      let nx = med.n[i * 3] + med.n[j * 3], ny = med.n[i * 3 + 1] + med.n[j * 3 + 1], nz = med.n[i * 3 + 2] + med.n[j * 3 + 2];
      const ln = Math.hypot(nx, ny, nz) || 1;
      nx /= ln;
      ny /= ln;
      nz /= ln;
      const ex = pos0[i * 3] - pos0[j * 3], ey = pos0[i * 3 + 1] - pos0[j * 3 + 1], ez = pos0[i * 3 + 2] - pos0[j * 3 + 2];
      S.escalar([i, j], [nx, ny, nz, -nx, -ny, -nz], -(nx * ex + ny * ey + nz * ez), p / l2);
    }
    // lo de dentro de los ojos y la boca va con su borde, sin sujetarse a nada más
    for (let v = 0; v < b.nv; v++) S.vector([v], [1], [0, 0, 0], k2 * (1 + 4 * hombros[v]) * (dentro(v) > 0.5 ? 0.02 : 1 - 0.7 * ojo[v]));
    // cada rasgo a su sitio en las fotos
    const wq = (op.cuadre ?? CUADRE) * k2;
    destinos.forEach((d, q) => {
      const c = camaraDe(mapas[q], camaras[d.foto]);
      for (let v = 0; v < b.nv; v++) {
        const w = d.w[v] * (1 - ojo[v]);
        if (w < 0.03) continue;
        const [x, y, z] = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
        const [u, g, Z] = proyectar(c, x, y, z);
        const e = c.f / Z;
        for (const [nu, nv, falta] of [[1, 0, (d.x[v] - u) / e], [0, 1, (d.y[v] - g) / e]]) {
          const a = haciaLaImagen(c, x, y, z, nu, nv).map((p) => p / e);
          S.escalar([v], a, falta + a[0] * D[v * 3] + a[1] * D[v * 3 + 1] + a[2] * D[v * 3 + 2], wq * w);
        }
      }
    });
    // las siluetas
    const ws = (op.siluetas ?? 8) * k2;
    const alcance = [0.05, 0.035, 0.025, 0.02][Math.min(3, it)];
    mapas.forEach((m, q) => {
      if (q > 0 && mapas[q - 1].foto === m.foto) return;
      const c = camaraDe(m, camaras[m.foto]);
      const r = pintar(c, pos, b.idx);
      const k = canto(c, pos, nor, b.idx, m.persona, m.ropa, alcance, (v) => dentro(v) < 0.5, r, m.pelo);
      for (let i = 0; i < k.vert.length; i++) {
        const v = k.vert[i];
        let falta = k.falta[i] / k.escala[i];
        if (k.pelo[i]) {
          falta -= 0.02;
          if (falta > 0) continue;
        }
        const h = haciaLaImagen(c, pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], k.n[i * 2], k.n[i * 2 + 1]);
        const e = k.escala[i];
        const a = h.map((x) => x / e);
        S.escalar([v], a, falta + a[0] * D[v * 3] + a[1] * D[v * 3 + 1] + a[2] * D[v * 3 + 2], ws * k.peso[i]);
      }
    });
    // las líneas de los párpados y los labios, en las fotos que las ven de frente
    const wl = (op.lineas ?? 4) * k2;
    const faltan = camaras.map(() => new Map<number, [number, number, number]>());
    for (const [grupo, peso, giro, ancho] of [[PARPADOS, 100, 0.8, 0.05], [LABIOS, 1, 0.55, 0.02], [cerrada ? [] : LABIOS_DENTRO, 1, 0.55, 0.02]] as const)
      for (const i of grupo) {
        const vs = [0, 1, 2].map((q) => b.puntosV[i * 3 + q]), w = [0, 1, 2].map((q) => b.puntosB[i * 3 + q]);
        const p = [0, 0, 0], n = [0, 0, 0], d = [0, 0, 0];
        vs.forEach((v, q) => {
          for (let s = 0; s < 3; s++) {
            p[s] += w[q] * pos[v * 3 + s];
            n[s] += w[q] * nor[v * 3 + s];
            d[s] += w[q] * D[v * 3 + s];
          }
        });
        camaras.forEach((c, k) => {
          // el gesto cambia de una foto a otra (parpadea, sonríe), y casar dos gestos a la vez es mover los ojos hacia delante: salían como una visera,
          // con un pliegue entre los dos. Los párpados, de una sola foto; la boca, sobre todo de ella
          const suya = k === deFrente ? 1 : grupo === PARPADOS ? 0 : 0.25;
          if (!suya) return;
          const [u, v, z] = proyectar(c, p[0], p[1], p[2]);
          const { R, t } = c;
          const mira = -((R[0] * n[0] + R[1] * n[1] + R[2] * n[2]) * (R[0] * p[0] + R[1] * p[1] + R[2] * p[2] + t[0]) + (R[3] * n[0] + R[4] * n[1] + R[5] * n[2]) * (R[3] * p[0] + R[4] * p[1] + R[5] * p[2] + t[1]) + (R[6] * n[0] + R[7] * n[1] + R[8] * n[2]) * z) / z;
          // (el canto del párpado mira hacia abajo: en él no dice si se ve)
          const frente = suya * Math.max(k === deFrente ? 0.5 : 0, Math.min(1, (frontal(c) - giro) / 0.15)) * (grupo === PARPADOS ? 1 : Math.max(0, Math.min(1, (mira + 0.1) / 0.4)));
          if (frente <= 0) return;
          const e = c.f / z;
          const fu = (fotos[k].uv[i * 2] - u) / e, fv = (fotos[k].uv[i * 2 + 1] - v) / e;
          const r = Math.hypot(fu, fv);
          const pw = (wl * peso * frente) / (1 + (r / ancho) ** 2);
          if (grupo === PARPADOS) faltan[k].set(i, [fu, fv, pw]);
          for (const [nu, nv, falta] of [[1, 0, fu], [0, 1, fv]]) {
            const a = haciaLaImagen(c, p[0], p[1], p[2], nu, nv).map((x) => x / e);
            S.escalar(vs, w.flatMap((x) => [x * a[0], x * a[1], x * a[2]]), falta + a[0] * d[0] + a[1] * d[1] + a[2] * d[2], pw);
          }
        });
      }
    // y el canto entero de cada párpado, con lo que les falta a los puntos de su línea
    camaras.forEach((c, k) => {
      if (!faltan[k].size) return;
      for (const f of filos) {
        const P = f.puntos.map((i) => faltan[k].get(i)!), x = pos[f.v * 3], y = pos[f.v * 3 + 1], z = pos[f.v * 3 + 2];
        const e = c.f / proyectar(c, x, y, z)[2], pw = f.peso * Math.min(P[1][2], P[2][2]);
        for (const [nu, nv, q] of [[1, 0, 0], [0, 1, 1]]) {
          const a = haciaLaImagen(c, x, y, z, nu, nv).map((p) => p / e);
          S.escalar([f.v], a, P.reduce((s, p, h) => s + f.partes[h] * p[q], 0) + a[0] * D[f.v * 3] + a[1] * D[f.v * 3 + 1] + a[2] * D[f.v * 3 + 2], pw);
        }
      }
    });
    // con la boca cerrada los labios se tocan: si no, se ve una raya de dentro de la boca
    for (const [i, j] of pares) S.vector([i, j], [1, -1], [0, 1, 2].map((q) => b.media[i * 3 + q] - b.media[j * 3 + q] - pos0[i * 3 + q] + pos0[j * 3 + q]), 60 * k2);
    D = S.resolver(D, 250, 1e-4) as Float64Array<ArrayBuffer>;
    for (let i = 0; i < pos.length; i++) pos[i] = pos0[i] + D[i];
  }
  return desplegar(b, pos0, pos, ini, vec, ojo);
}

/** lo más que puede torcerse un trozo de piel respecto a la cabeza encajada: de ahí en adelante no es un rasgo, es un pliegue. Un párpado, al cerrarse, más */
const TORCIDO = Math.cos((50 * Math.PI) / 180), TORCIDO_PARPADO = Math.cos((105 * Math.PI) / 180);

/**
 * Lo último: donde la piel se ha doblado sobre sí misma, lo movido se reparte con lo de alrededor hasta que deja de estarlo. `ojo`: por vértice, si es de
 * los párpados.
 */
export function desplegar(b: Base, pos0: ArrayLike<number>, pos: Float32Array, ini: ArrayLike<number>, vec: ArrayLike<number>, ojo: ArrayLike<number>): Float32Array {
  const { boca, cuencas, borde, oreja } = b.partes;
  // los cantos de los párpados y de los labios sí giran: al cerrar los ojos o la boca
  const mira = (v: number): boolean => boca[v] < 0.3 && cuencas[v] < 0.3 && borde[v] < 0.6 && oreja[v] < 0.5;
  const normal = (p: ArrayLike<number>, t: number, s: number[]): number[] => {
    const i = b.idx[t] * 3, j = b.idx[t + 1] * 3, k = b.idx[t + 2] * 3;
    const a = p[j] - p[i], c = p[j + 1] - p[i + 1], d = p[j + 2] - p[i + 2], e = p[k] - p[i], f = p[k + 1] - p[i + 1], g = p[k + 2] - p[i + 2];
    s[0] = c * g - d * f;
    s[1] = d * e - a * g;
    s[2] = a * f - c * e;
    const l = Math.hypot(s[0], s[1], s[2]) || 1;
    for (let q = 0; q < 3; q++) s[q] /= l;
    return s;
  };
  const n0: number[] = [], n1: number[] = [];
  for (let it = 0; it < 24; it++) {
    const toca = new Uint8Array(b.nv);
    let hay = false;
    for (let t = 0; t < b.idx.length; t += 3) {
      if (!mira(b.idx[t]) || !mira(b.idx[t + 1]) || !mira(b.idx[t + 2])) continue;
      normal(pos0, t, n0);
      normal(pos, t, n1);
      const parpado = ojo[b.idx[t]] + ojo[b.idx[t + 1]] + ojo[b.idx[t + 2]] > 0.9;
      if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] > (parpado ? TORCIDO_PARPADO : TORCIDO)) continue;
      hay = true;
      for (let q = 0; q < 3; q++) toca[b.idx[t + q]] = 1;
    }
    if (!hay) break;
    // con un margen alrededor, que crece si no basta
    for (let k = 0; k < 2 + it / 4; k++) {
      const antes = toca.slice();
      for (let v = 0; v < b.nv; v++) if (antes[v]) for (let e = ini[v]; e < ini[v + 1]; e++) toca[vec[e]] = 1;
    }
    for (let k = 0; k < 6; k++)
      for (let v = 0; v < b.nv; v++) {
        if (!toca[v]) continue;
        const n = ini[v + 1] - ini[v];
        for (let q = 0; q < 3; q++) {
          let s = 0;
          for (let e = ini[v]; e < ini[v + 1]; e++) s += pos[vec[e] * 3 + q] - pos0[vec[e] * 3 + q];
          pos[v * 3 + q] += 0.7 * (pos0[v * 3 + q] + s / n - pos[v * 3 + q]);
        }
      }
  }
  return pos;
}

/** Los pares de vértices (labio de arriba, labio de abajo) que se tocan con la boca cerrada, como la tiene la cabeza media. */
function labiosQueSeTocan(b: Base): [number, number][] {
  const { labios, boca } = b.partes;
  // en la imagen de la piel la boca es un corte: un labio queda por encima y el otro por debajo de la línea de las comisuras
  const v = new Float32Array(b.nv).fill(-1);
  for (let i = 0; i < b.cuadros.length; i++) if (v[b.cuadros[i]] < 0 && boca[b.cuadros[i]] < 0.5) v[b.cuadros[i]] = b.uv[b.cuadrosUv[i] * 2 + 1];
  const comisura = (v[b.puntosV[78 * 3]] + v[b.puntosV[308 * 3]]) / 2;
  const arriba: number[] = [], abajo: number[] = [];
  for (let i = 0; i < b.nv; i++) if (labios[i] > 0.5 && boca[i] < 0.5 && v[i] >= 0) (v[i] < comisura ? arriba : abajo).push(i);
  const sal: [number, number][] = [];
  for (const i of arriba) {
    let mejor = -1, d = 0.011; // 2 mm
    for (const j of abajo) {
      const l = Math.hypot(b.media[i * 3] - b.media[j * 3], b.media[i * 3 + 1] - b.media[j * 3 + 1], b.media[i * 3 + 2] - b.media[j * 3 + 2]);
      if (l < d) [mejor, d] = [j, l];
    }
    if (mejor >= 0) sal.push([i, mejor]);
  }
  return sal;
}

/** 1 si la cara mira a la cámara, 0 de perfil */
const frontal = (c: Camara): number => {
  const { R, t } = c;
  const x = -(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]), y = -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]), z = -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2]);
  return z / Math.hypot(x, y, z);
};
