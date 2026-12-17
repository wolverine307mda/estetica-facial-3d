import type { Busto } from './tipos';

// El busto del paciente se queda en este navegador (IndexedDB: en localStorage no cabe). Son fotos de una persona: no sale de aquí y «Quitar»
// lo borra de verdad.

const BD = 'estetica-facial';
const ALMACEN = 'busto';
const CLAVE = 'ultimo';

function abrir(): Promise<IDBDatabase> {
  return new Promise((si, no) => {
    const p = indexedDB.open(BD, 1);
    p.onupgradeneeded = () => p.result.createObjectStore(ALMACEN);
    p.onsuccess = () => si(p.result);
    p.onerror = () => no(p.error ?? new Error('No se puede guardar en este navegador'));
    p.onblocked = () => no(new Error('El almacenamiento está ocupado en otra pestaña'));
  });
}

async function con<T>(modo: IDBTransactionMode, f: (a: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const bd = await abrir();
  try {
    return await new Promise<T>((si, no) => {
      const t = bd.transaction(ALMACEN, modo);
      const p = f(t.objectStore(ALMACEN));
      // al escribir vale cuando la transacción acaba, no antes: si no cabe, se sabe al final
      t.oncomplete = () => si(p.result);
      t.onerror = t.onabort = () => no(t.error ?? p.error ?? new Error('No se pudo guardar'));
    });
  } finally {
    bd.close();
  }
}

export const guardarBusto = (b: Busto): Promise<unknown> => con('readwrite', (a) => a.put(b, CLAVE));
export const borrarBusto = (): Promise<unknown> => con('readwrite', (a) => a.delete(CLAVE));

/** El último busto guardado; null si no hay o si es de una versión que ya no se entiende (y entonces se borra). */
export async function leerBusto(): Promise<Busto | null> {
  const b = (await con('readonly', (a) => a.get(CLAVE) as IDBRequest<Busto | undefined>)) ?? null;
  if (!b) return null;
  if (b.v === 1 && b.pos?.length && b.fin?.length && b.mechones && b.color) return b;
  await borrarBusto();
  return null;
}
