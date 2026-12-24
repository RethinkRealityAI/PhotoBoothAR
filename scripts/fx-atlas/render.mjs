/** Render the burst sprite sheets: `node scripts/fx-atlas/render.mjs`, then
 *  `python3 scripts/fx-atlas/light.py` for the light sheet (fire, bubble, glints, snow). */
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '../../public/fx');
const tmp = mkdtempSync(join(tmpdir(), 'fx-'));
const js = await build({ entryPoints: [join(here, 'scene.js')], bundle: true, write: false, format: 'iife', logLevel: 'error' });
const b = await chromium.launch({ ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage();
p.on('pageerror', (e) => { console.error(e); process.exitCode = 1; });
await p.setContent('<body></body>');
await p.addScriptTag({ content: js.outputFiles[0].text });
const res = await p.evaluate(() => window.renderAtlases());
await b.close();
for (const [k, v] of Object.entries(res)) {
  const png = join(tmp, `${k}.png`);
  writeFileSync(png, Buffer.from(v.split(',')[1], 'base64'));
  execFileSync('python3', ['-c', 'import sys;from PIL import Image;Image.open(sys.argv[1]).save(sys.argv[2],quality=84,alpha_quality=90,method=6)', png, join(out, `${k}.webp`)]);
}
console.log('wrote', out);
