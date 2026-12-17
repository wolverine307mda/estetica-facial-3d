// Prepara public/figuras/busto-v1.bin: la cabeza base de «Estética facial» (busto/base.ts) a partir de GNM Head 3.0 de Google (Apache 2.0).
//
//   node herramientas/correr.mjs hacer-busto.ts <gnm_head.npz> <head_dense_468.txt> [salida]
//
// gnm_head.npz: huggingface.co/google/gnm-v3 (v3_0). head_dense_468.txt: en qué sitio de GNM cae cada punto de MediaPipe (gist de pundirmr).
// Qué hace: se queda con la piel (sin dientes, lengua ni globos), la coloca en el marco de la porcelana, la amolda a ella para saber a qué punto
// de la porcelana corresponde cada vértice (así valen las zonas y el plan), se queda con los modos que mueven algo y lo guarda todo en pequeño.
import fs from 'node:fs';
import path from 'node:path';
import { abrirNpz } from './npz.mjs';
import { mover, semejanza } from '../src/app/figuras/estetica/busto/algebra';
import { ANCLAS_CABEZA } from './anclas-cabeza';
import { Cercano, leerEn } from '../src/app/figuras/estetica/busto/cercano';
import { Cuadrados } from '../src/app/figuras/estetica/busto/lineal';
import { normales } from '../src/app/figuras/estetica/busto/raster';
import { PUNTOS, zonaDe } from '../src/app/figuras/estetica/zonas-malla';
import { ZONAS_IDS } from '../src/app/figuras/estetica/zonas-ids';

const MODOS = { identidad: 100, ojo: 12, boca: 26 };

/** la porcelana: posiciones, normales y triángulos del glTF binario (sin comprimir) */
function porcelana(ruta: string): { pos: Float32Array; nor: Float32Array; idx: Uint32Array } {
  const b = fs.readFileSync(ruta);
  const n = b.readUInt32LE(12);
  const j = JSON.parse(b.toString('utf8', 20, 20 + n));
  const datos = 20 + n + 8;
  const lee = (a: number): Float32Array => {
    const ac = j.accessors[a], bv = j.bufferViews[ac.bufferView];
    const paso = bv.byteStride ?? 12, s = new Float32Array(ac.count * 3);
    for (let i = 0; i < ac.count; i++) for (let k = 0; k < 3; k++) s[i * 3 + k] = b.readFloatLE(datos + (bv.byteOffset ?? 0) + (ac.byteOffset ?? 0) + i * paso + k * 4);
    return s;
  };
  const p = j.meshes[0].primitives[0];
  const ai = j.accessors[p.indices], bi = j.bufferViews[ai.bufferView];
  const idx = Uint32Array.from({ length: ai.count }, (_, i) => b.readUInt16LE(datos + (bi.byteOffset ?? 0) + (ai.byteOffset ?? 0) + i * 2));
  return { pos: lee(p.attributes.POSITION), nor: lee(p.attributes.NORMAL), idx };
}

export default function (args: string[], { raiz }: { raiz: string }): void {
  const [npz, puntos, salida = path.join(raiz, 'public/figuras/busto-v1.bin')] = args;
  const z = abrirNpz(npz);
  const T = z.leer('template_vertex_positions').datos as Float32Array;
  const NV = T.length / 3;
  const nombres = z.leer('vertex_group_names').datos as string[];
  const grupos = z.leer('vertex_groups').datos as Float32Array;
  const grupo = (g: string): ((v: number) => number) => {
    const o = nombres.indexOf(g) * NV;
    if (o < 0) throw new Error(`No hay grupo ${g}`);
    return (v) => grupos[o + v];
  };
  // —— solo la piel ——
  const piel = grupo('skin');
  const nuevo = new Int32Array(NV).fill(-1);
  const viejo: number[] = [];
  for (let v = 0; v < NV; v++) if (piel(v) > 0.5) {
    nuevo[v] = viejo.length;
    viejo.push(v);
  }
  const nv = viejo.length;
  const Q = z.leer('quads').datos as Int32Array, QU = z.leer('quad_uvs').datos as Float32Array;
  const cuadros: number[] = [], uv: number[] = [], cuadrosUv: number[] = [];
  const uvs = new Map<string, number>();
  for (let q = 0; q < Q.length / 4; q++) {
    if ([0, 1, 2, 3].some((k) => nuevo[Q[q * 4 + k]] < 0)) continue;
    for (let k = 0; k < 4; k++) {
      const v = nuevo[Q[q * 4 + k]];
      cuadros.push(v);
      const a = Math.round(QU[(q * 4 + k) * 2] * 65535), b = Math.round((1 - QU[(q * 4 + k) * 2 + 1]) * 65535);
      const clave = `${v} ${a} ${b}`;
      let i = uvs.get(clave);
      if (i === undefined) {
        uvs.set(clave, (i = uv.length / 2));
        uv.push(a, b);
      }
      cuadrosUv.push(i);
    }
  }
  console.log(`piel: ${nv} vértices, ${cuadros.length / 4} cuadros, ${uv.length / 2} esquinas en la imagen`);
  const idx = new Uint32Array((cuadros.length / 4) * 6);
  for (let c = 0; c < cuadros.length / 4; c++) idx.set([cuadros[c * 4], cuadros[c * 4 + 1], cuadros[c * 4 + 2], cuadros[c * 4], cuadros[c * 4 + 2], cuadros[c * 4 + 3]], c * 6);

  // —— los puntos de MediaPipe ——
  const filas = fs.readFileSync(puntos, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/\s+/).map(Number));
  if (filas.length < 468) throw new Error(`La tabla de puntos trae ${filas.length}`);
  const puntosV: number[] = [], puntosB: number[] = [];
  for (const f of filas.slice(0, 468)) for (let k = 0; k < 3; k++) {
    const v = nuevo[f[k * 2]];
    if (v < 0) throw new Error('Un punto cae fuera de la piel');
    puntosV.push(v);
    puntosB.push(f[k * 2 + 1]);
  }
  const crudo = new Float64Array(nv * 3);
  for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) crudo[i * 3 + k] = T[viejo[i] * 3 + k];
  const enPuntos = (p: ArrayLike<number>): Float64Array => {
    const s = new Float64Array(468 * 3);
    for (let i = 0; i < 468; i++) for (let q = 0; q < 3; q++) for (let k = 0; k < 3; k++) s[i * 3 + k] += puntosB[i * 3 + q] * p[puntosV[i * 3 + q] * 3 + k];
    return s;
  };
  // —— al marco de la porcelana: giro, escala y sitio con los que mejor casan los puntos de la cara ——
  const contorno = new Set([251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21]);
  const peso = Float64Array.from({ length: 468 }, (_, i) => (contorno.has(i) ? 0 : 1));
  const sem = semejanza(enPuntos(crudo), Float64Array.from(ANCLAS_CABEZA.anclas), peso);
  const R = sem.R;
  console.log(`escala ${sem.s.toFixed(4)} (1 unidad = ${(1000 / sem.s).toFixed(1)} mm)`);
  const lleva = (p: ArrayLike<number>): Float64Array => {
    const s = new Float64Array(p.length);
    for (let i = 0; i < p.length; i += 3) s.set(mover(sem, p[i], p[i + 1], p[i + 2]), i);
    return s;
  };
  // los modos solo giran y cambian de tamaño
  const gira = (B: Float32Array, o: number, s: Float32Array, d: number, n: (i: number) => number, cuantos: number): void => {
    for (let i = 0; i < cuantos; i++) {
      const v = o + n(i) * 3, x = B[v], y = B[v + 1], w = B[v + 2];
      for (let k = 0; k < 3; k++) s[d + i * 3 + k] = sem.s * (R[k * 3] * x + R[k * 3 + 1] * y + R[k * 3 + 2] * w);
    }
  };
  const media = lleva(crudo);

  // —— los modos: los primeros de identidad y unos pocos de gesto (ojos y boca: nadie posa con la cara exactamente neutra) ——
  const BI = z.leer('vertex_identity_basis').datos as Float32Array, BE = z.leer('expression_basis').datos as Float32Array;
  const lista: { B: Float32Array; m: number; coste: number }[] = [];
  for (let m = 0; m < MODOS.identidad; m++) lista.push({ B: BI, m, coste: 1 });
  for (let m = 0; m < MODOS.ojo; m++) lista.push({ B: BE, m, coste: 2 }, { B: BE, m: 100 + m, coste: 2 });
  for (let m = 0; m < MODOS.boca; m++) lista.push({ B: BE, m: 200 + m, coste: 2 });
  const nm = lista.length;
  const modos = new Int8Array(nm * nv * 3), escalas = new Float32Array(nm);
  const uno = new Float32Array(nv * 3);
  lista.forEach(({ B, m }, j) => {
    gira(B, m * NV * 3, uno, 0, (i) => viejo[i], nv);
    let mx = 0;
    for (const x of uno) mx = Math.max(mx, Math.abs(x));
    escalas[j] = mx / 127;
    for (let i = 0; i < nv * 3; i++) modos[j * nv * 3 + i] = Math.round(uno[i] / escalas[j]);
  });

  // —— los ojos: una esfera para lo blanco, el radio del iris y cómo se mueve el centro con cada modo ——
  const ojos = ['left_eye', 'right_eye'].map((lado) => {
    const de = grupo(lado), bl = grupo('scleras'), ir = grupo('irises');
    const vs: number[] = [], vi: number[] = [];
    for (let v = 0; v < NV; v++) if (de(v) > 0.5) {
      if (bl(v) > 0.5) vs.push(v);
      if (ir(v) > 0.5) vi.push(v);
    }
    const p = lleva(Float64Array.from(vs.flatMap((v) => [T[v * 3], T[v * 3 + 1], T[v * 3 + 2]])));
    // esfera por mínimos cuadrados: |x|² = 2 c·x + (r² − |c|²)
    const A = new Float64Array(16), b = new Float64Array(4);
    for (let i = 0; i < p.length; i += 3) {
      const f = [2 * p[i], 2 * p[i + 1], 2 * p[i + 2], 1], d = p[i] ** 2 + p[i + 1] ** 2 + p[i + 2] ** 2;
      for (let x = 0; x < 4; x++) {
        b[x] += f[x] * d;
        for (let y = 0; y < 4; y++) A[x * 4 + y] += f[x] * f[y];
      }
    }
    for (let c = 0; c < 4; c++) {
      let g = c;
      for (let f = c; f < 4; f++) if (Math.abs(A[f * 4 + c]) > Math.abs(A[g * 4 + c])) g = f;
      for (let k = 0; k < 4; k++) [A[c * 4 + k], A[g * 4 + k]] = [A[g * 4 + k], A[c * 4 + k]];
      [b[c], b[g]] = [b[g], b[c]];
      for (let f = 0; f < 4; f++) if (f !== c) {
        const w = A[f * 4 + c] / A[c * 4 + c];
        for (let k = 0; k < 4; k++) A[f * 4 + k] -= w * A[c * 4 + k];
        b[f] -= w * b[c];
      }
    }
    const centro = [0, 1, 2].map((k) => b[k] / A[k * 5]);
    const radio = Math.sqrt(b[3] / A[15] + centro[0] ** 2 + centro[1] ** 2 + centro[2] ** 2);
    const pi = lleva(Float64Array.from(vi.flatMap((v) => [T[v * 3], T[v * 3 + 1], T[v * 3 + 2]])));
    let iris = 0;
    const ci = [0, 1, 2].map((k) => Array.from({ length: pi.length / 3 }, (_, i) => pi[i * 3 + k]).reduce((x, y) => x + y, 0) / (pi.length / 3));
    for (let i = 0; i < pi.length; i += 3) iris = Math.max(iris, Math.hypot(pi[i] - ci[0], pi[i + 1] - ci[1]));
    const mm = new Float32Array(nm * 3), t = new Float32Array(vs.length * 3);
    lista.forEach(({ B, m }, j) => {
      gira(B, m * NV * 3, t, 0, (i) => vs[i], vs.length);
      for (let i = 0; i < t.length; i++) mm[j * 3 + (i % 3)] += t[i] / vs.length;
    });
    console.log(`${lado}: centro ${centro.map((x) => x.toFixed(4))} radio ${radio.toFixed(4)} iris ${iris.toFixed(4)}`);
    return { centro, radio, iris, modos: mm };
  });

  // —— a qué punto de la porcelana corresponde cada vértice ——
  const po = porcelana(path.join(raiz, 'public/figuras/cabeza-v1.bin'));
  const { canon, canonN } = amoldar(media, idx, enPuntos, puntosV, puntosB, po, grupo('ears'), viejo, grupo('mouth_sock'), grupo('eye_sockets'));

  // —— las partes ——
  const zonas = Array.from({ length: nv }, (_, v) => zonaDe(canon[v * 3], canon[v * 3 + 1], canon[v * 3 + 2], canonN[v * 3], canonN[v * 3 + 1], canonN[v * 3 + 2]));
  const cuenta: Record<string, number> = {};
  for (const s of zonas) cuenta[s ?? 'ninguna'] = (cuenta[s ?? 'ninguna'] ?? 0) + 1;
  console.log('vértices por zona', ZONAS_IDS.map((s) => `${s} ${cuenta[s] ?? 0}`).join(' · '), '· ninguna', cuenta['ninguna'] ?? 0);
  const deZona = (...q: string[]) => (v: number): number => (zonas[v] && q.includes(zonas[v]!) ? 1 : 0);
  const de = (...q: string[]) => {
    const f = q.map(grupo);
    return (v: number): number => Math.max(...f.map((g) => g(viejo[v])));
  };
  const boca = de('mouth_sock'), cuencas = de('eye_sockets');
  const vec: Set<number>[] = Array.from({ length: nv }, () => new Set());
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
    vec[idx[t + e]].add(idx[t + ((e + 1) % 3)]);
    vec[idx[t + e]].add(idx[t + ((e + 2) % 3)]);
  }
  const crece = (f: (v: number) => number, n: number): ((v: number) => number) => {
    let a = Float32Array.from({ length: nv }, (_, v) => f(v));
    for (let i = 0; i < n; i++) a = a.map((x, v) => Math.max(x, ...[...vec[v]].map((w) => a[w])));
    return (v) => a[v];
  };
  const suave = (f: (v: number) => number, n: number): Float32Array => {
    let a = Float32Array.from({ length: nv }, (_, v) => f(v));
    for (let i = 0; i < n; i++) a = a.map((x, v) => 0.5 * x + (0.5 * [...vec[v]].reduce((s, w) => s + a[w], 0)) / Math.max(1, vec[v].size));
    return a;
  };
  const cy = (v: number): number => canon[v * 3 + 1];
  const partes: Record<string, Float32Array> = {
    cuero: suave(deZona('cuero-cabelludo'), 2),
    // donde puede haber barba: mandíbula, mentón, bigote, la parte baja de la mejilla, papada y lo alto del cuello
    barba: suave((v) => (deZona('menton', 'mandibula', 'peribucal', 'marioneta', 'maseteros', 'papada')(v) || (deZona('mejillas', 'surcos')(v) && cy(v) < 0.12) || (deZona('cuello')(v) && cy(v) > -0.5 && canon[v * 3 + 2] > -0.05) ? 1 : 0), 3),
    oreja: suave(de('ears'), 1),
    labios: suave(de('upper_lip', 'lower_lip'), 1),
    borde: suave(crece(cuencas, 1), 1),
    boca: suave(boca, 0),
    cuencas: suave(cuencas, 0),
    cuello: suave((v) => (deZona('cuello', 'papada')(v) || (!zonas[v] && cy(v) < -0.2) ? 1 : 0), 2),
    hombros: suave((v) => (media[v * 3 + 1] < -0.62 ? 1 : 0), 3),
    lisa: suave((v) => (deZona('frente', 'pomulos', 'entrecejo', 'sienes', 'nariz', 'ojeras')(v) || (deZona('mejillas')(v) && cy(v) > 0.1) ? 1 : 0), 1),
    ceja: suave(deZona('cejas'), 1),
  };

  // —— el archivo ——
  const espejo0 = z.leer('mirror_indices').datos as Int32Array;
  const PASO = 5e-5;
  const i16 = (a: ArrayLike<number>): Int16Array => Int16Array.from({ length: a.length }, (_, i) => Math.round(a[i] / PASO));
  const ojosM = new Float32Array(nm * 6);
  ojos.forEach((o, k) => ojosM.set(o.modos, k * nm * 3));
  const nombresP = Object.keys(partes);
  const P8 = new Uint8Array(nombresP.length * nv);
  nombresP.forEach((p, i) => partes[p].forEach((x, v) => (P8[i * nv + v] = Math.round(255 * Math.max(0, Math.min(1, x))))));
  const s: Record<string, [string, ArrayBufferView]> = {
    media: ['i16', i16(media)], canon: ['i16', i16(canon)], canonN: ['i8', Int8Array.from(canonN, (x) => Math.round(x * 127))],
    modos: ['i8', modos], escalas: ['f32', escalas], costes: ['f32', Float32Array.from(lista, (l) => l.coste)],
    cuadros: ['u16', Uint16Array.from(cuadros)], uv: ['u16', Uint16Array.from(uv)], cuadrosUv: ['u16', Uint16Array.from(cuadrosUv)],
    puntosV: ['u16', Uint16Array.from(puntosV)], puntosB: ['f32', Float32Array.from(puntosB)], triPuntos: ['u16', Uint16Array.from(ANCLAS_CABEZA.triangulos)],
    partes: ['u8', P8], ojos: ['f32', ojosM], espejo: ['u16', Uint16Array.from({ length: nv }, (_, v) => nuevo[espejo0[viejo[v]]])],
  };
  const cab = { meta: { nv, nm, nIdentidad: MODOS.identidad, paso: PASO, partes: nombresP, mm: 1000 / sem.s, ojos: ojos.map(({ centro, radio, iris }) => ({ centro, radio, iris })), origen: 'GNM Head 3.0 (Google, Apache 2.0)' }, s: [] as unknown[] };
  let o = 0;
  const trozos: Buffer[] = [];
  for (const [n, [t, d]] of Object.entries(s)) {
    const b = Buffer.from(d.buffer, d.byteOffset, d.byteLength);
    cab.s.push({ n, t, o, l: d.byteLength / (d as Uint8Array).BYTES_PER_ELEMENT });
    const r = Buffer.alloc((4 - (b.length % 4)) % 4);
    trozos.push(b, r);
    o += b.length + r.length;
  }
  let j = JSON.stringify(cab);
  while (Buffer.byteLength(j) % 4) j += ' ';
  const jb = Buffer.from(j), c8 = Buffer.alloc(8);
  c8.writeUInt32LE(0x3142505a, 0);
  c8.writeUInt32LE(jb.length, 4);
  fs.writeFileSync(salida, Buffer.concat([c8, jb, ...trozos]));
  console.log(`${salida}: ${(fs.statSync(salida).size / 1e6).toFixed(2)} MB, ${nm} modos`);
}

/**
 * Lleva la cabeza media de GNM a la piel de la porcelana sin arrugarla: primero lo grueso (los puntos de la cara y cuatro de cada oreja) y luego
 * cada vértice hacia el punto más cercano que mire hacia el mismo lado, con los vecinos moviéndose casi a la vez; cada vuelta, un poco más suelto.
 */
function amoldar(
  media: Float64Array, idx: Uint32Array, enPuntos: (p: ArrayLike<number>) => Float64Array, puntosV: number[], puntosB: number[],
  po: { pos: Float32Array; nor: Float32Array; idx: Uint32Array }, oreja: (v: number) => number, viejo: number[], boca: (v: number) => number, cuenca: (v: number) => number,
): { canon: Float32Array; canonN: Float32Array } {
  const nv = media.length / 3;
  const busca = new Cercano(po.pos, po.idx);
  const aristas: [number, number][] = [];
  const vistas = new Set<number>();
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = idx[t + e], b = idx[t + ((e + 1) % 3)], k = Math.min(a, b) * nv + Math.max(a, b);
    if (!vistas.has(k)) {
      vistas.add(k);
      aristas.push([a, b]);
    }
  }
  // cuatro puntos de cada oreja: arriba, abajo (lóbulo), atrás y el trago
  const extremos: { v: number; p: number[] }[] = [];
  for (const lado of [1, -1]) {
    const vs = Array.from({ length: nv }, (_, v) => v).filter((v) => oreja(viejo[v]) > 0.5 && media[v * 3] * lado > 0);
    const mas = (f: (v: number) => number): number => vs.reduce((a, b) => (f(b) > f(a) ? b : a));
    const pon = (v: number, p: readonly number[]): void => void extremos.push({ v, p: [p[0] * lado, p[1], p[2]] });
    pon(mas((v) => media[v * 3 + 1]), PUNTOS.orejaArriba);
    pon(mas((v) => -media[v * 3 + 1]), PUNTOS.orejaAbajo);
    pon(mas((v) => -media[v * 3 + 2]), PUNTOS.orejaAtras);
  }
  const L = ANCLAS_CABEZA.anclas;
  let D = new Float64Array(nv * 3);
  const pos = Float64Array.from(media);
  for (let it = 0; it < 24; it++) {
    const k = it / 23;
    const rigido = 60 * Math.pow(0.012, k); // de 60 a 0,7
    const S = new Cuadrados(nv);
    for (const [a, b] of aristas) S.vector([a, b], [1, -1], [0, 0, 0], rigido);
    // los puntos de la cara
    const wl = 3 * (1 - 0.75 * k);
    const P0 = enPuntos(media);
    for (let i = 0; i < 468; i++) S.vector(puntosV.slice(i * 3, i * 3 + 3), puntosB.slice(i * 3, i * 3 + 3), [0, 1, 2].map((q) => L[i * 3 + q] - P0[i * 3 + q]), wl);
    for (const e of extremos) S.vector([e.v], [1], e.p.map((x, q) => x - media[e.v * 3 + q]), 12 * (1 - 0.7 * k));
    if (it >= 5) {
      const N = normales(pos, idx);
      const lejos = 0.14 - 0.09 * k;
      for (let v = 0; v < nv; v++) {
        if (boca(viejo[v]) > 0.5 || cuenca(viejo[v]) > 0.5) continue; // lo de dentro no tiene pareja en la porcelana
        const n = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]];
        const q = busca.buscar(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], (t) => {
          const a = po.idx[t * 3] * 3;
          return po.nor[a] * n[0] + po.nor[a + 1] * n[1] + po.nor[a + 2] * n[2] > 0.55;
        });
        if (!q || q.d2 > lejos * lejos) continue;
        const p = leerEn(q, po.idx, po.pos), m = leerEn(q, po.idx, po.nor);
        const w = 1 - q.d2 / (lejos * lejos);
        // sobre todo, llegar a la superficie; resbalar por ella cuesta poco
        S.escalar([v], m, m[0] * (p[0] - media[v * 3]) + m[1] * (p[1] - media[v * 3 + 1]) + m[2] * (p[2] - media[v * 3 + 2]), 1.0 * w);
        S.vector([v], [1], [0, 1, 2].map((x) => p[x] - media[v * 3 + x]), 0.06 * w);
      }
    }
    D = S.resolver(D, 400, 1e-5) as Float64Array<ArrayBuffer>;
    for (let i = 0; i < pos.length; i++) pos[i] = media[i] + D[i];
  }
  const canon = Float32Array.from(pos), canonN = normales(pos, idx);
  const N = Float32Array.from(canonN);
  let suma = 0, cuantos = 0, peor = 0;
  for (let v = 0; v < nv; v++) {
    if (boca(viejo[v]) > 0.5 || cuenca(viejo[v]) > 0.5) continue;
    const q = busca.buscar(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], (t) => {
      const a = po.idx[t * 3] * 3;
      return po.nor[a] * canonN[v * 3] + po.nor[a + 1] * canonN[v * 3 + 1] + po.nor[a + 2] * canonN[v * 3 + 2] > 0.4;
    });
    if (!q || q.d2 > 0.05 ** 2) continue;
    suma += Math.sqrt(q.d2);
    cuantos++;
    peor = Math.max(peor, q.d2);
    canon.set(leerEn(q, po.idx, po.pos), v * 3);
    const m = leerEn(q, po.idx, po.nor), l = Math.hypot(...m) || 1;
    N.set(m.map((x) => x / l), v * 3);
  }
  console.log(`porcelana: ${cuantos} de ${nv} vértices encima, a ${((180 * suma) / cuantos).toFixed(2)} mm de media antes de pegarlos`);
  return { canon, canonN: N };
}
