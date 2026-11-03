// Bundle docx + exceljs + pptxgenjs + pdf-lib into one minified ESM file, plus pdf.js for Chrome pages.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(ROOT, 'vendor', 'engine.mjs');
await build({
  entryPoints: [path.join(ROOT, 'vendor', 'entry.mjs')],
  outfile: out,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
  // Some libraries use require() for Node built-ins; give ESM a require.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
// pdf.js as one plain script for Chrome pages (no modules, no worker file).
await build({
  entryPoints: [path.join(ROOT, 'vendor', 'pdf-entry.mjs')],
  outfile: path.join(ROOT, 'vendor', 'pdf.browser.js'),
  bundle: true, platform: 'browser', format: 'iife', target: 'chrome110', minify: true, legalComments: 'none', logLevel: 'warning',
});
const size = fs.statSync(out).size;
const versions = Object.fromEntries(['docx', 'exceljs', 'pptxgenjs', 'pdf-lib', 'qrcode-generator', 'pdfjs-dist'].map((p) => [p, JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', p, 'package.json'), 'utf8')).version]));
fs.writeFileSync(path.join(ROOT, 'vendor', 'versions.json'), JSON.stringify(versions, null, 2) + '\n');
console.log(JSON.stringify({ ok: true, file: path.relative(ROOT, out), mb: +(size / 1048576).toFixed(2), versions }));
