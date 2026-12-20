import { calidad, esPotente } from './calidad';

describe('la calidad según el equipo', () => {
  it('solo un PC que dice tener 8 GB hace la piel a 4096; el móvil o quien no lo dice, se queda en 2048', () => {
    expect(esPotente({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', deviceMemory: 8 })).toBe(true);
    expect(esPotente({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', deviceMemory: 4 })).toBe(false);
    expect(esPotente({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Safari/605' })).toBe(false);
    expect(esPotente({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile/15E148', deviceMemory: 8 })).toBe(false);
    expect(esPotente({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile', deviceMemory: 8 })).toBe(false);
    expect(calidad(true).lado).toBe(4096);
    expect(calidad(false)).toEqual({ lado: 2048, altoCara: 950, largoFoto: 3200 });
  });
});
