// Ejecuta un .ts de esta carpeta con Node, usando los mismos módulos que la web (los empaqueta antes con el esbuild de node_modules):
//   node herramientas/correr.mjs hacer-busto.ts <argumentos>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(AQUI, '..');
const { build } = createRequire(path.join(WEB, 'package.json'))('esbuild');
const [, , guion, ...args] = process.argv;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'figuras-'));
const sal = path.join(tmp, 'guion.mjs');
await build({ entryPoints: [path.resolve(AQUI, guion)], bundle: true, platform: 'node', format: 'esm', outfile: sal, nodePaths: [path.join(WEB, 'node_modules')], sourcemap: 'inline', logLevel: 'error' });
try {
  const m = await import(pathToFileURL(sal).href);
  await m.default(args, { raiz: WEB });
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
