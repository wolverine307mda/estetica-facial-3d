import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';

const REPO = 'https://github.com/wolverine307mda/estetica-facial-3d';
const CLAVE_PLAN = 'estetica-facial-plan-v1';

// El marco de la demo: una barra con el nombre, el modo día/noche, cargar un plan de ejemplo y el enlace al código. Todo lo demás es
// el componente <app-estetica>, igual que se usaría dentro de otra aplicación.
@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="barra">
      <div class="marca">
        <img src="favicon.svg" alt="" width="28" height="28" />
        <span><strong>Estética facial 3D</strong><small>Demo de código abierto</small></span>
      </div>
      <nav>
        <button type="button" (click)="ejemplo()" [disabled]="cargando()" title="Carga un plan de tratamiento de prueba (sustituye el que haya)">
          Plan de ejemplo
        </button>
        <button type="button" class="redondo" (click)="cambiarModo()" [attr.aria-label]="oscuro() ? 'Pasar a modo día' : 'Pasar a modo noche'">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path [attr.d]="oscuro() ? sol : luna" />
          </svg>
        </button>
        <a class="redondo" [href]="repo" target="_blank" rel="noopener" aria-label="Código en GitHub">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 19c-4 1.5-4-2-6-2.5M15 21v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.3 4.3 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6.2 0C6.6 2.8 5.6 3.1 5.6 3.1a4.3 4.3 0 0 0-.1 3.2A4.6 4.6 0 0 0 4.2 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" />
          </svg>
        </a>
      </nav>
    </header>
    <main>
      <router-outlet />
    </main>
  `,
  styles: `
    :host {
      display: block;
      max-width: 1920px;
      margin: 0 auto;
      padding: 12px max(16px, env(safe-area-inset-right)) 24px max(16px, env(safe-area-inset-left));
    }
    .barra {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }
    .marca {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .marca span {
      display: grid;
      line-height: 1.15;
    }
    .marca strong {
      font-size: 15px;
      font-weight: 600;
    }
    .marca small {
      font-size: 12px;
      color: var(--soft);
    }
    nav {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    button,
    a {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 40px;
      padding: 0 14px;
      border-radius: 999px;
      border: 1px solid var(--vidrio-borde);
      background: var(--vidrio);
      color: var(--texto);
      font: 500 13px/1 var(--font-text);
      text-decoration: none;
      white-space: nowrap;
      cursor: pointer;
    }
    .redondo {
      width: 40px;
      padding: 0;
    }
    svg {
      width: 19px;
      height: 19px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.7;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    @media (max-width: 480px) {
      .marca small {
        display: none;
      }
      .marca strong {
        font-size: 14px;
      }
      nav button:not(.redondo) {
        padding: 0 12px;
      }
    }
    /* en los móviles más estrechos solo cabe el logotipo */
    @media (max-width: 400px) {
      .marca span {
        display: none;
      }
    }
  `,
})
export class App {
  protected readonly repo = REPO;
  protected readonly oscuro = signal(document.documentElement.dataset['mode'] !== 'light');
  protected readonly cargando = signal(false);
  protected readonly sol = 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z';
  protected readonly luna = 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z';

  protected cambiarModo(): void {
    const oscuro = !this.oscuro();
    this.oscuro.set(oscuro);
    document.documentElement.dataset['mode'] = oscuro ? 'dark' : 'light';
    try {
      localStorage.setItem('estetica-facial-modo', oscuro ? 'dark' : 'light');
    } catch {
      /* sin almacenamiento */
    }
  }

  /** baja el plan de ejemplo, lo deja como plan en curso y recarga (el componente lo lee al arrancar) */
  protected async ejemplo(): Promise<void> {
    if (!confirm('¿Cargar el plan de ejemplo? Sustituye el plan que tengas dibujado.')) return;
    this.cargando.set(true);
    try {
      const plan = await (await fetch('ejemplos/plan-ejemplo.json')).json();
      localStorage.setItem(CLAVE_PLAN, JSON.stringify(plan));
      location.reload();
    } catch {
      alert('No se pudo cargar el plan de ejemplo.');
      this.cargando.set(false);
    }
  }
}
