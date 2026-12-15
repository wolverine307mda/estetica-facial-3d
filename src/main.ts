import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfig } from './app/app.config';

// el modo día/noche guardado, antes de pintar nada (si no hay nada guardado, el del sistema)
try {
  const guardado = localStorage.getItem('estetica-facial-modo');
  const oscuro = guardado ? guardado === 'dark' : !matchMedia('(prefers-color-scheme: light)').matches;
  document.documentElement.dataset['mode'] = oscuro ? 'dark' : 'light';
} catch {
  /* sin almacenamiento: noche */
}

bootstrapApplication(App, appConfig).catch((err) => console.error(err));
