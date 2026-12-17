import type { Base } from './base';
import type { Camara } from './camara';
import { cuadrar, type Destino } from './cuadrar';
import { ajustarForma, malla, SIGMA, type Forma, type Vuelta } from './forma';
import { camaraDe, SESGO, type FotoLista, type Mapa } from './mapas';
import { ponerOrejas } from './orejas';
import { normales, pintar } from './raster';
import { anadirMapa, derivadas, desenfocarMapa, muestrear, type Derivadas } from './registro';
import { corregirMapa, pesoDeVista, sesgoDelMapa } from './relieve';
import { canto } from './silueta';

// Encajar la cabeza en las fotos. Se va de lo seguro a lo fino: primero las cámaras y la forma general con los puntos de la cara; luego, además,
// las siluetas (la nariz de perfil, la mandíbula, la oreja contra el fondo) y el relieve que ve la red, cada vez más nítido; y al final, punto por
// punto, cada rasgo de la malla al mismo rasgo de la foto (cuadrar.ts), que es lo que de verdad da el ancho de la nariz y el sitio de las orejas. Sin
// la red no hay relieve: las orejas se colocan por sus bordes en la foto (orejas.ts).

interface Paso {
  vueltas: number;
  rigidez: number;
  puntos: number;
  identidad?: number;
  contorno?: boolean;
  hueco?: number;
  /** siluetas: peso y hasta dónde se busca el borde (unidades de la cabeza) */
  borde: number;
  alcance: number;
  /** relieve: peso y desenfoque (unidades de la cabeza) */
  relieve: number;
  nitidez: number;
}

const PASOS: Paso[] = [
  { vueltas: 6, rigidez: 10, puntos: 1, identidad: 60, contorno: true, borde: 1, alcance: 0.12, relieve: 0.1, nitidez: 0.03 },
  { vueltas: 6, rigidez: 6, puntos: 0.6, contorno: false, borde: 2, alcance: 0.06, relieve: 0.15, nitidez: 0.016 },
  { vueltas: 8, rigidez: 4, puntos: 0.25, contorno: false, hueco: 0.008, borde: 3, alcance: 0.03, relieve: 0.2, nitidez: 0.008 },
];

/** sin relieve, unas vueltas más: cada vez que la cabeza se acerca, las orejas se buscan mejor */
const SIN_RELIEVE: Paso[] = [PASOS[2], PASOS[2]];

/** los cuadres del final: hasta qué finura se empareja y cuánto cuesta apartarse de la cabeza media */
const CUADRES = [{ hasta: 128, rigidez: 3 }, { hasta: 128, rigidez: 2 }, { hasta: 256, rigidez: 1.5 }];
/** lo que pesa cada vértice emparejado, en puntos de MediaPipe, si fueran mil por recorte */
const PESO_CUADRE = 1.5;
/** lo que pesa cada oreja de cada foto sin relieve, también en puntos de MediaPipe */
const PESO_OREJA = 100;

export interface Encaje extends Forma {
  /** error medio del relieve en cada foto (longitud de la diferencia de normales) y de las siluetas (unidades de la cabeza) */
  relieve: number[];
  siluetas: number[];
}

export interface OpcionesEncaje {
  focal?: number;
  holguraFocal?: number;
  pasos?: Paso[];
  cuadres?: { hasta: number; rigidez: number }[];
  pesoCuadre?: number;
  holguraCuadre?: number;
  pesoOreja?: number;
  /** se mira un vértice de cada tantos */
  cada?: number;
  avisa?: (parte: number) => void;
}

/** los vértices emparejados de un recorte que se usan: unos cientos, repartidos */
function elegir(d: Destino): number[] {
  const si: number[] = [];
  for (let v = 0; v < d.w.length; v++) if (d.w[v] > 0.05) si.push(v);
  const cada = Math.max(1, Math.round(si.length / 450));
  return si.filter((_, i) => i % cada === 0);
}

/** cada vértice emparejado tira hacia su sitio en la foto */
function tirar(d: Destino, usa: number[], m: Mapa, foto: Camara, pos: ArrayLike<number>, peso: number, borde: Vuelta['borde']): void {
  const k = m.caja.lado / m.lado, { R, t } = foto;
  for (const v of usa) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const Z = R[6] * x + R[7] * y + R[8] * z + t[2];
    const fu = m.caja.x + (d.x[v] + 0.5) * k - 0.5 - ((foto.f * (R[0] * x + R[1] * y + R[2] * z + t[0])) / Z + foto.u0);
    const fv = m.caja.y + (d.y[v] + 0.5) * k - 0.5 - ((foto.f * (R[3] * x + R[4] * y + R[5] * z + t[1])) / Z + foto.v0);
    const w = (peso * d.w[v]) / (1 + (Math.hypot(fu, fv) / ((SIGMA * foto.f) / Z) / 2) ** 2) ** 2;
    borde(m.foto, v, 1, 0, fu, w);
    borde(m.foto, v, 0, 1, fv, w);
  }
}

export function encajar(b: Base, fotos: FotoLista[], mapas: Mapa[], op: OpcionesEncaje = {}): Encaje {
  // una foto sola y sin relieve no dice desde qué distancia está hecha: se supone la de un móvil y casi no se toca, que si no la cabeza se deforma
  const comun = { focal: op.focal, holguraFocal: op.holguraFocal ?? (fotos.length === 1 && mapas.some((m) => m.claro) ? 0.04 : undefined) };
  let F = ajustarForma(b, fotos, { ...comun, rigidez: 20, vueltas: 14 });
  const { boca, cuencas, borde: filo, hombros } = b.partes;
  // lo que se compara con el relieve: la piel, sin lo de dentro de los ojos y la boca (donde hay pelo ya lo quita el recorte de cada foto)
  const dentro = (v: number): boolean => boca[v] < 0.5 && cuencas[v] < 0.5 && filo[v] < 0.6;
  const mu = muestrear(b, (v) => dentro(v) && hombros[v] < 0.5, op.cada ?? 3);
  const tapado = Array.from({ length: b.nv }, (_, v) => v).filter((v) => !dentro(v));
  const poca = muestrear(b, (v) => dentro(v) && hombros[v] < 0.5, 2 * (op.cada ?? 3));
  let D: Derivadas | undefined;
  const relieve: number[] = [], siluetas: number[] = [];
  const ciegos = mapas.some((m) => m.claro);
  const pasos = op.pasos ?? (ciegos ? [...PASOS, ...SIN_RELIEVE] : PASOS);
  // sin relieve no hay con qué cuadrar: esas vueltas se quedarían casi sin datos y la cabeza volvería hacia la media
  const cuadres = op.cuadres ?? (mapas.some((m) => !m.ciego) ? CUADRES : []);
  const total = pasos.reduce((s, p) => s + p.vueltas, 0) + 5 * cuadres.length;
  let van = 0;
  for (const p of pasos) {
    const base = malla(b, F.coefs), nBase = normales(base, b.idx);
    const borrosos = mapas.map((m, i) => {
      const c = camaraDe(m, F.camaras[m.foto]);
      const ve = pesoDeVista(c, base, nBase, b.idx);
      for (const v of tapado) ve[v] = 0;
      m.sesgo = sesgoDelMapa(c, m.piel, base, nBase, ve, [0, 0, 0, SESGO[i > 0 && mapas[i - 1].foto === m.foto ? 1 : 0]]);
      return desenfocarMapa(corregirMapa(c, m.piel, m.sesgo), (c.f / Math.hypot(...c.t)) * p.nitidez);
    });
    // (la nariz no: es tan pequeña que al encajar tira de la cabeza entera; se pone al moldear)
    const orejas = mapas.map((m) => (m.claro ? ponerOrejas(b, base, F.camaras[m.foto], m, fotos[m.foto], false) : null));
    const deOreja = orejas.map((d) => (d ? elegir(d) : []));
    F = ajustarForma(b, fotos, {
      ...comun, desde: F, vueltas: p.vueltas, rigidez: p.rigidez, pesoPuntos: p.puntos, sinContorno: !p.contorno, hueco: p.hueco, identidad: p.identidad,
      extra: ({ E, pos, camaras, conForma, pose, borde }) => {
        const nor = normales(pos, b.idx);
        D = derivadas(b, pos, mu, D);
        mapas.forEach((m, i) => {
          const c = camaraDe(m, camaras[m.foto]);
          const ve = pesoDeVista(c, pos, nor, b.idx);
          for (let v = 0; v < ve.length; v++) ve[v] *= m.calidad;
          relieve[i] = anadirMapa(E, b, pos, mu, D!, ve, c, borrosos[i], pose(m.foto), { peso: p.relieve, sigma: 0.16, conForma });
          if (deOreja[i].length) tirar(orejas[i]!, deOreja[i], m, camaras[m.foto], pos, (op.pesoOreja ?? PESO_OREJA) / deOreja[i].length, borde);
          if (i > 0 && mapas[i - 1].foto === m.foto) return; // la silueta, una vez por foto: en el recorte de la cabeza entera
          const r = pintar(c, pos, b.idx);
          const k = canto(c, pos, nor, b.idx, m.persona, m.ropa, p.alcance, (v) => boca[v] < 0.5 && cuencas[v] < 0.5, r, m.pelo);
          let s = 0, sp = 0;
          const aFoto = m.caja.lado / m.lado;
          for (let q = 0; q < k.vert.length; q++) {
            const v = k.vert[q];
            let falta = k.falta[q] / k.escala[q];
            let w = p.borde * k.peso[q];
            if (k.pelo[q]) {
              // con pelo delante del fondo solo se sabe que el cráneo está por dentro, al menos unos milímetros
              falta -= 0.02;
              if (falta > 0) continue;
            } else {
              s += k.peso[q] * Math.abs(falta);
              sp += k.peso[q];
            }
            w /= (1 + (falta / SIGMA / 3) ** 2) ** 2;
            borde(m.foto, v, k.n[q * 2], k.n[q * 2 + 1], falta * k.escala[q] * aFoto, w);
          }
          siluetas[m.foto] = sp ? s / sp : 0;
        });
        op.avisa?.(++van / total);
      },
    });
  }
  D = undefined;
  for (const q of cuadres) {
    const base = malla(b, F.coefs), nBase = normales(base, b.idx);
    const D2 = cuadrar(b, base, F.camaras, mapas, fotos, { hasta: q.hasta });
    const nitidos = mapas.map((m) => {
      const c = camaraDe(m, F.camaras[m.foto]);
      const ve = pesoDeVista(c, base, nBase, b.idx);
      for (const v of tapado) ve[v] = 0;
      m.sesgo = sesgoDelMapa(c, m.piel, base, nBase, ve, [0, 0, 0, m.sesgo[3]]);
      return desenfocarMapa(corregirMapa(c, m.piel, m.sesgo), (c.f / Math.hypot(...c.t)) * 0.008);
    });
    const usa = D2.map(elegir);
    F = ajustarForma(b, fotos, {
      focal: F.focal, holguraFocal: op.holguraCuadre ?? 0.03, // con una cara la focal apenas se nota en el error: que no se escape
      desde: F, vueltas: 5, rigidez: q.rigidez, pesoPuntos: 0.02, sinContorno: true,
      extra: ({ E, pos, camaras, conForma, pose, borde }) => {
        const nor = normales(pos, b.idx);
        D = derivadas(b, pos, poca, D);
        mapas.forEach((m, i) => {
          const foto = camaras[m.foto], c = camaraDe(m, foto);
          const ve = pesoDeVista(c, pos, nor, b.idx);
          for (let v = 0; v < ve.length; v++) ve[v] *= m.calidad;
          relieve[i] = anadirMapa(E, b, pos, poca, D!, ve, c, nitidos[i], pose(m.foto), { peso: 0.4, sigma: 0.16, conForma });
          const peso = m.ciego ? (op.pesoOreja ?? PESO_OREJA) / Math.max(1, usa[i].length) : (op.pesoCuadre ?? PESO_CUADRE) * (1000 / Math.max(200, usa[i].length));
          tirar(D2[i], usa[i], m, foto, pos, peso, borde);
        });
        op.avisa?.(Math.min(1, ++van / total));
      },
    });
  }
  return { ...F, relieve, siluetas };
}
