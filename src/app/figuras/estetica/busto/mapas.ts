import { recortar, type Camara } from './camara';
import type { VistaForma } from './forma';
import type { Pixeles } from './piel';
import { recortarFoto } from './red';
import type { MapaNormales, Sesgo } from './relieve';
import type { Recorte } from './silueta';

// Lo que llega de cada foto ya digerido: dónde está la persona, su pelo y su ropa, y el relieve que ha visto la red en uno o dos recortes cuadrados.

/**
 * Lo que devuelve la red de relieve para un recorte cuadrado de la foto: x a la derecha, y arriba, z hacia la cámara. Con `n` vacío no ha habido red
 * (no hay servidor que la tenga): el recorte sirve igual para las siluetas y el pelo.
 */
export interface NormalesRed {
  n: ArrayLike<number>;
  lado: number;
  /** el recorte, en píxeles de la foto (puede salirse de ella) */
  caja: { x: number; y: number; lado: number };
}

export interface FotoLista extends VistaForma {
  /** recortes del tamaño de la foto, 0–255 */
  persona: Uint8Array;
  pelo: Uint8Array;
  ropa: Uint8Array;
  /** la cabeza entera y, si hay, la cara más de cerca */
  redes: NormalesRed[];
  /** cuánto vale la foto (nitidez, luz), 0–1 */
  calidad?: number;
  /** la foto: solo hace falta donde no hay relieve, para buscar las orejas */
  foto?: Pixeles;
}

/** Un recorte de la red listo para usar: sus normales en el marco de la cámara y las máscaras a su tamaño. */
export interface Mapa {
  foto: number;
  caja: NormalesRed['caja'];
  lado: number;
  /** normales, con `vale` solo donde hay piel */
  piel: MapaNormales;
  /** las mismas normales, con `vale` también en el pelo */
  todo: MapaNormales;
  persona: Recorte;
  pelo: Recorte;
  ropa: Recorte;
  calidad: number;
  /** sin relieve de la red: solo valen las siluetas y, para las orejas, lo claro que es cada píxel (en logaritmo) */
  ciego: boolean;
  claro?: Float32Array;
  /** lo que se equivoca la red en este recorte; se va afinando con la forma */
  sesgo: Sesgo;
}

/** reduce un recorte de la foto a la cuadrícula de la red, promediando */
export function reducir(m: ArrayLike<number>, ancho: number, alto: number, caja: NormalesRed['caja'], lado: number): Uint8Array {
  const s = new Uint8Array(lado * lado);
  const k = caja.lado / lado, n = Math.max(1, Math.round(k));
  for (let y = 0; y < lado; y++)
    for (let x = 0; x < lado; x++) {
      let a = 0;
      for (let j = 0; j < n; j++) {
        const v = Math.floor(caja.y + (y + (j + 0.5) / n) * k);
        if (v < 0 || v >= alto) continue;
        for (let i = 0; i < n; i++) {
          const u = Math.floor(caja.x + (x + (i + 0.5) / n) * k);
          if (u >= 0 && u < ancho) a += m[v * ancho + u];
        }
      }
      s[y * lado + x] = a / (n * n);
    }
  return s;
}

/** come `r` píxeles del borde de un recorte (0–255) y lo deja en 0–1 */
function comer(m: ArrayLike<number>, lado: number, r: number): Float32Array {
  let a = Float32Array.from({ length: lado * lado }, (_, i) => Math.max(0, Math.min(1, (m[i] / 255 - 0.4) / 0.4)));
  for (let k = 0; k < r; k++) {
    const b = a.slice();
    for (let y = 0; y < lado; y++)
      for (let x = 0; x < lado; x++) {
        const o = y * lado + x;
        let v = a[o];
        if (x) v = Math.min(v, a[o - 1]);
        if (y) v = Math.min(v, a[o - lado]);
        if (x < lado - 1) v = Math.min(v, a[o + 1]);
        if (y < lado - 1) v = Math.min(v, a[o + lado]);
        b[o] = v;
      }
    a = b;
  }
  return a;
}

/** lo claro que es cada píxel de un recorte, en logaritmo: así un borde mide lo mismo al sol que a la sombra */
function claridad(foto: Pixeles, caja: NormalesRed['caja'], lado: number): Float32Array {
  const d = recortarFoto(foto, caja, lado);
  return Float32Array.from({ length: lado * lado }, (_, i) => Math.log(6 + 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]));
}

/** cuánto se queda corta la red hacia los bordes: en la cabeza entera y en la cara de cerca (medido con un escáner y siete vistas) */
export const SESGO = [0.36, 0.26];

export function prepararMapas(fotos: FotoLista[]): Mapa[] {
  const sal: Mapa[] = [];
  fotos.forEach((f, k) => {
    f.redes.forEach((red, q) => {
      const { lado, caja } = red;
      const [persona, pelo, ropa] = [f.persona, f.pelo, f.ropa].map((m) => reducir(m, f.ancho, f.alto, caja, lado));
      const ciego = !red.n.length;
      const n = new Float32Array(lado * lado * 3);
      for (let i = 0; i < lado * lado; i++) {
        const x = ciego ? 0 : red.n[i * 3], y = ciego ? 0 : red.n[i * 3 + 1], z = ciego ? 1 : red.n[i * 3 + 2];
        const l = Math.hypot(x, y, z) || 1;
        n[i * 3] = x / l;
        n[i * 3 + 1] = -y / l;
        n[i * 3 + 2] = -z / l;
      }
      const todoM = new Uint8Array(lado * lado), pielM = new Uint8Array(lado * lado);
      for (let i = 0; i < lado * lado; i++) {
        todoM[i] = Math.max(0, persona[i] - ropa[i]);
        pielM[i] = Math.max(0, todoM[i] - pelo[i]);
      }
      const todo = ciego ? new Float32Array(lado * lado) : comer(todoM, lado, 3), piel = ciego ? new Float32Array(lado * lado) : comer(pielM, lado, 3);
      // fuera de la foto no hay nada, y hacia el borde del recorte la red acierta menos
      const pluma = lado * (q ? 0.1 : 0.03);
      for (let y = 0; y < lado; y++)
        for (let x = 0; x < lado; x++) {
          const u = caja.x + ((x + 0.5) * caja.lado) / lado, v = caja.y + ((y + 0.5) * caja.lado) / lado;
          const b = (Math.min(u, v, f.ancho - u, f.alto - v) * lado) / caja.lado;
          const p = Math.max(0, Math.min(1, Math.min(x, y, lado - 1 - x, lado - 1 - y, b) / pluma));
          todo[y * lado + x] *= p;
          piel[y * lado + x] *= p;
        }
      const rec = (m: Uint8Array): Recorte => ({ ancho: lado, alto: lado, m });
      sal.push({
        foto: k, caja, lado, piel: { ancho: lado, alto: lado, n, vale: piel }, todo: { ancho: lado, alto: lado, n, vale: todo },
        persona: rec(persona), pelo: rec(pelo), ropa: rec(ropa), calidad: (f.calidad ?? 1) * (q ? 1 : 0.75), ciego, sesgo: [0, 0, 0, SESGO[q ? 1 : 0]],
        claro: ciego && f.foto ? claridad(f.foto, caja, lado) : undefined,
      });
    });
  });
  return sal;
}

/** la cámara de un recorte, a partir de la de su foto */
export const camaraDe = (m: Mapa, c: Camara): Camara => recortar(c, m.caja.x, m.caja.y, m.caja.lado, m.caja.lado, m.lado / m.caja.lado);
