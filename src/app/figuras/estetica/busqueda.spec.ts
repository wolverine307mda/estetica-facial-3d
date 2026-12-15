import { buscar, fichasPorTipo, pesosDeFicha, terminos, vecina } from './busqueda';
import { FICHAS, ZONAS } from './zonas-catalogo';
import { ZONAS_IDS } from './zonas-ids';

describe('la búsqueda de estética facial', () => {
  it('quita tildes, palabras vacías y plurales, y traduce lo que se dice de otra forma', () => {
    expect(terminos('Las arrugas del entrecejo')).toEqual(['arruga', 'entrecejo']);
    expect(terminos('bótox')).toEqual(['toxina']);
    expect(terminos('  ')).toEqual([]);
  });

  it('sin nada que buscar no resalta ninguna zona', () => {
    expect(buscar('')).toEqual([]);
    expect(buscar('zz')).toEqual([]);
  });

  it('el nombre de una zona la encuentra la primera y con todo el peso', () => {
    for (const id of ['labios', 'papada', 'nariz'] as const) {
      const r = buscar(ZONAS[id].nombre);
      expect(r[0].id).toBe(id);
      expect(r[0].peso).toBe(1);
    }
  });

  it('cada palabra tiene que aparecer: «labios» y un término que no está no da nada', () => {
    expect(buscar('labios xilofono')).toEqual([]);
  });

  it('bótox lleva a las zonas donde se usa la toxina', () => {
    const r = buscar('bótox').map((c) => c.id);
    expect(r).toContain('entrecejo');
    expect(r).toContain('frente');
  });

  it('los pesos de un tratamiento salen justo en las zonas que lo usan', () => {
    for (const ficha of Object.keys(FICHAS)) {
      const pesos = pesosDeFicha(ficha);
      for (const id of ZONAS_IDS) {
        const usa = ZONAS[id].usos.some((u) => u.ficha === ficha);
        expect(id in pesos).toBe(usa);
      }
    }
  });

  it('las fichas agrupadas por tipo están todas y una sola vez', () => {
    const todas = fichasPorTipo().flatMap((g) => g.fichas.map((f) => f.id));
    expect(todas.sort()).toEqual(Object.keys(FICHAS).sort());
  });

  it('la zona siguiente da la vuelta al llegar al final', () => {
    expect(vecina(ZONAS_IDS[ZONAS_IDS.length - 1], 1)).toBe(ZONAS_IDS[0]);
    expect(vecina(ZONAS_IDS[0], -1)).toBe(ZONAS_IDS[ZONAS_IDS.length - 1]);
  });
});
