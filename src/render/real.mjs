// Optional "real app" preview: build the actual .docx/.pptx/.xlsx, open them in LibreOffice
// (converted to PDF), and thumbnail the pages. This catches differences between our office
// files and the HTML layout. Never required; needs LibreOffice (+ pdftoppm for pictures).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { findOptional, HOME_DIR } from '../deps/locate.mjs';
import { render, contactSheet, UserError } from './index.mjs';
import { launch } from './browser.mjs';
import { validateFile } from '../schema/validate.mjs';

const run = promisify(execFile);
const OFFICE = ['docx', 'pptx', 'xlsx'];
const APP = { docx: 'Word', pptx: 'PowerPoint', xlsx: 'Excel' };

const pdfPages = async (bin, file) => {
  try { const { stdout } = await run(bin, [file]); return +(/Pages:\s+(\d+)/.exec(stdout)?.[1] || 0); } catch { return 0; }
};

export async function realPreview(specFile) {
  const tools = findOptional();
  if (!tools.libreoffice) throw new UserError('LibreOffice is not installed, so the real-app preview is not available.', 'call doc_preview without "real" (the normal preview is enough), or install LibreOffice');
  const v = validateFile(specFile);
  if (!v.ok) throw new UserError('The spec has errors; run doc_validate and fix them first.', 'call doc_validate and fix each error', { errors: v.errors, warnings: v.warnings });
  const wanted = OFFICE.filter((o) => v.spec.output.includes(o));
  if (!wanted.length) throw new UserError(`This spec makes no Word/PowerPoint/Excel file (output: ${v.spec.output.join(', ')}).`, 'the normal doc_preview already shows exactly what the PDF/images will look like');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docstudio-real-'));
  try {
    const r = await render(specFile, { output: [...wanted, ...(wanted.includes('docx') ? ['pdf'] : [])], out: path.join(dir, 'doc') });
    const office = r.files.filter((f) => OFFICE.includes(f.kind));
    // A private LibreOffice profile, so a LibreOffice window the user has open is not disturbed.
    const profile = pathToFileURL(path.join(HOME_DIR, 'lo-profile')).href;
    const lo = path.join(dir, 'lo');
    await run(tools.libreoffice, [`-env:UserInstallation=${profile}`, '--headless', '--convert-to', 'pdf', '--outdir', lo, ...office.map((f) => f.path)], { timeout: 180000 });
    const issues = [], lines = [];
    const shots = [], labels = [];
    for (const f of office) {
      const pdf = path.join(lo, `${path.basename(f.path, path.extname(f.path))}.pdf`);
      if (!fs.existsSync(pdf)) { issues.push({ severity: 'error', where: f.kind, problem: `LibreOffice could not open the ${APP[f.kind]} file`, fix: 'report this as an engine bug with the spec' }); continue; }
      const pages = tools.pdfinfo ? await pdfPages(tools.pdfinfo, pdf) : 0;
      lines.push(`${APP[f.kind]} file opens in LibreOffice${pages ? `: ${pages} ${f.kind === 'pptx' ? 'slide' : 'page'}(s)` : ''}.`);
      // Word lays text out itself; a big difference from the PDF page count means something moved.
      if (f.kind === 'docx' && pages && r.pages && pages > r.pages + 1) issues.push({ severity: 'warning', where: 'docx', problem: `the Word file runs to ${pages} pages but the PDF has ${r.pages}`, fix: 'look at the picture; usually a large image or table moved to the next page. Smaller images or fewer rows keep them in step' });
      if (f.kind === 'pptx' && pages && pages !== r.pages) issues.push({ severity: 'warning', where: 'pptx', problem: `PowerPoint shows ${pages} slides but the layout has ${r.pages}`, fix: 'report this as an engine bug with the spec' });
      if (tools.pdftoppm) {
        const prefix = path.join(lo, `${f.kind}-p`);
        await run(tools.pdftoppm, ['-r', '40', '-png', '-l', '12', pdf, prefix], { timeout: 60000 }).catch(() => {});
        const pngs = fs.readdirSync(lo).filter((n) => n.startsWith(`${f.kind}-p`) && n.endsWith('.png')).sort((a, b) => parseInt(a.match(/(\d+)\.png$/)[1], 10) - parseInt(b.match(/(\d+)\.png$/)[1], 10));
        pngs.forEach((n, i) => { shots.push(fs.readFileSync(path.join(lo, n))); labels.push(`${APP[f.kind]} ${f.kind === 'pptx' ? 'slide' : 'page'} ${i + 1}`); });
      }
    }
    let sheet = null;
    if (shots.length) {
      const browser = await launch();
      try {
        const buf = await contactSheet(browser, shots, { cols: Math.min(4, shots.length), label: (i) => labels[i] });
        const cacheDir = path.join(HOME_DIR, 'cache', 'previews');
        fs.mkdirSync(cacheDir, { recursive: true });
        sheet = path.join(cacheDir, `real-${crypto.randomBytes(6).toString('hex')}.png`);
        fs.writeFileSync(sheet, buf);
      } finally { await browser.close().catch(() => {}); }
    }
    return { spec: r.spec, lines, issues: [...r.issues, ...issues], contactSheet: sheet };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
