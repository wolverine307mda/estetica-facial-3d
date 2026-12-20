import type { Base } from './base';
import { centro, proyectar, type Camara } from './camara';
import { lejosDe } from './camino';
import { camaraDe, type FotoLista, type Mapa } from './mapas';
import { patilla, vecindad } from './piel';
import { normales, pintar, seVen, tapadoPorOreja } from './raster';
import { canto, SuaveEsfera } from './silueta';

// El pelo, como bulto: dónde hay (lo dice el recorte de cada foto) y cuánto levanta del cráneo (lo dicen las siluetas, que se reparten con
// suavidad por toda la cabeza). Con eso la malla se infla hasta donde llega el pelo de verdad; el detalle lo ponen luego el relieve y los mechones.

export interface Pelo {
  /** por vértice de la base, 0–1 */
  hay: Float32Array;
  /** cuánto hay que levantar cada vértice (unidades de la cabeza) */
  alto: Float32Array;
  /** hasta dónde llegan las puntas más altas (unidades de la cabeza) y cuánto de punta lleva (0–1): 0 si el pelo va liso o suave, 1 si hay puntas muy por encima del resto */
  tope?: number;
  punta?: number;
}

const suave = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function medirPelo(b: Base, pos: ArrayLike<number>, camaras: Camara[], fotos: FotoLista[], mapas: Mapa[]): Pelo {
  const { cuero, oreja, boca, cuencas, hombros } = b.partes;
  const nv = b.nv;
  const nor = normales(pos, b.idx);
  const { ini, vec } = vecindad(nv, b.idx);
  // el centro del cráneo: desde ahí se miden las direcciones
  const C = [0, 0, 0];
  let n = 0;
  for (let v = 0; v < nv; v++) if (cuero[v] > 0.5) {
    for (let q = 0; q < 3; q++) C[q] += pos[v * 3 + q];
    n++;
  }
  for (let q = 0; q < 3; q++) C[q] /= n || 1;
  C[0] = 0;
  const dir = (v: number): number[] => [pos[v * 3] - C[0], pos[v * 3 + 1] - C[1], pos[v * 3 + 2] - C[2]];
  // —— cuánto levanta, donde la silueta es de pelo ——
  const dirs: number[][] = [], alt: number[] = [], pes: number[] = [];
  mapas.forEach((m, i) => {
    if (i > 0 && mapas[i - 1].foto === m.foto) return;
    const c = camaraDe(m, camaras[m.foto]);
    const k = canto(c, pos, nor, b.idx, m.persona, m.ropa, 0.4, (v) => cuero[v] > 0.3 && oreja[v] < 0.2, undefined, m.pelo);
    // el borde de la imagen no es el borde del pelo
    const lado = m.lado, esc = m.caja.lado / lado;
    for (let q = 0; q < k.vert.length; q++) {
      const v = k.vert[q];
      const [u, w] = proyectar(c, pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
      const x = u + k.n[q * 2] * k.falta[q], y = w + k.n[q * 2 + 1] * k.falta[q];
      const X = m.caja.x + x * esc, Y = m.caja.y + y * esc, f = fotos[m.foto];
      if (Math.min(X, Y, f.ancho - X, f.alto - Y) < 0.012 * f.ancho) continue;
      const h = k.falta[q] / k.escala[q];
      dirs.push(dir(v));
      alt.push(Math.max(0.004, h));
      pes.push(k.pelo[q] ? 1 : 0.25);
    }
  });
  if (dirs.length < 6) return { hay: Float32Array.from(cuero, (x) => 0 * x), alto: new Float32Array(nv) };
  // una muestra de cada tantas, y su reflejo en el otro lado de la cabeza con menos peso
  const paso = Math.max(1, Math.floor(dirs.length / 220));
  const D: number[][] = [], A: number[] = [], W: number[] = [];
  for (let i = 0; i < dirs.length; i += paso) {
    D.push(dirs[i], [-dirs[i][0], dirs[i][1], dirs[i][2]]);
    A.push(alt[i], alt[i]);
    W.push(pes[i], pes[i] * 0.12);
  }
  const orden = [...A].sort((x, y) => x - y);
  const tipico = orden[Math.floor(orden.length / 2)], tope = orden[Math.floor(orden.length * 0.98)] * 1.15;
  // el pelo de punta se delata porque las siluetas altas son mucho más altas que las típicas; en uno liso casi todas valen lo mismo
  const punta = suave(1.5, 2.4, orden[Math.floor(orden.length * 0.92)] / Math.max(0.01, tipico));
  const S = new SuaveEsfera(D, A, W, 0.42, 0.12, tipico);
  const bulto = new Float32Array(nv);
  for (let v = 0; v < nv; v++) {
    const d = dir(v);
    bulto[v] = Math.max(0.004, Math.min(tope, S.en(d[0], d[1], d[2])));
  }
  // —— dónde hay: cada foto lo dice de los sitios que ve, ya con el bulto puesto ——
  const inflada = Float32Array.from(pos);
  for (let v = 0; v < nv; v++) {
    const k = suave(0.1, 0.6, cuero[v]) * bulto[v] * 0.7;
    for (let q = 0; q < 3; q++) inflada[v * 3 + q] += k * nor[v * 3 + q];
  }
  const nI = normales(inflada, b.idx);
  const si = new Float32Array(nv), visto = new Float32Array(nv);
  mapas.forEach((m) => {
    const c = camaraDe(m, camaras[m.foto]);
    const r = pintar(c, inflada, b.idx);
    const ve = seVen(r, 0.03);
    const P = centro(c);
    const deOreja = tapadoPorOreja(r, b.idx, oreja, (0.035 * c.f) / Math.hypot(P[0], P[1] - 0.15, P[2]));
    for (let v = 0; v < nv; v++) {
      if (ve[v] < 0.5) continue;
      const u = r.uv[v * 3], w = r.uv[v * 3 + 1];
      const x = Math.round(u), y = Math.round(w);
      if (x < 1 || y < 1 || x >= m.lado - 1 || y >= m.lado - 1) continue;
      // pegado a la oreja lo que se ve en la foto es la oreja, no el pelo
      if (oreja[v] < 0.4 && deOreja[y * m.lado + x]) continue;
      const { R, t } = c;
      const p = [inflada[v * 3], inflada[v * 3 + 1], inflada[v * 3 + 2]], nn = [nI[v * 3], nI[v * 3 + 1], nI[v * 3 + 2]];
      const X = [0, 1, 2].map((q) => R[q * 3] * p[0] + R[q * 3 + 1] * p[1] + R[q * 3 + 2] * p[2] + t[q]);
      const N = [0, 1, 2].map((q) => R[q * 3] * nn[0] + R[q * 3 + 1] * nn[1] + R[q * 3 + 2] * nn[2]);
      const mira = -(X[0] * N[0] + X[1] * N[1] + X[2] * N[2]) / Math.hypot(...X);
      const o = y * m.lado + x;
      const per = m.persona.m[o] / 255;
      const k = suave(0.1, 0.6, mira) * per * m.calidad;
      if (k <= 0.01) continue;
      si[v] += k * Math.min(1, m.pelo.m[o] / 255 / Math.max(0.3, per));
      visto[v] += k;
    }
  });
  // lo que solo se ha visto de un lado vale para el otro
  const si0 = si.slice(), visto0 = visto.slice();
  for (let v = 0; v < nv; v++) {
    const u = b.espejo[v];
    if (visto0[v] > 0.1 || visto0[u] < 0.1) continue;
    si[v] = si0[u];
    visto[v] = visto0[u];
  }
  // donde no llega ninguna foto, lo que haya en lo más cercano que sí se ve: un calvo lo es también por detrás
  const cerca = new Float32Array(nv);
  let media = 0, nm = 0;
  for (let v = 0; v < nv; v++) if (cuero[v] > 0.5 && visto[v] > 0.1) {
    media += si[v] / visto[v];
    nm++;
  }
  media = nm ? media / nm : 1;
  for (let v = 0; v < nv; v++) cerca[v] = cuero[v] > 0.3 && visto[v] > 0.1 ? si[v] / visto[v] : media;
  for (let it = 0; it < 120; it++)
    for (let i = 0; i < nv; i++) {
      const v = it % 2 ? nv - 1 - i : i;
      if (cuero[v] > 0.3 && visto[v] > 0.1) continue;
      let s = 0;
      for (let e = ini[v]; e < ini[v + 1]; e++) s += cerca[vec[e]];
      cerca[v] = (s + 0.02 * media) / (ini[v + 1] - ini[v] + 0.02);
    }
  let hay = new Float32Array(nv);
  for (let v = 0; v < nv; v++) {
    const c = b.canon[v * 3 + 1];
    // donde puede haber: de la frente para arriba, los lados y la nuca; nunca en la cara ni en las orejas
    const cabe = (1 - suave(0.45, 0.85, oreja[v])) * (1 - Math.max(boca[v], cuencas[v], hombros[v]));
    const k = suave(0.02, 0.25, visto[v]);
    // (sin foto de ese lado, con un principio de patilla: cortado en recto delante de la oreja parece un casco)
    const enFoto = Math.max(cuero[v], suave(0.46, 0.62, c)) * (visto[v] ? si[v] / visto[v] : 0);
    const sinFoto = Math.max(cuero[v] * Math.max(cuero[v], suave(0.46, 0.62, c)), 0.85 * patilla(b.canon[v * 3], c, b.canon[v * 3 + 2]) * suave(0.3, 0.46, c)) * suave(0.2, 0.6, cerca[v]);
    hay[v] = cabe * (k * enFoto + (1 - k) * sinFoto);
  }
  for (let it = 0; it < 2; it++)
    hay = hay.map((x, v) => {
      let s = 0;
      for (let e = ini[v]; e < ini[v + 1]; e++) s += hay[vec[e]];
      return 0.5 * x + (0.5 * s) / Math.max(1, ini[v + 1] - ini[v]);
    });
  // pegado a la oreja por arriba y por detrás no hay foto de fiar (la oreja lo tapa o lo mancha con su color): sigue lo que hay alrededor, y el pelo
  // llega casi hasta ella; solo queda una tira fina de piel
  const deLaOreja: number[] = [];
  for (let v = 0; v < nv; v++) if (oreja[v] > 0.55) deLaOreja.push(v);
  const aLaOreja = lejosDe(pos, ini, vec, deLaOreja, 0.3);
  const dudoso = new Float32Array(nv);
  for (let v = 0; v < nv; v++) {
    const y = b.canon[v * 3 + 1], z = b.canon[v * 3 + 2];
    if (oreja[v] <= 0.55) dudoso[v] = suave(0.2, 0.12, aLaOreja[v]) * Math.max(suave(0.01, -0.05, z) * suave(0.36, 0.3, y), visto[v] > 0.05 ? 0 : 1);
  }
  let relleno = hay.slice();
  for (let it = 0; it < 160; it++)
    for (let i = 0; i < nv; i++) {
      const v = it % 2 ? nv - 1 - i : i;
      if (dudoso[v] < 0.01) continue;
      let a = 0, n2 = 0;
      for (let e = ini[v]; e < ini[v + 1]; e++) if (oreja[vec[e]] <= 0.55) {
        a += relleno[vec[e]];
        n2++;
      }
      if (n2) relleno[v] = (1 - dudoso[v]) * hay[v] + dudoso[v] * (a / n2);
    }
  // (y por debajo de media oreja, solo hasta el nacimiento: si no, queda un mechón suelto detrás del lóbulo)
  const hasta = (v: number): number => Math.max(suave(0.02, 0.4, cuero[v]), suave(0.17, 0.28, b.canon[v * 3 + 1]));
  relleno = relleno.map((x, v) => (dudoso[v] > 0.01 ? x * (1 - dudoso[v] * (1 - suave(0.004, 0.035, aLaOreja[v]) * hasta(v))) : x));
  hay = relleno;
  // por detrás, donde no se ha visto, el nacimiento es una franja y no una raya
  let blando = hay;
  for (let it = 0; it < 14; it++)
    blando = blando.map((x, v) => {
      let s = 0;
      for (let e = ini[v]; e < ini[v + 1]; e++) s += blando[vec[e]];
      return 0.4 * x + (0.6 * s) / Math.max(1, ini[v + 1] - ini[v]);
    });
  hay = hay.map((x, v) => {
    const k = (1 - suave(0.02, 0.25, visto[v])) * suave(0.45, 0.1, b.canon[v * 3 + 1]) * (1 - suave(0.02, 0.3, oreja[v]));
    return x + (blando[v] - x) * k;
  });
  // cerca del nacimiento, por detrás, el pelo se acorta poco a poco (nadie lo lleva cortado a cuchillo): a qué distancia está el borde
  const semillas: number[] = [];
  for (let v = 0; v < nv; v++) if (hay[v] < 0.35) semillas.push(v);
  const lejos = lejosDe(pos, ini, vec, semillas, 0.5);
  const alto = bulto.map((x, v) => {
    const detras = (1 - suave(0.02, 0.25, visto[v])) * suave(0.45, 0.1, b.canon[v * 3 + 1]);
    return x * suave(0.3, 0.75, hay[v]) * (1 - detras * 0.92 * (1 - suave(0.02, 0.42, lejos[v])));
  });
  return { hay, alto, tope, punta };
}

/**
 * Lo que el pelo suelto tapa de la piel en cada foto (por foto y por vértice de la base, 0–1): un mechón por la mejilla o una coleta sobre el hombro no
 * son ni el color ni el relieve de lo que hay debajo.
 */
export function bajoElPelo(b: Base, pos: ArrayLike<number>, camaras: Camara[], mapas: Mapa[], hay: ArrayLike<number>): Float32Array[] {
  const nv = b.nv, { ini, vec } = vecindad(nv, b.idx), { barba } = b.partes;
  const nacen: number[] = [];
  for (let v = 0; v < nv; v++) if (hay[v] > 0.3) nacen.push(v);
  const lejos = lejosDe(pos, ini, vec, nacen, 0.2);
  return mapas.flatMap((m, i) => {
    if (i && mapas[i - 1].foto === m.foto) return [];
    const c = camaraDe(m, camaras[m.foto]), r = pintar(c, pos, b.idx), ve = seVen(r, 0.03), L = m.lado, s = new Float32Array(nv);
    let enBarbilla = 0, n = 0;
    for (let v = 0; v < nv; v++) {
      if (ve[v] < 0.5) continue;
      const x = Math.round(r.uv[v * 3]), y = Math.round(r.uv[v * 3 + 1]);
      if (x < 4 || y < 4 || x >= L - 4 || y >= L - 4) continue;
      const o = y * L + x;
      s[v] = suave(0.25, 0.6, Math.max(m.pelo.m[o], m.pelo.m[o - 4], m.pelo.m[o + 4], m.pelo.m[o - 4 * L], m.pelo.m[o + 4 * L]) / 255) * suave(0.04, 0.1, lejos[v]);
      if (barba[v] > 0.5 && Math.abs(pos[v * 3]) < 0.1) {
        enBarbilla += m.pelo.m[o] / 255;
        n++;
      }
    }
    // a quien lleva barba se la cuenta como pelo: esa es suya y se queda
    if (n && enBarbilla / n > 0.35) for (let v = 0; v < nv; v++) s[v] *= 1 - barba[v];
    return [s];
  });
}
