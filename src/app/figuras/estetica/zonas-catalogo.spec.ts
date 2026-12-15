import { FICHAS, ZONAS } from './zonas-catalogo';
import { ZONAS_IDS } from './zonas-ids';

describe('estética: catálogo de zonas', () => {
  it('tiene una zona por cada id y su id coincide con la clave', () => {
    expect(Object.keys(ZONAS).sort()).toEqual([...ZONAS_IDS].sort());
    for (const id of ZONAS_IDS) expect(ZONAS[id].id).toBe(id);
  });

  it('cada uso apunta a una ficha que existe', () => {
    for (const zona of Object.values(ZONAS)) {
      for (const uso of zona.usos)
        expect(FICHAS[uso.ficha], `${zona.id} → ${uso.ficha}`).toBeDefined();
    }
  });

  it('no hay fichas sin usar', () => {
    // una ficha huérfana no saldría nunca en la pantalla ni en «¿dónde se usa?»
    const usadas = new Set(Object.values(ZONAS).flatMap((z) => z.usos.map((u) => u.ficha)));
    expect(Object.keys(FICHAS).filter((f) => !usadas.has(f))).toEqual([]);
  });

  it('cada zona tiene 3–7 usos y como mucho 2 destacados', () => {
    for (const zona of Object.values(ZONAS)) {
      expect(zona.usos.length, zona.id).toBeGreaterThanOrEqual(3);
      expect(zona.usos.length, zona.id).toBeLessThanOrEqual(7);
      expect(zona.usos.filter((u) => u.destacado).length, zona.id).toBeLessThanOrEqual(2);
    }
  });

  it('los usos van de menos a más invasivo', () => {
    for (const zona of Object.values(ZONAS)) {
      const intensidades = zona.usos.map((u) => FICHAS[u.ficha].intensidad);
      expect(intensidades, zona.id).toEqual([...intensidades].sort((a, b) => a - b));
    }
  });
});
