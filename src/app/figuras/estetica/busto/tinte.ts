import type * as THREE from 'three';

// El tinte de las zonas: lo que se añade al sombreador de un material para pintar la zona elegida, la que hay bajo el puntero, las de una
// búsqueda y las del plan. Lo llevan igual la porcelana y el busto del paciente (los atributos los pone superficie.ts).

export interface UniTinte {
  /** 0 = sin teñir ninguna zona (para el retrato) */
  uZonas: { value: number };
  uTiempo: { value: number };
  uAcento: { value: THREE.Color };
  uPlan: { value: number };
}

export function tenir(s: { uniforms: object; vertexShader: string; fragmentShader: string }, uni: UniTinte, conFilo = true): void {
  Object.assign(s.uniforms, uni);
  s.vertexShader = s.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      attribute float aSel;
      attribute float aHover;
      attribute float aPeso;
      attribute float aFuerza;
      attribute float aPlan;
      attribute vec3 aPlanCol;
      varying float vSel;
      varying float vHover;
      varying float vPeso;
      varying float vFuerza;
      varying float vPlan;
      varying vec3 vPlanCol;`,
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vSel = aSel; vHover = aHover; vPeso = aPeso; vFuerza = aFuerza; vPlan = aPlan; vPlanCol = aPlanCol;`,
    );
  s.fragmentShader = s.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      uniform float uZonas;
      uniform float uTiempo;
      uniform vec3 uAcento;
      uniform float uPlan;
      varying float vPlan;
      varying vec3 vPlanCol;
      varying float vSel;
      varying float vHover;
      varying float vPeso;
      varying float vFuerza;
      // dentro (> 0) o fuera, con el borde suavizado justo un píxel: nítido pero sin dientes
      float dentro(float d) { float e = max(fwidth(d), 1e-4); return smoothstep(-e, e, d); }`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      diffuseColor.rgb = mix(diffuseColor.rgb, vPlanCol, dentro(vPlan) * uPlan * 0.6);
      float pulso = 0.5 + 0.5 * sin(uTiempo * 2.6);
      float w = uZonas * max(max(dentro(vSel) * (0.78 + 0.22 * pulso), dentro(vHover) * 0.5), dentro(vPeso) * vFuerza * 0.82);
      diffuseColor.rgb = mix(diffuseColor.rgb, uAcento, w * 0.6);
      totalEmissiveRadiance += uAcento * w * 0.16;
      ${conFilo ? `// un filo de luz en el contorno, como en las fotos de estudio
      float filo = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);
      totalEmissiveRadiance += vec3(0.05, 0.055, 0.065) * filo;` : ''}`,
    );
}
