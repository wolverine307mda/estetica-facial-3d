import { A4, Pdf, partir } from './pdf';
import { PRODUCTO, cantidadTexto, numeros, totales, type MarcaPlan, type Plan } from './plan';
import type { ZonaId } from './zonas-ids';

// El PDF del plan de tratamiento: arriba los datos; luego la cara de frente y de los dos lados con las marcas numeradas; lo que suma
// cada producto (con los viales o jeringas que hacen falta); el detalle marca a marca, las notas y sitio para firmar.

export interface FotoPlan {
  titulo: string;
  jpeg: Uint8Array;
  lado: number;
}

const M = 40; // margen
const DER = A4.ancho - M;
const ABAJO = A4.alto - 56; // donde empieza el pie
const SUAVE = '#6b6b73';
const LINEA = '#d9d6d0';
const avisoPdf = (conPaciente: boolean): string =>
  (conPaciente
    ? 'Plan orientativo dibujado sobre una cabeza 3D calculada a partir de fotos del paciente: es aproximada y no vale como fotografía clínica.'
    : 'Plan orientativo dibujado sobre un modelo 3D genérico: no es una fotografía del paciente.') +
  ' No sustituye la valoración clínica ni el consentimiento informado; las dosis, los volúmenes y la técnica los decide el profesional.';

const fechaTexto = (f: string): string => {
  const [a, m, d] = f.split('-');
  return a && m && d ? `${d}/${m}/${a}` : f;
};
/** «vial» → «viales», «jeringa» → «jeringas», «vial reconstituido» → «viales reconstituidos» */
export const plural = (s: string, n: number): string =>
  n === 1 ? s : s.split(' ').map((w) => (/[aeiouáéíóú]$/i.test(w) ? `${w}s` : `${w}es`)).join(' ');

export function tipoTexto(m: MarcaPlan): string {
  const base = m.tipo === 'punto' ? 'Punto' : m.tipo === 'linea' ? 'Línea' : 'Zona';
  return m.espejo && m.tipo !== 'zona' ? `${base}, bilateral` : base;
}

export function cantidadMarca(m: MarcaPlan): string {
  const u = PRODUCTO[m.producto]?.unidad ?? null;
  const t = cantidadTexto(m.cantidad, u);
  if (t === '—') return t;
  if (m.tipo === 'zona') return `${t} en total`;
  return m.espejo ? `${t} por lado` : t;
}

/** `conPaciente`: las fotos son de la cabeza hecha con sus fotos, no de la de porcelana (cambia la advertencia del pie) */
export function informe(
  plan: Plan,
  fotos: FotoPlan[],
  nombreZona: (id: ZonaId) => string,
  conPaciente = false,
): Uint8Array {
  const pdf = new Pdf();
  const aviso = avisoPdf(conPaciente);
  const d = plan.datos;

  // —— cabecera ——
  pdf.texto(M, 52, 'Plan de tratamiento facial', { tam: 20, negrita: true });
  pdf.texto(DER, 52, fechaTexto(d.fecha), { tam: 11, alinear: 'der', color: SUAVE });
  const quien = [d.paciente && `Paciente: ${d.paciente}`, d.profesional && `Profesional: ${d.profesional}`]
    .filter(Boolean)
    .join('     ');
  pdf.texto(M, 72, quien || 'Paciente: ____________________     Profesional: ____________________', { tam: 10, color: SUAVE });
  pdf.linea(M, 84, DER, 84, LINEA);

  // —— las tres vistas: la de frente grande, los lados a su derecha ——
  const y0 = 96;
  // si todo cabe en una hoja achicando un poco las fotos, se achican: una sola página se firma y se archiva mejor
  const tot = totales(plan);
  // (lo que ocupa lo de debajo de las fotos, con los mismos pasos que se usan al dibujarlo)
  const resto =
    28 +
    8 +
    Math.max(1, tot.length) * 18 +
    26 +
    (plan.marcas.length ? 24 + plan.marcas.reduce((n, m) => n + (m.nota ? 28 : 16), 0) : 0) +
    (d.notas.trim() ? 40 + partir(d.notas.trim(), 10, DER - M).length * 13.5 : 0) +
    24 +
    partir(aviso, 8.5, DER - M).length * 11.5 +
    34 +
    13;
  const cabe = ABAJO - y0 - resto;
  const grande = cabe >= 240 ? Math.min(326, Math.floor(cabe)) : 326;
  const peque = (grande - 10) / 2;
  const huecos = [
    { x: M, y: y0, l: grande },
    { x: DER - peque, y: y0, l: peque },
    { x: DER - peque, y: y0 + peque + 10, l: peque },
  ];
  fotos.slice(0, 3).forEach((f, i) => {
    const h = huecos[i];
    pdf.imagen(f.jpeg, f.lado, f.lado, h.x, h.y, h.l, h.l);
    pdf.rect(h.x, h.y, h.l, h.l, { borde: LINEA, grosor: 0.6 });
    pdf.texto(h.x + 8, h.y + 16, f.titulo, { tam: 8, color: SUAVE });
  });
  let y = y0 + grande + 28;

  // —— lo que suma cada producto ——
  pdf.texto(M, y, 'Productos', { tam: 12, negrita: true });
  y += 8;
  if (!tot.length) {
    y += 14;
    pdf.texto(M, y, 'Sin marcas todavía.', { tam: 10, color: SUAVE });
  }
  for (const t of tot) {
    y += 18;
    pdf.circulo(M + 4, y - 3.5, 4, { relleno: t.producto.color });
    pdf.texto(M + 14, y, t.producto.nombre, { tam: 10, negrita: true });
    const partes: string[] = [];
    const suyas = plan.marcas.filter((m) => m.producto === t.producto.id);
    const cuenta = (tipo: MarcaPlan['tipo']): number =>
      suyas.filter((m) => m.tipo === tipo).reduce((s, m) => s + (m.espejo && tipo !== 'zona' ? 2 : 1), 0);
    const [np, nl, nz] = [cuenta('punto'), cuenta('linea'), cuenta('zona')];
    if (np) partes.push(`${np} ${np === 1 ? 'punto' : 'puntos'}`);
    if (nl) partes.push(`${nl} ${nl === 1 ? 'línea' : 'líneas'}`);
    if (nz) partes.push(`${nz} ${nz === 1 ? 'zona' : 'zonas'}`);
    pdf.texto(M + 200, y, partes.join(' · '), { tam: 9.5, color: SUAVE });
    const derecha = [
      t.total != null ? cantidadTexto(t.total, t.producto.unidad) : '',
      t.envases && t.envase
        ? `${t.envases} ${plural(t.envase.nombre, t.envases)} de ${cantidadTexto(t.envase.cantidad, t.producto.unidad)}`
        : '',
    ]
      .filter(Boolean)
      .join('  ·  ');
    pdf.texto(DER, y, derecha, { tam: 10, negrita: true, alinear: 'der' });
  }
  y += 26;

  // —— marca a marca ——
  const cols = { n: M, prod: M + 30, zona: M + 190, tipo: M + 320, cant: DER };
  const cabeceraTabla = (): void => {
    pdf.texto(M, y, 'Detalle', { tam: 12, negrita: true });
    y += 18;
    pdf.rect(M, y - 11, DER - M, 16, { relleno: '#f1efeb' });
    const e = { tam: 8.5, negrita: true, color: SUAVE };
    pdf.texto(cols.n + 4, y, 'Nº', e);
    pdf.texto(cols.prod, y, 'Producto', e);
    pdf.texto(cols.zona, y, 'Zona', e);
    pdf.texto(cols.tipo, y, 'Marca', e);
    pdf.texto(cols.cant - 4, y, 'Cantidad', { ...e, alinear: 'der' });
    y += 6;
  };
  const nums = numeros(plan.marcas);
  if (plan.marcas.length) cabeceraTabla();
  for (const m of plan.marcas) {
    if (y + 16 > ABAJO) {
      pdf.pagina();
      y = 56;
      cabeceraTabla();
    }
    y += 16;
    const pr = PRODUCTO[m.producto];
    pdf.circulo(cols.n + 9, y - 3.5, 7.5, { relleno: '#ffffff', borde: pr.color, grosor: 1.4 });
    pdf.texto(cols.n + 9, y, String(nums.get(m.id)), { tam: 7.5, negrita: true, alinear: 'centro' });
    pdf.texto(cols.prod, y, pr.nombre, { tam: 9.5 });
    pdf.texto(cols.zona, y, m.zona ? nombreZona(m.zona) : '—', { tam: 9.5 });
    pdf.texto(cols.tipo, y, tipoTexto(m), { tam: 9.5, color: SUAVE });
    pdf.texto(cols.cant - 4, y, cantidadMarca(m), { tam: 9.5, alinear: 'der' });
    if (m.nota) {
      y += 12;
      pdf.texto(cols.prod, y, m.nota, { tam: 8.5, color: SUAVE });
    }
    pdf.linea(M, y + 5, DER, y + 5, '#ece9e4', 0.4);
  }

  // —— notas ——
  if (d.notas.trim()) {
    y += 28;
    if (y + 40 > ABAJO) {
      pdf.pagina();
      y = 60;
    }
    pdf.texto(M, y, 'Notas', { tam: 12, negrita: true });
    y = pdf.parrafo(M, y + 18, d.notas.trim(), DER - M, { tam: 10 }) - 6;
  }

  // —— aviso y firmas ——
  y += 24;
  if (y + 70 > ABAJO) {
    pdf.pagina();
    y = 60;
  }
  y = pdf.parrafo(
    M,
    y,
    aviso,
    DER - M,
    { tam: 8.5, color: SUAVE },
  );
  y += 34;
  pdf.linea(M, y, M + 200, y, '#9a978f');
  pdf.linea(DER - 200, y, DER, y, '#9a978f');
  pdf.texto(M, y + 13, 'Firma del profesional', { tam: 8.5, color: SUAVE });
  pdf.texto(DER - 200, y + 13, 'Firma del paciente', { tam: 8.5, color: SUAVE });

  // —— pie de todas las páginas ——
  const n = pdf.total;
  for (let i = 0; i < n; i++) {
    pdf.irA(i);
    pdf.linea(M, A4.alto - 40, DER, A4.alto - 40, LINEA, 0.4);
    pdf.texto(M, A4.alto - 26, `Plan de tratamiento${d.paciente ? ` · ${d.paciente}` : ''} · ${fechaTexto(d.fecha)}`, {
      tam: 8,
      color: SUAVE,
    });
    pdf.texto(DER, A4.alto - 26, `Página ${i + 1} de ${n}`, { tam: 8, color: SUAVE, alinear: 'der' });
  }
  return pdf.bytes({ titulo: `Plan de tratamiento${d.paciente ? ` - ${d.paciente}` : ''}`, autor: d.profesional });
}
