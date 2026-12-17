/**
 * A qué distancia está cada vértice de las semillas, andando por las aristas de la malla (aproximada: sobra para degradados). Lo que pasa de `tope` se
 * queda en `tope`.
 */
export function lejosDe(pos: ArrayLike<number>, ini: Int32Array, vec: Int32Array, semillas: Iterable<number>, tope: number): Float32Array {
  const d = new Float32Array(ini.length - 1).fill(tope);
  let cola: number[] = [...semillas];
  for (const v of cola) d[v] = 0;
  while (cola.length) {
    const otra: number[] = [];
    for (const v of cola)
      for (let e = ini[v]; e < ini[v + 1]; e++) {
        const u = vec[e];
        const x = d[v] + Math.hypot(pos[u * 3] - pos[v * 3], pos[u * 3 + 1] - pos[v * 3 + 1], pos[u * 3 + 2] - pos[v * 3 + 2]);
        if (x < d[u] - 1e-5) {
          d[u] = x;
          otra.push(u);
        }
      }
    cola = otra;
  }
  return d;
}

/** Los vértices del borde abierto de la malla (las aristas que solo tienen un triángulo). */
export function delBorde(nv: number, idx: ArrayLike<number>): Set<number> {
  const n = new Map<number, number>();
  for (let t = 0; t < idx.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = idx[t + e], b = idx[t + ((e + 1) % 3)];
      const k = Math.min(a, b) * nv + Math.max(a, b);
      n.set(k, (n.get(k) ?? 0) + 1);
    }
  const s = new Set<number>();
  for (const [k, x] of n) if (x === 1) s.add(Math.floor(k / nv)).add(k % nv);
  return s;
}

/** Los trozos seguidos donde `x` pasa de `tope`: para cada vértice, lo que mide el suyo (unidades de la cabeza al cuadrado) y su valor más alto; 0 fuera. */
export function trozos(x: ArrayLike<number>, tope: number, idx: ArrayLike<number>, pos: ArrayLike<number>, ini: ArrayLike<number>, vec: ArrayLike<number>): { area: Float32Array; pico: Float32Array } {
  const nv = x.length;
  const suya = new Float32Array(nv);
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
    const s = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 6;
    for (let q = 0; q < 3; q++) suya[idx[t + q]] += s;
  }
  const area = new Float32Array(nv), pico = new Float32Array(nv), visto = new Uint8Array(nv);
  for (let v = 0; v < nv; v++) {
    if (visto[v] || x[v] <= tope) continue;
    const trozo = [v];
    visto[v] = 1;
    let s = 0, p = 0;
    for (let i = 0; i < trozo.length; i++) {
      s += suya[trozo[i]];
      p = Math.max(p, x[trozo[i]]);
      for (let e = ini[trozo[i]]; e < ini[trozo[i] + 1]; e++)
        if (!visto[vec[e]] && x[vec[e]] > tope) {
          visto[vec[e]] = 1;
          trozo.push(vec[e]);
        }
    }
    for (const u of trozo) {
      area[u] = s;
      pico[u] = p;
    }
  }
  return { area, pico };
}
