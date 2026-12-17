// Cómo se pasa de la luz calculada al color de la pantalla en el busto del paciente. Los revelados de serie (ACES, Neutral) están hechos para escenas
// enteras y tuercen los tonos oscuros: un pelo castaño salía rojizo. Aquí lo que cabe en la pantalla se deja como está —la piel sale del color de la
// foto— y solo se recogen los brillos que se pasan. El remate de los brillos es el del «PBR Neutral» de Khronos, sin su ajuste de las sombras.

const REVELAR = `
  vec3 revelar(vec3 c) {
    const float DESDE = 0.82;
    float pico = max(c.r, max(c.g, c.b));
    if (pico < DESDE) return c;
    float d = 1.0 - DESDE, nuevo = 1.0 - d * d / (pico + d - DESDE);
    c *= nuevo / pico;
    return mix(c, vec3(nuevo), 1.0 - 1.0 / (0.12 * (pico - nuevo) + 1.0));
  }`;

/** Cambia el revelado de un material, sea cual sea el de la escena. Se llama dentro de su onBeforeCompile, después de los demás cambios. */
export function conRevelado(s: { fragmentShader: string }): void {
  s.fragmentShader = s.fragmentShader
    .replace('void main() {', `${REVELAR}\nvoid main() {`)
    .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = revelar(gl_FragColor.rgb);');
}
