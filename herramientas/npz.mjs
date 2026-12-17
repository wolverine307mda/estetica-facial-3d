// Lee los .npz de NumPy (un zip de matrices .npy) sin Python: para preparar la cabeza base con Node.
import fs from 'node:fs';
import zlib from 'node:zlib';

/** Abre un .npz: devuelve una función que da cada matriz por su nombre ({ forma, datos }) y la lista de nombres. */
export function abrirNpz(ruta) {
  const b = fs.readFileSync(ruta);
  let fin = b.length - 22;
  while (fin >= 0 && b.readUInt32LE(fin) !== 0x06054b50) fin--;
  if (fin < 0) throw new Error('No es un zip');
  let n = b.readUInt16LE(fin + 10), o = b.readUInt32LE(fin + 16);
  const entradas = new Map();
  for (; n > 0; n--) {
    if (b.readUInt32LE(o) !== 0x02014b50) throw new Error('Índice del zip estropeado');
    const metodo = b.readUInt16LE(o + 10), largo = b.readUInt32LE(o + 20), ln = b.readUInt16LE(o + 28), le = b.readUInt16LE(o + 30), lc = b.readUInt16LE(o + 32);
    entradas.set(b.toString('utf8', o + 46, o + 46 + ln).replace(/\.npy$/, ''), { metodo, largo, en: b.readUInt32LE(o + 42) });
    o += 46 + ln + le + lc;
  }
  const leer = (nombre) => {
    const e = entradas.get(nombre);
    if (!e) throw new Error(`El archivo no trae «${nombre}»`);
    const ini = e.en + 30 + b.readUInt16LE(e.en + 26) + b.readUInt16LE(e.en + 28);
    const crudo = b.subarray(ini, ini + e.largo);
    return npy(e.metodo === 8 ? zlib.inflateRawSync(crudo) : crudo);
  };
  return { nombres: [...entradas.keys()], leer };
}

function npy(d) {
  const v = d[6];
  const largo = v === 1 ? d.readUInt16LE(8) : d.readUInt32LE(8);
  const ini = v === 1 ? 10 : 12;
  const cab = d.toString('latin1', ini, ini + largo);
  const tipo = /'descr':\s*'([^']+)'/.exec(cab)[1];
  if (/'fortran_order':\s*True/.test(cab)) throw new Error('Matriz por columnas: no está previsto');
  const forma = /'shape':\s*\(([^)]*)\)/.exec(cab)[1].split(',').map((s) => s.trim()).filter(Boolean).map(Number);
  const total = forma.reduce((a, x) => a * x, 1);
  const p = Buffer.from(d.subarray(ini + largo)); // copia: así queda alineado
  const ab = p.buffer.slice(p.byteOffset, p.byteOffset + p.byteLength);
  const T = { '<f4': Float32Array, '<f8': Float64Array, '<i4': Int32Array, '<u4': Uint32Array, '<i2': Int16Array, '<u2': Uint16Array, '|i1': Int8Array, '|u1': Uint8Array, '|b1': Uint8Array }[tipo];
  if (T) return { forma, datos: new T(ab, 0, total) };
  if (tipo === '<i8') return { forma, datos: Float64Array.from(new BigInt64Array(ab, 0, total), Number) };
  const u = /^<U(\d+)$/.exec(tipo);
  if (u) {
    const k = +u[1], c = new Uint32Array(ab, 0, total * k);
    return { forma, datos: Array.from({ length: total }, (_, i) => String.fromCodePoint(...Array.from(c.subarray(i * k, (i + 1) * k)).filter(Boolean))) };
  }
  throw new Error(`Tipo de matriz no previsto: ${tipo}`);
}
