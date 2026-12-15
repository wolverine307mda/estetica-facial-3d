import { ajustarRbf, evaluarRbf } from './deformar';

describe('deformación con funciones de base radial', () => {
  // centros sobre una superficie casi plana (como la cara), con pares muy juntos y algo de ruido, igual que labios y párpados
  const centros: number[] = [];
  const valores: number[] = [];
  let s = 11;
  const ruido = (): number => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 0.004;
  for (let i = 0; i < 14; i++)
    for (let j = 0; j < 14; j++) {
      const x = i * 0.06 - 0.4;
      const y = j * 0.06 - 0.4;
      const z = 0.4 - 0.3 * (x * x + y * y);
      for (const dz of [0, 0.004]) {
        centros.push(x, y, z + dz);
        valores.push(0.02 * Math.sin(x * 4) + ruido(), 0.01 * y + ruido(), 0);
      }
    }
  const f = ajustarRbf(new Float64Array(centros), new Float64Array(valores), 3, 0.05, 0.3)!;

  it('se acerca a los valores de los centros', () => {
    const out = [0, 0, 0];
    let e = 0;
    for (let i = 0; i < centros.length / 3; i++) {
      evaluarRbf(f, centros[i * 3], centros[i * 3 + 1], centros[i * 3 + 2], out);
      e = Math.max(e, Math.abs(out[0] - valores[i * 3]));
    }
    expect(e).toBeLessThan(0.006);
  });

  it('no se dispara entre centros ni un poco por detrás de la superficie', () => {
    const out = [0, 0, 0];
    let max = 0;
    for (let x = -0.4; x <= 0.4; x += 0.013)
      for (let y = -0.4; y <= 0.4; y += 0.017)
        for (const atras of [0, 0.02, 0.05]) {
          evaluarRbf(f, x, y, 0.4 - 0.3 * (x * x + y * y) - atras, out);
          max = Math.max(max, Math.hypot(out[0], out[1], out[2]));
        }
    expect(max).toBeLessThan(0.03); // los valores no pasan de 0,022
  });
});
