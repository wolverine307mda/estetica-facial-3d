import { ZONAS_IDS } from '../zonas-ids';
import { zonaDe } from '../zonas-malla';
import { mover, semejanza } from './algebra';
import { leerBase, type Base } from './base';
import { angulos, centro, deVector, producto, proyectar, recortar, type Camara } from './camara';
import { trozos } from './camino';
import { Cercano, leerEn } from './cercano';
import { luzAlrededor } from './cielo';
import { ajustarForma, malla, puntosDe, PUNTOS } from './forma';
import { cholesky, Normales } from './lineal';
import { prepararMapas } from './mapas';
import { bordeIris } from './ojos';
import { ponerOrejas } from './orejas';
import { ABAJO, afinarParpados, ARRIBA, cantos, COMISURAS } from './parpados';
import { hornear, patilla, vecindad, type Pixeles } from './piel';
import { interpolar, normales, pintar, seVen } from './raster';
import { recortarFoto, sumar } from './red';
import { afinar, espejar, sinEncoger, subdividir } from './subdividir';
import { loAproximado } from './tipos';

/** la cabeza de verdad, la que se sirve con la web (las pruebas corren en Node; la web no lleva sus tipos) */
let cabeza: Promise<Base> | null = null;
const laBase = (): Promise<Base> =>
  (cabeza ??= (async () => {
    const fs = (await import(/* @vite-ignore */ 'node:' + 'fs')) as { readFileSync(f: string): Uint8Array };
    const f = fs.readFileSync('public/figuras/busto-v1.bin');
    return leerBase(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer);
  })());

/** una foto de `lado` píxeles con la cabeza girada esos grados (+ = mira hacia su izquierda), a un brazo de distancia */
function camaraA(giro: number, lado = 400, cabeceo = 0): Camara {
  const g = Math.PI / 180;
  const R = producto([1, 0, 0, 0, -1, 0, 0, 0, -1], producto(deVector([-cabeceo * g, 0, 0]), deVector([0, giro * g, 0])));
  return { R, t: [0, 0.1, 3.2], f: 1.5 * lado, u0: (lado - 1) / 2, v0: (lado - 1) / 2, ancho: lado, alto: lado };
}

describe('la cabeza base', () => {
  it('trae la malla entera, con su espejo y los puntos de MediaPipe sobre la piel', async () => {
    const b = await laBase();
    expect(b.nv).toBe(12466);
    expect(Math.max(...Array.from({ length: 1000 }, (_, i) => b.idx[i * 70]))).toBeLessThan(b.nv);
    let ida = 0, lejos = 0;
    for (let v = 0; v < b.nv; v++) {
      const u = b.espejo[v];
      if (b.espejo[u] === v) ida++;
      lejos = Math.max(lejos, Math.abs(b.media[u * 3] + b.media[v * 3]), Math.abs(b.media[u * 3 + 1] - b.media[v * 3 + 1]));
    }
    expect(ida).toBe(b.nv);
    expect(lejos).toBeLessThan(0.02);
    for (let i = 0; i < PUNTOS; i++) expect(b.puntosB[i * 3] + b.puntosB[i * 3 + 1] + b.puntosB[i * 3 + 2]).toBeCloseTo(1, 3);
  });

  it('cada vértice sabe su sitio en la porcelana: están todas las zonas', async () => {
    const b = await laBase();
    const hay = new Set<string | null>();
    for (let v = 0; v < b.nv; v++) hay.add(zonaDe(b.canon[v * 3], b.canon[v * 3 + 1], b.canon[v * 3 + 2], b.canonN[v * 3], b.canonN[v * 3 + 1], b.canonN[v * 3 + 2]));
    expect(ZONAS_IDS.filter((z) => !hay.has(z))).toEqual([]);
  });
});

describe('la cámara', () => {
  it('girada hacia su izquierda se le ve el lado derecho, y con la barbilla arriba, desde abajo', () => {
    const c = camaraA(40);
    expect(angulos(c).giro).toBeCloseTo(40, 3);
    expect(centro(c)[0]).toBeLessThan(0); // +X es su izquierda
    expect(angulos({ ...camaraA(0, 400, 25), t: [0, 0, 3] }).cabeceo).toBeCloseTo(25, 3);
  });

  it('un recorte ampliado de la foto enseña lo mismo en su sitio', () => {
    const c = camaraA(-20), r = recortar(c, 50, 80, 200, 200, 2);
    const [u, v] = proyectar(c, 0.1, 0.2, 0.4), [x, y] = proyectar(r, 0.1, 0.2, 0.4);
    expect(x).toBeCloseTo((u - 50 + 0.5) * 2 - 0.5, 6);
    expect(y).toBeCloseTo((v - 80 + 0.5) * 2 - 0.5, 6);
  });

  it('de lado se ven la oreja de ese lado y la nariz, pero no la otra oreja', async () => {
    const b = await laBase();
    const ve = seVen(pintar(camaraA(60), b.media, b.idx));
    const media = (si: (v: number) => boolean): number => {
      let s = 0, n = 0;
      for (let v = 0; v < b.nv; v++) if (si(v)) { s += ve[v]; n++; }
      return s / n;
    };
    expect(media((v) => b.partes.oreja[v] > 0.8 && b.media[v * 3] < 0)).toBeGreaterThan(0.4);
    expect(media((v) => b.partes.oreja[v] > 0.8 && b.media[v * 3] > 0)).toBeLessThan(0.02);
  });
});

describe('la forma', () => {
  it('con los puntos de tres fotos se recuperan la cara y hacia dónde mira cada una', async () => {
    const b = await laBase();
    // una cara distinta de la media: bastante en unos modos, poco en otros
    const suyos = new Float64Array(b.nm);
    for (let m = 0; m < 24; m++) suyos[m] = 1.2 * Math.sin(m * 2.3 + 1);
    const cara = malla(b, suyos), P = puntosDe(b, cara);
    const giros = [0, 42, -38];
    const vistas = giros.map((g) => {
      const c = camaraA(g);
      const uv = new Float64Array(PUNTOS * 2), z = new Float64Array(PUNTOS);
      for (let i = 0; i < PUNTOS; i++) {
        const [u, v, d] = proyectar(c, P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
        uv[i * 2] = u;
        uv[i * 2 + 1] = v;
        z[i] = ((d - 3) * c.f) / 3.2;
      }
      return { uv, z, ancho: c.ancho, alto: c.alto };
    });
    const F = ajustarForma(b, vistas);
    F.camaras.forEach((c, k) => expect(Math.abs(angulos(c).giro - giros[k])).toBeLessThan(3));
    // la misma cara, salvo dónde esté y lo grande que se vea
    const Q = puntosDe(b, malla(b, F.coefs)), S = semejanza(Q, P);
    let e = 0, antes = 0;
    const M = puntosDe(b, b.media), S0 = semejanza(M, P);
    for (let i = 0; i < PUNTOS; i++) {
      const a = mover(S, Q[i * 3], Q[i * 3 + 1], Q[i * 3 + 2]), m = mover(S0, M[i * 3], M[i * 3 + 1], M[i * 3 + 2]);
      e += Math.hypot(a[0] - P[i * 3], a[1] - P[i * 3 + 1], a[2] - P[i * 3 + 2]) / PUNTOS;
      antes += Math.hypot(m[0] - P[i * 3], m[1] - P[i * 3 + 1], m[2] - P[i * 3 + 2]) / PUNTOS;
    }
    expect(e).toBeLessThan(0.006); // ≈ 1 mm
    expect(e).toBeLessThan(antes / 5);
  });
});

describe('las orejas y la nariz sin el relieve de la red', () => {
  /** una «foto» de la cabeza media, con la luz yéndose hacia un lado, y la misma cabeza con las orejas 7 mm atrás y 4 arriba y la nariz 3 mm abajo */
  const escena = async (conPelo: number, giro = 48) => {
    const b = await laBase(), c = camaraA(giro, 512);
    const r = pintar(c, b.media, b.idx), luz = interpolar(r, b.idx, luzAlrededor(b.media, normales(b.media, b.idx), b.idx, 48, 300), 1);
    const n = 512 * 512, data = new Uint8ClampedArray(n * 4), persona = new Uint8Array(n);
    for (let o = 0; o < n; o++) {
      const v = r.tri[o] < 0 ? 70 : 190 * luz[o] * (0.5 + (0.5 * (o % 512)) / 512);
      data.set([v, v * 0.8, v * 0.7, 255], o * 4);
      persona[o] = r.tri[o] < 0 ? 0 : 255;
    }
    const uv = new Float64Array(PUNTOS * 2), z = new Float64Array(PUNTOS);
    const [m] = prepararMapas([{ uv, z, ancho: 512, alto: 512, persona, pelo: new Uint8Array(n).fill(conPelo), ropa: new Uint8Array(n), redes: [{ n: [], lado: 512, caja: { x: 0, y: 0, lado: 512 } }], foto: { data, width: 512, height: 512 } }]);
    const movida = Float32Array.from(b.media);
    for (let v = 0; v < b.nv; v++) {
      movida[v * 3 + 1] += (4 / 193) * b.partes.oreja[v];
      movida[v * 3 + 2] -= (7 / 193) * b.partes.oreja[v];
      if (enLaNariz(b, v)) movida[v * 3 + 1] -= 3 / 193;
    }
    return { b, c, d: ponerOrejas(b, movida, c, m, { ancho: 512, alto: 512 }) };
  };

  const enLaNariz = (b: Base, v: number): boolean => zonaDe(b.canon[v * 3], b.canon[v * 3 + 1], b.canon[v * 3 + 2], b.canonN[v * 3], b.canonN[v * 3 + 1], b.canonN[v * 3 + 2]) === 'nariz';

  it('se encuentran por sus bordes y vuelven a su sitio', async () => {
    const { b, c, d } = await escena(0);
    let n = 0, e = 0;
    for (let v = 0; v < b.nv; v++) {
      if (!d.w[v] || b.partes.oreja[v] <= 0.5) continue;
      const [x, y, z] = proyectar(c, b.media[v * 3], b.media[v * 3 + 1], b.media[v * 3 + 2]);
      e += (Math.hypot(d.x[v] - x, d.y[v] - y) * z * 193) / c.f;
      n++;
    }
    expect(n).toBeGreaterThan(200);
    expect(e / n).toBeLessThan(1.5); // milímetros, y estaban a ocho
  });

  it('de frente, la base de la nariz también', async () => {
    const { b, c, d } = await escena(0, 0);
    let n = 0, e = 0;
    for (let v = 0; v < b.nv; v++) {
      if (!d.w[v] || !enLaNariz(b, v)) continue;
      const [, y, z] = proyectar(c, b.media[v * 3], b.media[v * 3 + 1], b.media[v * 3 + 2]);
      e += (Math.abs(d.y[v] - y) * z * 193) / c.f;
      n++;
    }
    expect(n).toBeGreaterThan(100);
    expect(e / n).toBeLessThan(1); // milímetros, y estaba a tres
  });

  it('con el pelo por encima no se buscan: lo que casa es un mechón', async () => {
    const { b, d } = await escena(255);
    expect(d.w.some((x, v) => x > 0 && b.partes.oreja[v] > 0.5)).toBe(false);
  });
});

describe('las cuentas', () => {
  it('mide cada trozo por separado', async () => {
    const b = await laBase(), { ini, vec } = vecindad(b.nv, b.idx);
    const cerca = (p: number): Float32Array => Float32Array.from({ length: b.nv }, (_, v) => Math.hypot(...[0, 1, 2].map((q) => b.media[v * 3 + q] - b.media[p * 3 + q])));
    const [uno, otro] = [b.puntosV[10 * 3], b.puntosV[152 * 3]]; // la frente y la barbilla
    const [d, e] = [cerca(uno), cerca(otro)];
    const { area, pico } = trozos(Float32Array.from(d, (x, v) => (x < 0.12 ? 0.6 : e[v] < 0.05 ? 0.9 : 0)), 0.3, b.idx, b.media, ini, vec);
    expect(pico[uno]).toBeCloseTo(0.6, 5);
    expect(pico[otro]).toBeCloseTo(0.9, 5);
    expect(area[uno] / (Math.PI * 0.12 ** 2)).toBeGreaterThan(0.7);
    expect(area[uno] / (Math.PI * 0.12 ** 2)).toBeLessThan(1.3);
    expect(area[otro]).toBeLessThan(area[uno] / 3);
    expect(area[b.puntosV[1 * 3]]).toBe(0); // la punta de la nariz no es de ninguno
  });

  it('resuelve un sistema y dice que no cuando no tiene solución', () => {
    const N = new Normales(2);
    N.fila([0, 1], [1, 1], 3, 1);
    N.fila([0], [1], 1, 1);
    N.fila([1], [1], 2, 1);
    const x = N.resolver()!;
    expect(x[0]).toBeCloseTo(1, 9);
    expect(x[1]).toBeCloseTo(2, 9);
    expect(cholesky(new Float64Array([1, 2, 2, 1]), new Float64Array(2), 2)).toBeNull();
  });

  it('al subdividir, los puntos de la base se quedan donde estaban y cada punto fino tiene su pareja al otro lado', async () => {
    const b = await laBase();
    const S = subdividir(b.nv, b.cuadros);
    const fino = afinar(S, sinEncoger(S, b.media), 3);
    let m = 0;
    for (let i = 0; i < b.nv * 3; i++) m = Math.max(m, Math.abs(fino[i] - b.media[i]));
    expect(m).toBeLessThan(0.004);
    const e = espejar(S, b.espejo);
    let mal = 0, centro = 0;
    for (let v = 0; v < S.nv; v++) {
      if (e[e[v]] !== v || Math.abs(fino[v * 3] + fino[e[v] * 3]) > 0.02) mal++;
      if (e[v] === v) centro++;
    }
    expect(mal).toBe(0);
    expect(centro).toBeGreaterThan(100); // los de la raya del medio
    expect(centro).toBeLessThan(1000);
  });

  it('encuentra el punto de la malla más cercano y lo lee en otra', async () => {
    const b = await laBase();
    const busca = new Cercano(b.canon, b.idx);
    for (const v of [10, 3000, 9000]) {
      const q = busca.buscar(b.canon[v * 3], b.canon[v * 3 + 1], b.canon[v * 3 + 2])!;
      expect(q.d2).toBeLessThan(1e-8);
      leerEn(q, b.idx, b.media).forEach((x, k) => expect(x).toBeCloseTo(b.media[v * 3 + k], 3));
    }
  });
});

describe('el relieve que manda el servidor, si lo hay', () => {
  it('se recompone: cada punto viaja como lo que cambia respecto al de su izquierda', () => {
    const n = Int8Array.from([10, -5, 120, 12, -5, 127, 0, 0, 127, -90, 3, 60, 90, 3, 60, 90, -120, 10]); // 3 × 2 píxeles
    const d = n.map((x, i) => (i % 9 < 3 ? x : x - n[i - 3])); // (da la vuelta al pasarse de 127, como en el servidor)
    expect(Array.from(sumar(d, 3))).toEqual(Array.from(n));
  });

  it('el recorte que se le manda repite el borde donde se sale de la foto', () => {
    const f: Pixeles = { data: new Uint8ClampedArray(4 * 4 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i >> 2) % 4 < 2 ? 40 : 200)), width: 4, height: 4 };
    const r = recortarFoto(f, { x: -4, y: -4, lado: 12 }, 12);
    expect(r[0]).toBe(40);
    expect(r[(6 * 12 + 4) * 4]).toBe(40);
    expect(r[(6 * 12 + 11) * 4]).toBe(200);
    expect(r[3]).toBe(255);
  });
});

describe('la piel', () => {
  it('lo que solo se ha visto de un lado se copia al otro', async () => {
    const b = await laBase();
    const c = camaraA(55, 300); // se le ve el lado derecho (−X)
    const nor = normales(b.media, b.idx);
    // una piel con una mancha oscura en el pómulo: solo se ve la de ese lado
    const r = pintar(c, b.media, b.idx);
    const foto: Pixeles = { data: new Uint8ClampedArray(300 * 300 * 4).fill(255), width: 300, height: 300 };
    const persona = new Uint8Array(300 * 300), data = foto.data as Uint8ClampedArray;
    const mancha = (v: number): boolean => Math.hypot(Math.abs(b.canon[v * 3]) - 0.27, b.canon[v * 3 + 1] - 0.12, b.canon[v * 3 + 2] - 0.22) < 0.1;
    for (let o = 0; o < 300 * 300; o++) {
      if (r.tri[o] < 0) continue;
      persona[o] = 255;
      const si = mancha(b.idx[r.tri[o] * 3]);
      data.set(si ? [110, 70, 55] : [205, 155, 130], o * 4);
    }
    const P = b.partes;
    const p = hornear(
      { pos: b.media, nor, idx: b.idx, uv: b.uv, idxUv: enTriangulos(b.cuadrosUv), lisa: P.lisa, oreja: P.oreja, cuello: P.cuello, espejo: b.espejo },
      [{ camara: c, foto, persona }], { lado: 256, frente: 0 },
    );
    // el tono medio de la mancha y de lo de alrededor, a cada lado
    const idxUv = enTriangulos(b.cuadrosUv);
    const tono = (lado: 1 | -1, dentro: boolean): number => {
      let s = 0, n = 0;
      for (let i = 0; i < b.idx.length; i++) {
        const v = b.idx[i], x = b.canon[v * 3] * lado;
        const d = Math.hypot(x - 0.27, b.canon[v * 3 + 1] - 0.12, b.canon[v * 3 + 2] - 0.22);
        if (dentro ? d > 0.06 : d < 0.14 || d > 0.2) continue;
        s += p.color[(Math.min(255, Math.floor(b.uv[idxUv[i] * 2 + 1] * 256)) * 256 + Math.min(255, Math.floor(b.uv[idxUv[i] * 2] * 256))) * 4];
        n++;
      }
      return s / n;
    };
    expect(tono(-1, true)).toBeLessThan(tono(-1, false) - 40);
    expect(tono(1, true)).toBeLessThan(tono(1, false) - 40);
    expect(Math.abs(tono(1, true) - tono(-1, true))).toBeLessThan(15);
  });

  it('las patillas van delante de la oreja y a los dos lados', () => {
    expect(patilla(0.36, 0.4, 0.02)).toBeGreaterThan(0.9);
    expect(patilla(-0.36, 0.4, 0.02)).toBeGreaterThan(0.9);
    expect(patilla(0.3, 0.4, 0.25)).toBe(0); // la mejilla
    expect(patilla(0, 0.4, 0.02)).toBe(0);
  });
});

describe('los ojos', () => {
  /** los puntos de un ojo de 60 píxeles de ancho, abierto esos píxeles por el centro */
  function ojo(alto: number): Float64Array {
    const uv = new Float64Array(478 * 2);
    for (const o of [0, 1]) {
      const x0 = 20 + o * 100, pon = (i: number, x: number, y: number): void => void ([uv[i * 2], uv[i * 2 + 1]] = [x0 + (o ? 60 - x : x), 40 + y]);
      pon(COMISURAS[o][0], 0, 0);
      pon(COMISURAS[o][1], 60, 0);
      for (let k = 0; k < 7; k++) {
        const x = ((k + 1) * 60) / 8, y = (alto / 2) * Math.sin((Math.PI * x) / 60);
        pon(ARRIBA[o][k], x, -y);
        pon(ABAJO[o][k], x, y);
      }
    }
    return uv;
  }

  it('un ojo cerrado se cierra del todo, y uno abierto solo baja un poco el párpado de abajo', () => {
    const c = afinarParpados(ojo(3));
    const a = afinarParpados(ojo(20));
    for (const o of [0, 1]) for (let k = 0; k < 7; k++) {
      expect(c[ABAJO[o][k] * 2 + 1] - c[ARRIBA[o][k] * 2 + 1]).toBeCloseTo(0, 6);
      expect(a[ARRIBA[o][k] * 2 + 1]).toBe(ojo(20)[ARRIBA[o][k] * 2 + 1]);
      expect(a[ABAJO[o][k] * 2 + 1] - ojo(20)[ABAJO[o][k] * 2 + 1]).toBeCloseTo(1.8, 6);
    }
  });

  it('el canto de los cuatro párpados va entero, no solo los siete puntos de cada línea', async () => {
    const b = await laBase();
    const todos = cantos(b);
    for (const arriba of [true, false]) for (const lado of [1, -1]) {
      const c = todos.filter((x) => x.arriba === arriba && Math.sign(b.media[x.v * 3]) === lado).sort((x, y) => x.donde - y.donde);
      expect(c.length).toBeGreaterThan(14);
      for (let i = 1; i < c.length; i++) expect(c[i].donde - c[i - 1].donde).toBeLessThan(0.15);
      for (const x of c) expect(x.partes.reduce((p, q) => p + q)).toBeCloseTo(1, 6);
    }
  });

  it('el iris se mide en la foto: los puntos de MediaPipe lo dan grande', () => {
    const uv = ojo(26), W = 200, H = 80, data = new Uint8ClampedArray(W * H * 4).fill(255);
    const centros = [[50, 40], [150, 40]];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const gris = 200 - 150 * Math.max(...centros.map(([u, v]) => Math.max(0, Math.min(1, 12.5 - Math.hypot(x - u, y - v)))));
      data.set([gris, gris, gris], (y * W + x) * 4);
    }
    centros.forEach(([u, v], o) => [[0, 0], [13.5, 0], [0, -13.5], [-13.5, 0], [0, 13.5]].forEach(([du, dv], i) => uv.set([u + du, v + dv], (468 + o * 5 + i) * 2)));
    for (const k of [0, 1] as const) {
      const r = bordeIris({ camara: camaraA(0), uv, foto: { data, width: W, height: H } }, k);
      expect(Math.abs(r.r - 12)).toBeLessThan(0.5);
      expect(r.u).toBeCloseTo(centros[1 - k][0], 0);
    }
  });
});

describe('lo que se le dice a quien sube pocas fotos', () => {
  it('qué lado falta, y nada si están los dos', () => {
    expect(loAproximado({ giros: [-40, 2, 38] })).toBe('');
    expect(loAproximado({ giros: [1] })).toContain('Sin fotos de los lados');
    expect(loAproximado({ giros: [0, 50] })).toContain('lado izquierdo'); // girada hacia su izquierda se le ve el derecho
    expect(loAproximado({ giros: [0, -50] })).toContain('lado derecho');
    expect(loAproximado({ giros: [-40, 2, 38], relieve: false })).toContain('El servidor del relieve no ha contestado');
    expect(loAproximado({ giros: [-40, 2, 38], relieve: true })).toBe('');
  });
});

/** los cuadros partidos en dos triángulos, igual que los de la piel */
function enTriangulos(q: ArrayLike<number>): Uint32Array {
  const t = new Uint32Array((q.length / 4) * 6);
  for (let i = 0, o = 0; i < q.length; i += 4) for (const k of [0, 1, 2, 0, 2, 3]) t[o++] = q[i + k];
  return t;
}
