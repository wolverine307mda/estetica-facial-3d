import type { Base } from './base';
import type { Camara } from './camara';
import { camaraDe, type Mapa } from './mapas';
import { flujo, leerFlujo, type Capa, type Flujo } from './flujo';
import { ponerOrejas } from './orejas';
import { interpolar, normales, pintar, seVen } from './raster';
import { caja } from './registro';
import { corregirMapa } from './relieve';

// Cuadrar la malla con cada foto punto por punto: se dibuja el relieve de la malla desde la cámara de la foto, se compara con el que ha visto la red y
// sale cuánto tendría que correrse cada vértice en la imagen para caer en su sitio (el ala de la nariz en el ala de la nariz, el lóbulo en el
// lóbulo). Los 468 puntos de MediaPipe tiemblan y no llegan a las orejas; esto son miles de medidas que sí.

/** Adónde debería ir cada vértice en un recorte (píxeles del recorte) y cuánto fiarse (0: no se ve o no hay con qué comparar). */
export interface Destino {
  foto: number;
  x: Float32Array;
  y: Float32Array;
  w: Float32Array;
  flujo?: Flujo;
}

export interface OpcionesCuadrar {
  /** lado del nivel más fino del flujo */
  hasta?: number;
  suave?: number;
}

/**
 * Deja solo lo que cambia deprisa (aletas, párpados, labios, pliegues de la oreja) y quita lo que cambia despacio: que una mejilla esté algo más llena
 * en la foto es cosa de la forma, no de que esté en otro sitio.
 */
export function realzar(a: Capa, radio: number): Capa {
  const { W, H, m } = a;
  const t = new Float32Array(W * H * (m + 1));
  for (let o = 0; o < W * H; o++) {
    const w = a.w[o] * a.d[o * m + m - 1] + 1e-4; // solo lo de dentro de la figura
    for (let c = 0; c < m - 1; c++) t[o * (m + 1) + c] = a.d[o * m + c] * w;
    t[o * (m + 1) + m] = w;
  }
  caja(t, W, H, m + 1, radio, 2);
  const d = new Float32Array(W * H * m);
  for (let o = 0; o < W * H; o++) {
    const q = t[o * (m + 1) + m], si = a.d[o * m + m - 1];
    for (let c = 0; c < m - 1; c++) d[o * m + c] = 1.6 * (a.d[o * m + c] - (si * t[o * (m + 1) + c]) / q);
    d[o * m + m - 1] = si;
  }
  return { W, H, m, d, w: a.w };
}

/** el relieve de la malla en el recorte, en el marco de la cámara, más un cuarto canal: 1 donde hay malla */
export function capaDeMalla(b: Base, c: Camara, pos: ArrayLike<number>, nor: ArrayLike<number>): { capa: Capa; cuello: Float32Array; trama: ReturnType<typeof pintar> } {
  const r = pintar(c, pos, b.idx);
  const N = interpolar(r, b.idx, nor, 3);
  const { R } = c;
  const { cuencas, boca, cuello, hombros, cuero } = b.partes;
  const n = c.ancho * c.alto;
  const d = new Float32Array(n * 4), w = new Float32Array(n), q = new Float32Array(n);
  for (let o = 0; o < n; o++) {
    w[o] = 1;
    const t = r.tri[o];
    if (t < 0) continue;
    const x = N[o * 3], y = N[o * 3 + 1], z = N[o * 3 + 2], l = Math.hypot(x, y, z) || 1;
    d[o * 4] = (R[0] * x + R[1] * y + R[2] * z) / l;
    d[o * 4 + 1] = (R[3] * x + R[4] * y + R[5] * z) / l;
    d[o * 4 + 2] = (R[6] * x + R[7] * y + R[8] * z) / l;
    d[o * 4 + 3] = 1;
    // dentro de los ojos y de la boca no hay con qué comparar
    const i = b.idx[t * 3], j = b.idx[t * 3 + 1], k = b.idx[t * 3 + 2];
    w[o] = 1 - Math.min(1, Math.max(cuencas[i] + cuencas[j] + cuencas[k], boca[i] + boca[j] + boca[k]) / 1.5);
    w[o] *= 1 - 0.8 * Math.min(1, (cuero[i] + cuero[j] + cuero[k]) / 3);
    q[o] = Math.min(1, (cuello[i] + cuello[j] + cuello[k] + hombros[i] + hombros[j] + hombros[k]) / 3);
  }
  return { capa: { W: c.ancho, H: c.alto, m: 4, d, w }, cuello: q, trama: r };
}

/** lo que ve la red en el recorte: su relieve donde hay persona y 0 en el fondo; el pelo y la ropa no dicen nada */
export function capaDeRed(m: Mapa, c: Camara, cuello: ArrayLike<number>): Capa {
  const n = m.lado * m.lado;
  const N = corregirMapa(c, m.todo, m.sesgo).n;
  const d = new Float32Array(n * 4), w = new Float32Array(n);
  for (let o = 0; o < n; o++) {
    const per = Math.max(0, Math.min(1, ((m.persona.m[o] - m.ropa.m[o]) / 255 - 0.3) / 0.4));
    for (let q = 0; q < 3; q++) d[o * 4 + q] = N[o * 3 + q] * per;
    d[o * 4 + 3] = per;
    w[o] = 1 - Math.min(1, m.pelo.m[o] / 255 / 0.35);
    // el cuello se mete por debajo de la ropa: ese borde no es suyo
    if (cuello[o] > 0.1 && per < 0.9) w[o] = 0;
  }
  // fuera de la foto no hay nada
  return { W: m.lado, H: m.lado, m: 4, d, w };
}

export function cuadrar(b: Base, pos: ArrayLike<number>, camaras: Camara[], mapas: Mapa[], fotos: { ancho: number; alto: number }[], op: OpcionesCuadrar = {}): Destino[] {
  const nor = normales(pos, b.idx);
  const { cuencas, boca, cuero, cuello, hombros } = b.partes;
  return mapas.map((m) => {
    // sin relieve, al menos las orejas y la nariz
    if (m.ciego) return ponerOrejas(b, pos, camaras[m.foto], m, fotos[m.foto]);
    const c = camaraDe(m, camaras[m.foto]);
    const { capa: A, cuello: abajo, trama } = capaDeMalla(b, c, pos, nor);
    const B = capaDeRed(m, c, abajo);
    const k = m.caja.lado / m.lado, f = fotos[m.foto];
    for (let y = 0, o = 0; y < m.lado; y++)
      for (let x = 0; x < m.lado; x++, o++) {
        const u = m.caja.x + (x + 0.5) * k, v = m.caja.y + (y + 0.5) * k;
        if (Math.min(u, v, f.ancho - u, f.alto - v) < 3 * k) B.w[o] = A.w[o] = 0;
      }
    const F = flujo(realzar(A, 9), realzar(B, 9), { hasta: op.hasta ?? 256, suave: op.suave });
    const esc = m.lado / F.W;
    const ve = seVen(trama, 0.02);
    const x = new Float32Array(b.nv), y = new Float32Array(b.nv), w = new Float32Array(b.nv);
    const { R } = c;
    for (let v = 0; v < b.nv; v++) {
      const px = trama.uv[v * 3], py = trama.uv[v * 3 + 1];
      x[v] = px;
      y[v] = py;
      if (ve[v] < 0.5 || cuencas[v] > 0.5 || boca[v] > 0.5 || px < 4 || py < 4 || px > m.lado - 5 || py > m.lado - 5) continue;
      const nz = R[6] * nor[v * 3] + R[7] * nor[v * 3 + 1] + R[8] * nor[v * 3 + 2];
      const [du, dv, r] = leerFlujo(F, px, py, esc);
      const o = Math.round(py + dv) * m.lado + Math.round(px + du);
      const vale = (A.w[Math.round(py) * m.lado + Math.round(px)] ?? 0) * (B.w[o] ?? 0);
      x[v] = px + du;
      y[v] = py + dv;
      // de refilón el flujo también vale (ahí están las siluetas), pero menos
      w[v] = vale * m.calidad * Math.max(0.15, Math.min(1, -nz * 2)) * (1 - hombros[v]) * (1 - 0.7 * cuero[v]) * (1 - 0.9 * cuello[v]) / (1 + (r / 0.35) ** 2);
    }
    return { foto: m.foto, x, y, w, flujo: F };
  });
}
