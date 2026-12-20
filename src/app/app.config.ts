import { provideHttpClient, withFetch } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withHashLocation } from '@angular/router';
import { Estetica } from './figuras/estetica/estetica';

// Una sola pantalla. El router solo hace falta porque el componente trae un enlace «volver» (en esta demo va oculto, ver styles.css);
// con # en la dirección se puede servir desde cualquier carpeta (GitHub Pages) sin reglas de reescritura.
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withFetch()), // la captura lo pide para subir las fotos a un servidor propio; de serie no hay ninguno (entorno.ts) y no se usa
    provideRouter(
      [
        { path: '', component: Estetica },
        { path: '**', redirectTo: '' },
      ],
      withHashLocation(),
    ),
  ],
};
