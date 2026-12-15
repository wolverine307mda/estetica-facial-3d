import { describe, expect, it } from 'vitest';
import { biseccion, campo, contorno, fronteras } from './fronteras';

// una rejilla plana de n × n puntos partida en triángulos
function rejilla(n: number) {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      pos.push(x, y, 0);
      nor.push(0, 0, 1);
    }
  for (let y = 0; y < n - 1; y++)
    for (let x = 0; x < n - 1; x++) {
      const a = y * n + x;
      idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
    }
  return { pos, nor, idx };
}

describe('fronteras exactas', () => {
  const n = 10;
  const { pos, nor, idx } = rejilla(n);
  // la regla: zona 0 a la izquierda de la recta inclinada x = 3,3 + 0,25·y; zona 1 a la derecha
  const regla = (x: number, y: number) => (x < 3.3 + 0.25 * y ? 0 : 1);
  const etiquetas = Array.from({ length: n * n }, (_, i) => regla(pos[i * 3], pos[i * 3 + 1]));
  const cruce = (a: number, b: number) =>
    biseccion((t) => {
      const x = pos[a * 3] + (pos[b * 3] - pos[a * 3]) * t;
      const y = pos[a * 3 + 1] + (pos[b * 3 + 1] - pos[a * 3 + 1]) * t;
      return regla(x, y) === etiquetas[a];
    });
  const f = fronteras(idx, etiquetas, n * n, cruce);

  it('los puntos del contorno caen sobre la recta de verdad (no en los puntos medios)', () => {
    const seg = contorno(f, idx, etiquetas, (e) => e === 0, pos, nor);
    expect(seg.length).toBeGreaterThan(0);
    for (let i = 0; i < seg.length; i += 3) expect(Math.abs(seg[i] - (3.3 + 0.25 * seg[i + 1]))).toBeLessThan(0.01);
  });

  it('el campo es positivo dentro, negativo fuera y pequeño junto a la frontera', () => {
    const d = campo(f, etiquetas, (e) => e === 0, pos);
    expect(d[0]).toBe(1); // lejos, dentro
    expect(d[n - 1]).toBe(-1); // lejos, fuera
    expect(d[3]).toBeGreaterThan(0); // x = 3, y = 0: la frontera está en 3,3
    expect(d[3]).toBeLessThan(0.5);
    expect(d[4]).toBeLessThan(0);
  });

  it('la bisección encuentra el cambio', () => {
    expect(biseccion((t) => t < 0.37)).toBeCloseTo(0.37, 3);
  });
});
