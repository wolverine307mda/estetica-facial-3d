import { ZONAS_IDS } from './zonas-ids';
import { ANCLA, ENFOQUE, PUNTOS, QUINTOS, TERCIOS, zonaDe } from './zonas-malla';

type V3 = [number, number, number];

// Un punto de la cara (con un desplazamiento opcional) mirando hacia delante, o con la normal que se le pase
const en = (p: V3, dx = 0, dy = 0, n: V3 = [0, 0, 1]) =>
  zonaDe(p[0] + dx, p[1] + dy, p[2], n[0], n[1], n[2]);

describe('zonas de la cabeza: puntos clave', () => {
  it('la nariz, el entrecejo y los labios', () => {
    expect(en(PUNTOS.pronasale)).toBe('nariz');
    expect(en(PUNTOS.glabela)).toBe('entrecejo');
    expect(en(PUNTOS.nasion, 0, 0.02)).toBe('entrecejo');
    // el estomion es la raya entre los labios: un poco hacia el bermellón de arriba o de abajo sigue siendo labio
    expect(en(PUNTOS.estomion, 0, 0.012)).toBe('labios');
    expect(en(PUNTOS.estomion, 0, -0.015)).toBe('labios');
    expect(en(PUNTOS.labioInferior)).toBe('labios');
    expect(en(PUNTOS.comisura)).toBe('marioneta');
  });

  it('los ojos: el globo no es zona; párpados, ojeras, patas de gallo y cejas alrededor', () => {
    expect(en(PUNTOS.ojo)).toBeNull();
    expect(en(PUNTOS.parpadoSuperior, 0, 0.012)).toBe('parpados');
    expect(en(PUNTOS.parpadoInferior, 0, -0.03)).toBe('ojeras');
    expect(en(PUNTOS.cantoExterno, 0.04, 0, [0.7, 0, 0.7])).toBe('patas-gallo');
    expect(en(PUNTOS.cejaPico)).toBe('cejas');
  });

  it('el surco nasogeniano entre el ala y la comisura; la marioneta por debajo de la comisura', () => {
    const medio: V3 = [
      (PUNTOS.alar[0] + PUNTOS.comisura[0]) / 2 + 0.012,
      (PUNTOS.alar[1] + PUNTOS.comisura[1]) / 2,
      0.44,
    ];
    expect(en(medio)).toBe('surcos');
    expect(en([PUNTOS.comisura[0] + 0.02, PUNTOS.comisura[1] - 0.06, 0.4])).toBe('marioneta');
  });

  it('pómulo, barbilla, mandíbula y papada', () => {
    expect(en(PUNTOS.pomulo, 0, 0, [0.6, 0, 0.8])).toBe('pomulos');
    expect(en(PUNTOS.pogonion)).toBe('menton');
    expect(en(PUNTOS.gonion, 0, 0, [0.7, -0.5, 0.3])).toBe('mandibula');
    // bajo la barbilla, mirando hacia abajo
    expect(en(PUNTOS.menton, 0, 0, [0, -1, 0])).toBe('papada');
    expect(en(PUNTOS.cervical, 0, 0, [0, -0.6, 0.8])).toBe('papada');
  });

  it('cuero cabelludo, frente, orejas, cuello y lo que no es zona', () => {
    expect(en(PUNTOS.vertice, 0, 0, [0, 1, 0])).toBe('cuero-cabelludo');
    expect(en(PUNTOS.trichion, 0, 0.05)).toBe('cuero-cabelludo');
    expect(en(PUNTOS.trichion, 0, -0.1)).toBe('frente');
    expect(en(PUNTOS.trago, 0, 0, [1, 0, 0])).toBe('orejas');
    expect(en(PUNTOS.orejaArriba, 0, 0, [1, 0, 0])).toBe('orejas');
    expect(zonaDe(0, -0.45, 0.06, 0, 0, 1)).toBe('cuello');
    expect(zonaDe(0, -0.99, -0.2, 0, -1, 0)).toBeNull(); // la tapa de abajo del cuello
    expect(zonaDe(0, -0.3, -0.5, 0, 0, -1)).toBeNull(); // la nuca
  });
});

describe('zonas de la cabeza: simetría y anclas', () => {
  it('clasifica igual los dos lados (x y −x, con la normal reflejada)', () => {
    // puntos de prueba repartidos por la caja de la cabeza (pseudoaleatorios, siempre los mismos)
    let semilla = 7;
    const azar = (): number => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 3000; i++) {
      const x = azar() * 0.5,
        y = azar() * 2 - 1,
        z = azar() * 1.2 - 0.6;
      const nx = azar() * 2 - 1,
        ny = azar() * 2 - 1,
        nz = azar() * 2 - 1;
      expect(zonaDe(-x, y, z, -nx, ny, nz)).toBe(zonaDe(x, y, z, nx, ny, nz));
    }
  });

  it('cada ancla cae en su propia zona (con la normal hacia la cámara de su enfoque)', () => {
    for (const id of ZONAS_IDS) {
      const [x, y, z] = ANCLA[id];
      const { mira, desde } = ENFOQUE[id];
      const d = [desde[0] - mira[0], desde[1] - mira[1], desde[2] - mira[2]];
      const l = Math.hypot(d[0], d[1], d[2]);
      expect(zonaDe(x, y, z, d[0] / l, d[1] / l, d[2] / l), id).toBe(id);
      // las simétricas, del lado +X; la cámara, a una distancia razonable
      expect(x).toBeGreaterThanOrEqual(0);
      expect(l).toBeGreaterThan(1);
      expect(l).toBeLessThan(5);
    }
  });

  it('tercios de arriba abajo y quintos simétricos y en orden', () => {
    expect(TERCIOS.trichion).toBeGreaterThan(TERCIOS.glabela);
    expect(TERCIOS.glabela).toBeGreaterThan(TERCIOS.subnasale);
    expect(TERCIOS.subnasale).toBeGreaterThan(TERCIOS.menton);
    expect(QUINTOS).toHaveLength(6);
    for (let i = 1; i < QUINTOS.length; i++) expect(QUINTOS[i]).toBeGreaterThan(QUINTOS[i - 1]);
    for (let i = 0; i < 3; i++) expect(QUINTOS[i]).toBeCloseTo(-QUINTOS[5 - i], 6);
  });
});
