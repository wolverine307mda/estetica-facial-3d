import { proyectar, type AnclasCabeza, type CaraPaciente, type Recorte } from './modelo';
import { PUNTOS_CARA } from './reconstruir';

// El perfil de la nariz, medido en las propias fotos. Los puntos de MediaPipe tiran hacia una nariz media: una punta más larga o más caída
// que la normal se queda a medias. De lado, en cambio, el borde de la nariz contra el fondo se ve tal cual es. En cada vista de lado se
// recorre la línea media, de entre los ojos al labio, y a cada altura se busca hacia fuera dónde deja de haber piel; lo que falta o sobra es
// lo que hay que adelantar o atrasar esa altura. Si el fondo se parece a la piel y no hay un borde claro, esa vista no cuenta.

/** la línea media de la nariz, de entre los ojos a la base */
const PERFIL = [168, 6, 197, 195, 5, 4, 1, 19, 94, 2];
/** las fotos de lado que sirven: con menos giro, detrás de la nariz está la otra mejilla */
const GIRO_MIN = 42;
const FILAS = 36;
/** hasta dónde se busca el borde, hacia dentro y hacia fuera (unidades de la cabeza: 0,01 ≈ 1,8 mm), y el paso */
const DENTRO = -0.04;
const FUERA = 0.07;
const PASO = 0.0025;
/** lo menos que tiene que cambiar el color en el borde (0–255) */
const CONTRASTE = 22;

export interface Pixeles {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

const interpolar = (xs: number[], ys: number[], x: number): number => {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1] || 1);
  return ys[ys.length - 1];
};

/** Cambia cara.desplaz con lo medido. fotos: el trozo recortado de cada textura, en su orden (null si falta). Devuelve las vistas usadas. */
export function afinarNariz(
  cara: Pick<CaraPaciente, 'desplaz' | 'texturas' | 'cols' | 'filas'>,
  recortes: Pick<Recorte, 'col' | 'fila'>[],
  fotos: (Pixeles | null)[],
  cab: AnclasCabeza,
): number {
  const sup = (i: number): [number, number, number] => [0, 1, 2].map((k) => cab.anclas[i * 3 + k] + cara.desplaz[i * 3 + k]) as [number, number, number];
  const medio = PERFIL.map(sup).sort((a, b) => a[1] - b[1]);
  const ys = medio.map((p) => p[1]);
  const y0 = ys[0];
  const y1 = ys[ys.length - 1];
  const alturas = Array.from({ length: FILAS }, (_, r) => y0 + ((y1 - y0) * r) / (FILAS - 1));
  // los puntos de alrededor: de lado, el borde de la nariz no es la línea media sino lo que más asoma
  const cerca: [number, number, number][] = [];
  for (let i = 0; i < PUNTOS_CARA; i++) {
    const p = sup(i);
    if (Math.abs(p[0]) < 0.1 && p[1] > y0 - 0.02 && p[1] < y1 + 0.02) cerca.push(p);
  }
  const suma = new Float64Array(FILAS);
  const peso = new Float64Array(FILAS);
  let usadas = 0;
  cara.texturas.forEach((t, k) => {
    const foto = fotos[k];
    if (!foto || Math.abs(t.giro) < GIRO_MIN) return;
    const px = (p: [number, number, number]): [number, number] => {
      const [u, v] = proyectar(t, p[0], p[1], p[2]);
      return [(u * cara.cols - recortes[k].col) * foto.width, (v * cara.filas - recortes[k].fila) * foto.height];
    };
    const n = Math.round((FUERA - DENTRO) / PASO) + 1;
    const color = (x: number, y: number): [number, number, number] => {
      const o = (Math.max(0, Math.min(foto.height - 1, Math.round(y))) * foto.width + Math.max(0, Math.min(foto.width - 1, Math.round(x)))) * 4;
      return [foto.data[o], foto.data[o + 1], foto.data[o + 2]];
    };
    const notas: Float64Array[] = [];
    for (const y of alturas) {
      const z = interpolar(ys, medio.map((p) => p[2]), y);
      const x = interpolar(ys, medio.map((p) => p[0]), y);
      const c = px([x, y, z]);
      const d = px([x, y, z + 0.1]);
      const fx = (d[0] - c[0]) / 0.1;
      const fy = (d[1] - c[1]) / 0.1; // píxeles por unidad hacia delante
      const f2 = fx * fx + fy * fy;
      let asoma = 0;
      for (const p of cerca) {
        if (Math.abs(p[1] - y) > 0.012) continue;
        const q = px(p);
        asoma = Math.max(asoma, ((q[0] - c[0]) * fx + (q[1] - c[1]) * fy) / f2);
      }
      const en = (o: number): [number, number, number] => color(c[0] + fx * (asoma + o), c[1] + fy * (asoma + o));
      const media = (a: number, b: number): [number, number, number] => {
        const m: [number, number, number] = [0, 0, 0];
        for (let s = 0; s < 4; s++) en(a + ((b - a) * s) / 3).forEach((v, j) => (m[j] += v / 4));
        return m;
      };
      const piel = media(DENTRO - 0.05, DENTRO - 0.01);
      const lejos = (a: number[]): number => Math.hypot(a[0] - piel[0], a[1] - piel[1], a[2] - piel[2]);
      const nota = new Float64Array(n);
      for (let j = 0; j < n; j++) {
        const o = DENTRO + j * PASO;
        // el borde: por dentro se parece a la piel de al lado y por fuera no
        const salto = lejos(media(o + 0.003, o + 0.012)) - lejos(media(o - 0.012, o - 0.003));
        nota[j] = salto * Math.exp(-((o / 0.06) ** 2));
      }
      notas.push(nota);
    }
    // el camino de arriba abajo que más borde recoge sin dar saltos
    const castigo = 9;
    const mejor = notas.map((f) => f.slice());
    const de = notas.map(() => new Int32Array(n));
    for (let r = 1; r < FILAS; r++)
      for (let j = 0; j < n; j++) {
        let max = -Infinity;
        for (let i = Math.max(0, j - 5); i <= Math.min(n - 1, j + 5); i++) {
          const v = mejor[r - 1][i] - castigo * Math.abs(i - j);
          if (v > max) {
            max = v;
            de[r][j] = i;
          }
        }
        mejor[r][j] += max;
      }
    let j = mejor[FILAS - 1].indexOf(Math.max(...mejor[FILAS - 1]));
    let claras = 0;
    const camino = new Int32Array(FILAS);
    for (let r = FILAS - 1; r >= 0; r--) {
      camino[r] = j;
      if (notas[r][j] > CONTRASTE) claras++;
      j = de[r][j];
    }
    if (claras < FILAS * 0.6) return;
    usadas++;
    for (let r = 0; r < FILAS; r++) {
      const w = Math.max(0, notas[r][camino[r]] - CONTRASTE);
      suma[r] += w * (DENTRO + camino[r] * PASO);
      peso[r] += w;
    }
  });
  if (!usadas) return 0;
  // alisado de arriba abajo, contando más lo claro
  const dz = alturas.map((_, r) => {
    let s = 0;
    let w = 1e-6;
    for (let q = 0; q < FILAS; q++) {
      const g = Math.exp(-(((q - r) / 2.2) ** 2));
      s += g * suma[q];
      w += g * peso[q];
    }
    return s / w;
  });
  for (let i = 0; i < PUNTOS_CARA; i++) {
    const [x, y] = sup(i);
    if (y < y0 || y > y1 + 0.06 || Math.abs(x) > 0.2) continue;
    const f = (y - y0) / (y1 - y0);
    // se apaga hacia los lados, en la base (allí empieza el labio) y por encima de los ojos
    const g = Math.exp(-((x / 0.07) ** 2)) * Math.min(1, f / 0.12) * Math.max(0, Math.min(1, (y1 + 0.06 - y) / 0.06));
    cara.desplaz[i * 3 + 2] += g * interpolar(alturas, dz, y);
  }
  return usadas;
}
