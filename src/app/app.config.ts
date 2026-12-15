import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withHashLocation } from '@angular/router';
import { Estetica } from './figuras/estetica/estetica';

// Una sola pantalla. El router solo hace falta porque el componente trae un enlace «volver» (en esta demo va oculto, ver styles.css);
// con # en la dirección se puede servir desde cualquier carpeta (GitHub Pages) sin reglas de reescritura.
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      [
        { path: '', component: Estetica },
        // herramienta para regenerar las anclas de la cabeza (docs/05-modelo-3d.md)
        { path: 'anclar', loadComponent: () => import('./anclar-pagina').then((m) => m.AnclarPagina) },
        { path: '**', redirectTo: '' },
      ],
      withHashLocation(),
    ),
  ],
};
