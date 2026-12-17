// La cámara de cada foto: perspectiva de verdad (un selfi a 40 cm deforma la cara un 10–15 %).
//
// El marco de la cabeza es el de toda la figura: Y arriba, la cara hacia +Z, +X hacia la izquierda de la persona; 1 unidad ≈ 19 cm.
// El de la cámara es el de las imágenes: x a la derecha, y hacia abajo, z hacia delante (lo que se ve tiene z > 0).
//   punto de la cabeza p → c = R · p + t → píxel (f · cx/cz + u0, f · cy/cz + v0)

export interface Camara {
  /** giro de la cabeza a la cámara, por filas */
  R: number[];
  t: number[];
  /** focal en píxeles */
  f: number;
  /** el centro de la imagen, en píxeles */
  u0: number;
  v0: number;
  ancho: number;
  alto: number;
}

/** El píxel (y la distancia a la cámara) de un punto de la cabeza. */
export function proyectar(c: Camara, x: number, y: number, z: number): [number, number, number] {
  const { R, t } = c;
  const a = R[0] * x + R[1] * y + R[2] * z + t[0];
  const b = R[3] * x + R[4] * y + R[5] * z + t[1];
  const d = R[6] * x + R[7] * y + R[8] * z + t[2];
  return [(c.f * a) / d + c.u0, (c.f * b) / d + c.v0, d];
}

/** Todos los puntos a la vez: u, v, distancia seguidos. */
export function proyectarTodos(c: Camara, pos: ArrayLike<number>, sal = new Float32Array(pos.length)): Float32Array {
  const { R, t, f, u0, v0 } = c;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    const d = R[6] * x + R[7] * y + R[8] * z + t[2];
    sal[i] = (f * (R[0] * x + R[1] * y + R[2] * z + t[0])) / d + u0;
    sal[i + 1] = (f * (R[3] * x + R[4] * y + R[5] * z + t[1])) / d + v0;
    sal[i + 2] = d;
  }
  return sal;
}

/** Dónde está la cámara, en el marco de la cabeza. */
export function centro(c: Camara): [number, number, number] {
  const { R, t } = c;
  return [
    -(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]),
    -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]),
    -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2]),
  ];
}

/** La misma cámara para la imagen reducida (o ampliada) k veces; el centro de los píxeles va en las medias unidades. */
export function escalar(c: Camara, k: number): Camara {
  return { ...c, f: c.f * k, u0: (c.u0 + 0.5) * k - 0.5, v0: (c.v0 + 0.5) * k - 0.5, ancho: Math.round(c.ancho * k), alto: Math.round(c.alto * k) };
}

/** La misma cámara para un recorte que empieza en (x, y) y se lleva a otra escala. */
export function recortar(c: Camara, x: number, y: number, ancho: number, alto: number, k = 1): Camara {
  return { ...c, f: c.f * k, u0: (c.u0 - x + 0.5) * k - 0.5, v0: (c.v0 - y + 0.5) * k - 0.5, ancho: Math.round(ancho * k), alto: Math.round(alto * k) };
}

/** Hacia dónde mira la cara respecto a la cámara, en grados: giro (+ hacia la izquierda de la persona) y cabeceo (+ con la barbilla arriba). */
export function angulos(c: Camara): { giro: number; cabeceo: number } {
  const p = centro(c);
  const l = Math.hypot(...p) || 1;
  const g = 180 / Math.PI;
  return { giro: -Math.atan2(p[0], p[2]) * g, cabeceo: -Math.asin(p[1] / l) * g };
}

/** La foto más de frente, contando también lo que sube o baja la barbilla: de ella salen los ojos, los párpados y la boca. */
export function masDeFrente(camaras: Camara[]): number {
  const lejos = camaras.map((c) => {
    const { giro, cabeceo } = angulos(c);
    return Math.hypot(giro, cabeceo);
  });
  return lejos.indexOf(Math.min(...lejos));
}

/** El giro de un vector de rotación (Rodrigues), por filas. */
export function deVector(w: ArrayLike<number>): number[] {
  const a = Math.hypot(w[0], w[1], w[2]);
  const s = a < 1e-9 ? 1 : Math.sin(a) / a;
  const c = a < 1e-9 ? 0.5 : (1 - Math.cos(a)) / (a * a);
  const [x, y, z] = [w[0], w[1], w[2]];
  return [
    1 - c * (y * y + z * z), c * x * y - s * z, c * x * z + s * y,
    c * x * y + s * z, 1 - c * (x * x + z * z), c * y * z - s * x,
    c * x * z - s * y, c * y * z + s * x, 1 - c * (x * x + y * y),
  ];
}

export function producto(A: ArrayLike<number>, B: ArrayLike<number>): number[] {
  const r = new Array<number>(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
  return r;
}
