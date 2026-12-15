// Lo que comparten todas las figuras 3D: si giran solas cuando nadie las toca (se recuerda en este navegador) y si el sistema pide
// menos movimiento.

const CLAVE_GIRO = 'estetica-facial-giro';

/** true si las figuras giran solas; de serie sí, hasta que se pausa */
export function leerGiroSolo(): boolean {
  try {
    return localStorage.getItem(CLAVE_GIRO) !== '0';
  } catch {
    return true;
  }
}

export function guardarGiroSolo(si: boolean): void {
  try {
    localStorage.setItem(CLAVE_GIRO, si ? '1' : '0');
  } catch {
    /* sin almacenamiento (modo privado): se queda para esta visita */
  }
}

export const menosMovimiento = (): boolean =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Iconos de los botones de giro: el que se ve es lo que hará al pulsarlo */
export const ICONO_PAUSA = 'M8 5v14M16 5v14';
export const ICONO_GIRAR = 'M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5';
