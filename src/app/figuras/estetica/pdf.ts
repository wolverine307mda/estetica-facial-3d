// Un PDF sencillo hecho a mano (sin librerías: pesa poco y no pide nada a la CSP): páginas A4, texto en Helvetica, rectángulos, líneas,
// círculos e imágenes JPEG. Las coordenadas van en puntos desde ARRIBA a la izquierda, como en pantalla; por dentro se dan la vuelta.

export const A4 = { ancho: 595.28, alto: 841.89 };

// anchos de Helvetica (de su AFM) del espacio a «~»; lo demás se mide como su letra sin tilde o, si no, como una «n»
const ANCHOS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667,
  611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833,
  556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

// los caracteres de WinAnsi entre 0x80 y 0x9F que no coinciden con Latin-1
const WINANSI: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c,
  'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b,
  'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};
// lo que no existe en WinAnsi se cambia por lo más parecido
const SUSTITUTOS: Record<string, string> = { '₂': '2', '≈': '~', '→': '->', '×': 'x', '✓': 'v', '≤': '<=', '≥': '>=' };

/** el texto como bytes WinAnsi (lo que entiende la Helvetica estándar), con lo imposible cambiado por algo parecido */
export function winAnsi(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (WINANSI[ch] != null) out.push(WINANSI[ch]);
    else if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) out.push(c);
    else if (SUSTITUTOS[ch]) out.push(...[...SUSTITUTOS[ch]].map((x) => x.charCodeAt(0)));
    else {
      const base = ch.normalize('NFD')[0];
      out.push(base && base.charCodeAt(0) < 0x80 ? base.charCodeAt(0) : 0x3f);
    }
  }
  return out;
}

/** lo que ocupa un texto en puntos */
export function medir(s: string, tam: number, negrita = false): number {
  let w = 0;
  for (const ch of s) {
    const c = ch.normalize('NFD').charCodeAt(0);
    w += c >= 32 && c <= 126 ? ANCHOS[c - 32] : 556;
  }
  return ((w * tam) / 1000) * (negrita ? 1.05 : 1);
}

/** parte un texto en líneas que caben en `ancho` (por palabras; una palabra demasiado larga se corta) */
export function partir(s: string, tam: number, ancho: number, negrita = false): string[] {
  const lineas: string[] = [];
  for (const parrafo of s.split('\n')) {
    let actual = '';
    for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
      const prueba = actual ? `${actual} ${palabra}` : palabra;
      if (medir(prueba, tam, negrita) <= ancho) {
        actual = prueba;
        continue;
      }
      if (actual) lineas.push(actual);
      actual = palabra;
      while (medir(actual, tam, negrita) > ancho && actual.length > 1) {
        let k = actual.length - 1;
        while (k > 1 && medir(actual.slice(0, k), tam, negrita) > ancho) k--;
        lineas.push(actual.slice(0, k));
        actual = actual.slice(k);
      }
    }
    lineas.push(actual);
  }
  return lineas;
}

const num = (x: number): string => (Math.round(x * 100) / 100).toString();
const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255) as [number, number, number];
};
const cadena = (s: string): string =>
  '(' +
  winAnsi(s)
    .map((b) => (b === 0x28 || b === 0x29 || b === 0x5c ? '\\' + String.fromCharCode(b) : b < 32 || b > 126 ? '\\' + b.toString(8).padStart(3, '0') : String.fromCharCode(b)))
    .join('') +
  ')';

export interface EstiloTexto {
  tam?: number;
  negrita?: boolean;
  color?: string;
  alinear?: 'izq' | 'centro' | 'der';
}

interface Imagen {
  bytes: Uint8Array;
  w: number;
  h: number;
}

export class Pdf {
  private readonly paginas: string[][] = [];
  private imagenes: Imagen[] = [];
  /** las imágenes que usa cada página */
  private usadas: Set<number>[] = [];

  constructor() {
    this.pagina();
  }

  /** la página en la que se dibuja */
  private actual = 0;

  get total(): number {
    return this.paginas.length;
  }

  pagina(): void {
    this.paginas.push([]);
    this.usadas.push(new Set());
    this.actual = this.paginas.length - 1;
  }

  /** vuelve a una página ya hecha (para el pie con «página x de n») */
  irA(i: number): void {
    this.actual = Math.max(0, Math.min(this.paginas.length - 1, i));
  }

  private op(s: string): void {
    this.paginas[this.actual].push(s);
  }

  private y(y: number): number {
    return A4.alto - y;
  }

  /** escribe en (x, y), con y en la línea base */
  texto(x: number, y: number, s: string, e: EstiloTexto = {}): void {
    const tam = e.tam ?? 10;
    const w = medir(s, tam, e.negrita);
    const x0 = e.alinear === 'centro' ? x - w / 2 : e.alinear === 'der' ? x - w : x;
    const [r, g, b] = rgb(e.color ?? '#1a1a1e');
    this.op(`BT /${e.negrita ? 'F2' : 'F1'} ${num(tam)} Tf ${num(r)} ${num(g)} ${num(b)} rg ${num(x0)} ${num(this.y(y))} Td ${cadena(s)} Tj ET`);
  }

  /** un párrafo con saltos de línea automáticos; devuelve la y de debajo */
  parrafo(x: number, y: number, s: string, ancho: number, e: EstiloTexto & { interlinea?: number } = {}): number {
    const tam = e.tam ?? 10;
    const paso = e.interlinea ?? tam * 1.35;
    for (const l of partir(s, tam, ancho, e.negrita)) {
      this.texto(x, y, l, e);
      y += paso;
    }
    return y;
  }

  rect(x: number, y: number, w: number, h: number, e: { relleno?: string; borde?: string; grosor?: number; radio?: number } = {}): void {
    const partes: string[] = ['q'];
    if (e.relleno) partes.push(`${rgb(e.relleno).map(num).join(' ')} rg`);
    if (e.borde) partes.push(`${rgb(e.borde).map(num).join(' ')} RG ${num(e.grosor ?? 0.6)} w`);
    const r = Math.min(e.radio ?? 0, w / 2, h / 2);
    const Y = this.y(y + h);
    if (r > 0) {
      const k = r * 0.5523;
      partes.push(
        `${num(x + r)} ${num(Y)} m ${num(x + w - r)} ${num(Y)} l ${num(x + w - r + k)} ${num(Y)} ${num(x + w)} ${num(Y + r - k)} ${num(x + w)} ${num(Y + r)} c`,
        `${num(x + w)} ${num(Y + h - r)} l ${num(x + w)} ${num(Y + h - r + k)} ${num(x + w - r + k)} ${num(Y + h)} ${num(x + w - r)} ${num(Y + h)} c`,
        `${num(x + r)} ${num(Y + h)} l ${num(x + r - k)} ${num(Y + h)} ${num(x)} ${num(Y + h - r + k)} ${num(x)} ${num(Y + h - r)} c`,
        `${num(x)} ${num(Y + r)} l ${num(x)} ${num(Y + r - k)} ${num(x + r - k)} ${num(Y)} ${num(x + r)} ${num(Y)} c h`,
      );
    } else partes.push(`${num(x)} ${num(Y)} ${num(w)} ${num(h)} re`);
    partes.push(e.relleno && e.borde ? 'B' : e.relleno ? 'f' : 'S', 'Q');
    this.op(partes.join(' '));
  }

  linea(x1: number, y1: number, x2: number, y2: number, color = '#c9c6c0', grosor = 0.6): void {
    this.op(`q ${rgb(color).map(num).join(' ')} RG ${num(grosor)} w ${num(x1)} ${num(this.y(y1))} m ${num(x2)} ${num(this.y(y2))} l S Q`);
  }

  circulo(cx: number, cy: number, r: number, e: { relleno?: string; borde?: string; grosor?: number } = {}): void {
    const k = r * 0.5523;
    const Y = this.y(cy);
    const partes = ['q'];
    if (e.relleno) partes.push(`${rgb(e.relleno).map(num).join(' ')} rg`);
    if (e.borde) partes.push(`${rgb(e.borde).map(num).join(' ')} RG ${num(e.grosor ?? 0.8)} w`);
    partes.push(
      `${num(cx + r)} ${num(Y)} m`,
      `${num(cx + r)} ${num(Y + k)} ${num(cx + k)} ${num(Y + r)} ${num(cx)} ${num(Y + r)} c`,
      `${num(cx - k)} ${num(Y + r)} ${num(cx - r)} ${num(Y + k)} ${num(cx - r)} ${num(Y)} c`,
      `${num(cx - r)} ${num(Y - k)} ${num(cx - k)} ${num(Y - r)} ${num(cx)} ${num(Y - r)} c`,
      `${num(cx + k)} ${num(Y - r)} ${num(cx + r)} ${num(Y - k)} ${num(cx + r)} ${num(Y)} c h`,
      e.relleno && e.borde ? 'B' : e.relleno ? 'f' : 'S',
      'Q',
    );
    this.op(partes.join(' '));
  }

  /** una imagen JPEG (bytes tal cual) en el rectángulo dado */
  imagen(jpeg: Uint8Array, wpx: number, hpx: number, x: number, y: number, w: number, h: number): void {
    let i = this.imagenes.findIndex((m) => m.bytes === jpeg);
    if (i < 0) i = this.imagenes.push({ bytes: jpeg, w: wpx, h: hpx }) - 1;
    this.usadas[this.actual].add(i);
    this.op(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(this.y(y + h))} cm /Im${i} Do Q`);
  }

  /** el archivo entero */
  bytes(info: { titulo?: string; autor?: string } = {}): Uint8Array {
    const trozos: Uint8Array[] = [];
    const desplaz: number[] = [];
    let largo = 0;
    const enc = (s: string): Uint8Array => Uint8Array.from(winAnsi(s));
    const poner = (b: Uint8Array): void => {
      trozos.push(b);
      largo += b.length;
    };
    const objeto = (n: number, cuerpo: string | Uint8Array[]): void => {
      desplaz[n] = largo;
      poner(enc(`${n} 0 obj\n`));
      if (typeof cuerpo === 'string') poner(enc(cuerpo));
      else cuerpo.forEach(poner);
      poner(enc('\nendobj\n'));
    };
    poner(enc('%PDF-1.4\n'));
    poner(Uint8Array.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // marca de archivo binario

    // 1 catálogo · 2 páginas · 3 y 4 fuentes · 5 información · luego imágenes, y por cada página su objeto y su contenido
    const nImg = this.imagenes.length;
    const primeraImg = 6;
    const primeraPag = primeraImg + nImg;
    const idsPag = this.paginas.map((_, i) => primeraPag + i * 2);
    objeto(1, '<< /Type /Catalog /Pages 2 0 R >>');
    objeto(2, `<< /Type /Pages /Kids [${idsPag.map((n) => `${n} 0 R`).join(' ')}] /Count ${idsPag.length} >>`);
    objeto(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    objeto(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    objeto(5, `<< /Title ${cadena(info.titulo ?? '')} /Author ${cadena(info.autor ?? '')} /Producer ${cadena('Estética facial 3D')} >>`);
    this.imagenes.forEach((m, i) =>
      objeto(primeraImg + i, [
        enc(`<< /Type /XObject /Subtype /Image /Width ${m.w} /Height ${m.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${m.bytes.length} >>\nstream\n`),
        m.bytes,
        enc('\nendstream'),
      ]),
    );
    this.paginas.forEach((ops, i) => {
      const imgs = [...this.usadas[i]].map((k) => `/Im${k} ${primeraImg + k} 0 R`).join(' ');
      objeto(
        idsPag[i],
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(A4.ancho)} ${num(A4.alto)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${imgs} >> >> /Contents ${idsPag[i] + 1} 0 R >>`,
      );
      const contenido = enc(ops.join('\n'));
      objeto(idsPag[i] + 1, [enc(`<< /Length ${contenido.length} >>\nstream\n`), contenido, enc('\nendstream')]);
    });
    const total = primeraPag + this.paginas.length * 2;
    const xref = largo;
    let tabla = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let n = 1; n < total; n++) tabla += `${String(desplaz[n]).padStart(10, '0')} 00000 n \n`;
    poner(enc(`${tabla}trailer\n<< /Size ${total} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
    const out = new Uint8Array(largo);
    let o = 0;
    for (const t of trozos) {
      out.set(t, o);
      o += t.length;
    }
    return out;
  }
}
