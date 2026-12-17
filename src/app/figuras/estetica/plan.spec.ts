import { cantidadMarca, informe, plural } from './informe';
import { Pdf, medir, partir, winAnsi } from './pdf';
import { PRODUCTO, PRODUCTOS, leerPlan, planVacio, reflejar, totales, type MarcaPlan, type Plan } from './plan';
import { ZONAS } from './zonas-catalogo';

const marca = (x: Partial<MarcaPlan>): MarcaPlan => ({
  id: Math.random().toString(36),
  tipo: 'punto',
  producto: 'toxina',
  cantidad: 4,
  zona: 'frente',
  puntos: [0.1, 0.4, 0.5],
  normales: [0, 0, 1],
  espejo: false,
  ...x,
});
const conMarcas = (...m: MarcaPlan[]): Plan => ({ ...planVacio(), marcas: m });
const texto = (b: Uint8Array): string => String.fromCharCode(...b);

describe('el plan de tratamiento', () => {
  it('cada producto tiene color y, si se cuenta, su dosis de partida', () => {
    for (const p of PRODUCTOS) {
      expect(p.color).toMatch(/^#[0-9a-f]{6}$/i);
      if (p.unidad) expect(p.dosis.punto).toBeGreaterThan(0);
    }
    expect(new Set(PRODUCTOS.map((p) => p.id)).size).toBe(PRODUCTOS.length);
  });

  it('suma por producto contando el espejo dos veces y redondea los viales hacia arriba', () => {
    const t = totales(
      conMarcas(
        marca({ cantidad: 4, espejo: true }), // 8 U
        marca({ cantidad: 20, tipo: 'zona', espejo: true }), // las zonas no se doblan: 20 U
        marca({ cantidad: 0.1, producto: 'hialuronico' }),
        marca({ cantidad: 0.95, producto: 'hialuronico', tipo: 'linea' }),
      ),
    );
    expect(t.map((x) => x.producto.id)).toEqual(['toxina', 'hialuronico']);
    expect(t[0].total).toBe(28);
    expect(t[0].pinchazos).toBe(3);
    expect(t[0].envases).toBe(1);
    expect(t[1].total).toBe(1.05);
    expect(t[1].envases).toBe(2); // 1,05 ml: hay que abrir una segunda jeringa
  });

  it('el envase de la clínica manda sobre el de serie', () => {
    const p = { ...conMarcas(marca({ cantidad: 30 }), marca({ cantidad: 30 })), envases: { toxina: 50 } };
    expect(totales(p)[0].envases).toBe(2);
  });

  it('los productos sin cantidad cuentan marcas, no unidades', () => {
    const t = totales(conMarcas(marca({ producto: 'laser', cantidad: null, tipo: 'zona' })));
    expect(t[0].total).toBeNull();
    expect(t[0].envases).toBeNull();
  });

  it('reflejar cambia de lado solo la x', () => {
    expect(reflejar([0.1, 0.2, 0.3, -0.4, 0.5, 0.6])).toEqual([-0.1, 0.2, 0.3, 0.4, 0.5, 0.6]);
  });

  it('un plan guardado roto o de otra versión se ignora sin romper nada', () => {
    localStorage.setItem('estetica-facial-plan-v1', '{no es json');
    expect(leerPlan().marcas).toEqual([]);
    localStorage.setItem(
      'estetica-facial-plan-v1',
      JSON.stringify({ marcas: [marca({}), { id: 'x', producto: 'inventado', tipo: 'punto', puntos: [] }] }),
    );
    expect(leerPlan().marcas.length).toBe(1);
    localStorage.removeItem('estetica-facial-plan-v1');
  });

  it('dice la cantidad como se escribe en una hoja de consulta', () => {
    expect(cantidadMarca(marca({ cantidad: 4, espejo: true }))).toBe('4 U por lado');
    expect(cantidadMarca(marca({ cantidad: 1.5, producto: 'hialuronico', tipo: 'zona' }))).toBe('1,5 ml en total');
    expect(cantidadMarca(marca({ producto: 'peeling', cantidad: null }))).toBe('—');
    expect(plural('vial', 2)).toBe('viales');
    expect(plural('jeringa', 3)).toBe('jeringas');
    expect(plural('vial reconstituido', 2)).toBe('viales reconstituidos');
    expect(PRODUCTO['toxina'].envase?.nombre).toBe('vial');
  });
});

describe('el PDF hecho a mano', () => {
  it('pasa las tildes y la eñe a WinAnsi y cambia lo que no existe', () => {
    expect(winAnsi('Ñandú')).toEqual([0xd1, 0x61, 0x6e, 0x64, 0xfa]);
    expect(winAnsi('€ — ·')).toEqual([0x80, 0x20, 0x97, 0x20, 0xb7]);
    expect(winAnsi('CO₂')).toEqual([0x43, 0x4f, 0x32]);
    expect(winAnsi('ő')).toEqual([0x6f]);
  });

  it('mide y parte el texto por palabras', () => {
    expect(medir('n', 10)).toBeCloseTo(5.56);
    const l = partir('uno dos tres cuatro cinco seis siete', 10, 60);
    expect(l.length).toBeGreaterThan(1);
    for (const x of l) expect(medir(x, 10)).toBeLessThanOrEqual(60);
  });

  it('escribe un archivo con su tabla de referencias bien apuntada', () => {
    const pdf = new Pdf();
    pdf.texto(40, 60, 'Hola (prueba) \\ ñ');
    pdf.pagina();
    pdf.rect(10, 10, 100, 50, { relleno: '#ff0000', radio: 6 });
    pdf.imagen(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), 2, 2, 0, 0, 10, 10);
    const b = pdf.bytes({ titulo: 'Plan' });
    const s = texto(b);
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(s).toContain('/Count 2');
    expect(s).toContain('(Hola \\(prueba\\) \\\\ \\361)');
    // cada entrada de la tabla apunta al principio de su objeto
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(xref, xref + 4)).toBe('xref');
    const filas = s.slice(xref).split('\n').slice(3).filter((x) => / n $/.test(x));
    filas.forEach((f, i) => expect(s.slice(Number(f.slice(0, 10)), Number(f.slice(0, 10)) + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
  });

  it('el informe lleva datos, totales, detalle y una página más si hay muchas marcas', () => {
    const plan: Plan = {
      ...planVacio(),
      datos: { paciente: 'Lucía Peña', profesional: 'Dra. Ruiz', fecha: '2026-12-15', notas: 'Revisión a los 15 días.' },
      marcas: Array.from({ length: 40 }, (_, i) => marca({ id: `m${i}`, espejo: i % 2 === 0 })),
    };
    const foto = { titulo: 'Frente', lado: 2, jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) };
    const s = texto(informe(plan, [foto, { ...foto, titulo: 'Lado' }, { ...foto, titulo: 'Otro' }], (id) => ZONAS[id].nombre));
    expect(s).toContain('(Plan de tratamiento facial)');
    expect(s).toContain('(15/12/2026)');
    expect(s).toContain('Luc\\355a Pe\\361a');
    expect(s).toContain('(240 U  \\267  3 viales de 100 U)'); // la mitad en espejo: 20 × 8 U + 20 × 4 U
    expect(s).toMatch(/\/Count [2-9]/);
    expect(s).toContain('(Revisi\\363n a los 15 d\\355as.)');
  });

  it('el informe dice si la cabeza dibujada es la de porcelana o la hecha con las fotos del paciente', () => {
    const plan: Plan = { ...planVacio(), marcas: [marca({})] };
    expect(texto(informe(plan, [], (id) => ZONAS[id].nombre))).toContain('modelo 3D gen\\351rico');
    const suya = texto(informe(plan, [], (id) => ZONAS[id].nombre, true));
    expect(suya).not.toContain('modelo 3D gen\\351rico');
    expect(suya).toContain('a partir de fotos del paciente');
  });
});
