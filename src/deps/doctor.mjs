// Dependency check, with optional install of a headless Chrome.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findChrome, findOptional, HOME_DIR } from './locate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export async function doctor({ install = false } = {}) {
  const report = { ok: true, node: process.version, items: [] };
  const item = (name, ok, detail, fix, optional = false) => { report.items.push({ name, ok, detail, fix, optional }); if (!ok && !optional) report.ok = false; };

  const major = +process.versions.node.split('.')[0];
  item('node', major >= 18, process.version, major >= 18 ? undefined : 'install Node.js 18 or newer');

  let chrome = findChrome();
  if (!chrome && install) {
    const dir = path.join(HOME_DIR, 'browsers');
    fs.mkdirSync(dir, { recursive: true });
    const r = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['-y', '@puppeteer/browsers@2', 'install', 'chrome-headless-shell@stable', '--path', dir], { encoding: 'utf8', timeout: 600000 });
    if (r.status !== 0) report.installLog = (r.stderr || r.stdout || '').slice(-800);
    chrome = findChrome();
  }
  item('chrome', !!chrome, chrome || 'not found', chrome ? undefined : 'run doctor with install=true, or set OPSCODE_DOC_CHROME to a Chrome/Chromium path (needed for PDF and images)');

  // The bundled document libraries (Word, Excel, PowerPoint, PDF tools).
  let engine = null;
  try {
    const m = await import(path.join(ROOT, 'vendor', 'engine.mjs'));
    engine = ['docx', 'ExcelJS', 'PptxGenJS', 'pdflib'].filter((k) => m[k]);
  } catch (e) { report.engineError = String(e.message || e).slice(0, 300); }
  const pdfjs = fs.existsSync(path.join(ROOT, 'vendor', 'pdf.browser.js'));
  item('pdf.js', pdfjs, pdfjs ? 'vendor/pdf.browser.js (reading PDFs)' : 'vendor/pdf.browser.js missing', pdfjs ? undefined : 'reinstall the agent (in a checkout run npm run build:vendor)');
  item('engine', engine?.length === 4, engine ? `vendor/engine.mjs: ${engine.join(', ')}` : 'vendor/engine.mjs missing', engine?.length === 4 ? undefined : 'reinstall the agent (the release includes vendor/engine.mjs; in a checkout run npm run build:vendor)');

  const fonts = fs.existsSync(path.join(ROOT, 'fonts')) ? fs.readdirSync(path.join(ROOT, 'fonts')).filter((f) => f.endsWith('.woff2')) : [];
  item('fonts', fonts.length >= 8, `${fonts.length} bundled font files`, fonts.length >= 8 ? undefined : 'reinstall the agent');

  const opt = findOptional();
  item('libreoffice', !!opt.libreoffice, opt.libreoffice || 'not found (optional: exact DOCX/PPTX/XLSX → PDF and real previews)', undefined, true);
  item('poppler', !!(opt.pdftotext && opt.pdftoppm), opt.pdftotext ? 'pdftotext/pdftoppm found' : 'not found (optional: faster PDF reading)', undefined, true);

  report.home = HOME_DIR;
  return report;
}
