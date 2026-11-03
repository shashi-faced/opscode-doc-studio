// Tools exposed to the agent. Each returns { ok, text, imageFile?, files?, data? };
// "text" is short and always tells the model the next step.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateFile, loadSpec } from './schema/validate.mjs';
import { catalogDoc, templateDoc, resolveTemplate } from './docs.mjs';
import { TEMPLATES } from './templates/index.mjs';
import { KINDS } from './schema/spec.mjs';
import { doctor } from './deps/doctor.mjs';

const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function issueLines(issues) {
  const errors = issues.filter((i) => i.severity === 'error');
  const warns = issues.filter((i) => i.severity !== 'error');
  const lines = [];
  if (errors.length) { lines.push(`${errors.length} problem(s) to fix in the spec, then preview again:`); errors.forEach((e, i) => lines.push(`${i + 1}. ${e.where}: ${e.problem}. FIX: ${e.fix}`)); }
  if (warns.length) { lines.push(`${warns.length} note(s):`); warns.forEach((w) => lines.push(`- ${w.where}: ${w.problem}${w.fix ? ` (${w.fix})` : ''}`)); }
  return lines;
}

/** Errors from render() (invalid spec, missing Chrome …) as a tool result. */
function renderError(e) {
  if (e.details?.errors) return { ok: false, text: `The spec has errors. Fix each one, then try again:\n${e.details.errors.map((x, i) => `${i + 1}. ${x.path || '(spec)'}: ${x.problem}. FIX: ${x.fix}`).join('\n')}`, data: e.details };
  return { ok: false, text: `${e.message}${e.fix ? `\nFIX: ${e.fix}` : ''}` };
}

/** All tools; only "ready" ones are given to the model by this engine version. */
export const ALL_TOOLS = [
  { ready: true, name: 'doc_templates', description: 'List document templates, or get one template\'s fields and a complete example spec to copy. Call this first.', parameters: { type: 'object', properties: { template: { type: 'string', description: 'template name, e.g. invoice, resume, report, pitch-deck, budget, social-post (omit to list all)' }, kind: { type: 'string', description: 'optional: document, presentation, spreadsheet, image or text' } } } },
  { ready: true, name: 'doc_validate', description: 'Check a document spec JSON file. Returns errors, each with an exact fix, and warnings. Run after every edit until it says OK.', parameters: { type: 'object', properties: { spec: { type: 'string', description: 'path to the spec .json file' } }, required: ['spec'] } },
  { ready: true, name: 'doc_preview', description: 'Lay out the document without saving files and report problems (overflow, empty pages, wrong totals) with fixes, plus a picture of every page.', parameters: { type: 'object', properties: { spec: { type: 'string', description: 'path to the spec .json file' }, real: { type: 'boolean', description: 'optional: true opens the real Word/PowerPoint/Excel files in LibreOffice and shows those pages (slower; only if LibreOffice is installed)' } }, required: ['spec'] } },
  { ready: true, name: 'doc_render', description: 'Build the files (pdf, docx, xlsx, pptx, png, jpg …) from a valid spec. Returns the file paths.', parameters: { type: 'object', properties: { spec: { type: 'string', description: 'path to the spec .json file' }, output: { type: 'string', description: 'optional: formats to build, e.g. "pdf,docx" (default: the spec\'s output)' }, out: { type: 'string', description: 'optional: output path without extension' } }, required: ['spec'] } },
  { ready: true, name: 'doc_read', description: 'Read an existing PDF, Word, Excel, PowerPoint, CSV, Markdown, HTML or image file: returns its text/tables (paged) and saves a draft spec you can edit and render again.', parameters: { type: 'object', properties: { path: { type: 'string', description: 'file to read' }, pages: { type: 'string', description: 'optional pages or slides, e.g. "1-3" (PDF, PowerPoint)' }, sheet: { type: 'string', description: 'optional sheet name (Excel)' }, max_chars: { type: 'number', description: 'optional text limit (default 12000)' } }, required: ['path'] } },
  { ready: true, name: 'doc_convert', description: 'Convert files: md/txt/html/docx/pptx/xlsx/csv/pdf → pdf, docx, md, txt, png, xlsx, csv; images ↔ png/jpg/webp (resize/compress); several images → one PDF; PDF → page images; merge PDFs; keep some PDF pages; add page numbers or a watermark.', parameters: { type: 'object', properties: { input: { type: 'string', description: 'input file, or several separated by commas (to merge PDFs or put images in one PDF)' }, to: { type: 'string', description: 'target format, e.g. pdf, docx, xlsx, csv, png, jpg, webp, md' }, out: { type: 'string', description: 'optional output path' }, pages: { type: 'string', description: 'optional pages, e.g. "1-3,5" (PDF → images, or keep only these PDF pages)' }, width: { type: 'number', description: 'optional width in pixels for images' }, quality: { type: 'number', description: 'optional 1-100 for jpg/webp (default 85)' }, watermark: { type: 'string', description: 'optional watermark text for PDFs, e.g. DRAFT' }, page_numbers: { type: 'boolean', description: 'optional: add page numbers to a PDF' } }, required: ['input', 'to'] } },
  { ready: true, name: 'doc_capture', description: 'Save a web page or local app (http/https URL or local .html file) as a full-page screenshot (.png/.jpg) or a PDF.', parameters: { type: 'object', properties: { url: { type: 'string', description: 'https://… , http://localhost:3000 or a local .html path' }, out: { type: 'string', description: 'output .png, .jpg or .pdf path' }, width: { type: 'number', description: 'optional browser width in px (default 1280; 390 for a phone view)' }, full_page: { type: 'boolean', description: 'optional: false = only the first screen (default true)' } }, required: ['url', 'out'] } },
];

/** Tool definitions for the app (OpenAI function format body). */
export const TOOL_DEFS = ALL_TOOLS.filter((t) => t.ready).map(({ name, description, parameters }) => ({ name, description, parameters }));

function formatIssues(r) {
  const lines = [];
  if (r.errors?.length) {
    lines.push(`${r.errors.length} error(s). Fix each one with edit_file, then call doc_validate again:`);
    r.errors.forEach((e, i) => lines.push(`${i + 1}. ${e.path || '(spec)'}: ${e.problem}. FIX: ${e.fix}`));
  }
  // Placeholders and copied sample data need the user's real details; other warnings are informational.
  const ask = (r.warnings || []).filter((w) => /ask the user/.test(w.message));
  const notes = (r.warnings || []).filter((w) => !/ask the user/.test(w.message));
  if (ask.length) {
    lines.push(`${ask.length} detail(s) to get from the user before rendering (ask_question once for all of them, or remove these fields):`);
    ask.slice(0, 12).forEach((w) => lines.push(`- ${w.path || '(spec)'}: ${w.message.replace(/; ask the user.*$/, '')}`));
  }
  if (notes.length) {
    lines.push(`${notes.length} note(s) (already handled, no action needed unless you disagree):`);
    notes.slice(0, 12).forEach((w) => lines.push(`- ${w.path || '(spec)'}: ${w.message}`));
    if (notes.length > 12) lines.push(`- … ${notes.length - 12} more`);
  }
  return lines.join('\n');
}

/** doc_render with template_file: fill {{placeholders}} in the user's own docx/pptx/xlsx (and make a PDF via LibreOffice if asked). */
async function fillFromSpec(raw, specFile, params, abs) {
  const { fillTemplate, placeholders } = await import('./convert/fill.mjs');
  const dir = path.dirname(specFile);
  const tpl = path.resolve(dir, String(raw.template_file || raw.templateFile));
  if (!fs.existsSync(tpl)) return { ok: false, text: `template_file not found: ${tpl}. Give the path of the user's .docx/.pptx/.xlsx (relative to the spec file).` };
  const ext = path.extname(tpl).toLowerCase();
  const fields = raw.fields && typeof raw.fields === 'object' ? raw.fields : {};
  if (!Object.keys(fields).length) {
    let keys = [];
    try { keys = placeholders(tpl); } catch (e) { return { ok: false, text: `Could not open the template: ${e.message}` }; }
    return { ok: false, text: keys.length ? `Add "fields" to the spec with a value for each placeholder in the template: ${keys.map((k) => `"${k}"`).join(', ')}.` : 'The template has no {{placeholders}}. Ask the user to type {{name}}-style placeholders where values should go, or make a new document with a template instead.' };
  }
  const base = params.out ? abs(params.out).replace(/\.[^.]+$/, '') : path.join(dir, String(raw.file || `${path.basename(tpl, ext)}-filled`).replace(/\.[^.]+$/, ''));
  try {
    const r = fillTemplate(tpl, fields, path.resolve(dir, `${base}${ext}`));
    const files = [{ path: r.path, kind: ext.slice(1), bytes: fs.statSync(r.path).size }];
    const lines = [`Filled ${r.used.length} placeholder(s) in ${path.basename(tpl)} (its design is kept).`];
    if (r.missing.length) lines.push(`Not filled (no value given): ${r.missing.map((k) => `{{${k}}}`).join(', ')}. Add them to "fields" and render again.`);
    if (r.unused.length) lines.push(`Not in the template (ignored): ${r.unused.join(', ')}.`);
    const wantPdf = (params.output || (raw.output || []).join(',')).toString().includes('pdf');
    if (wantPdf) {
      const { convert } = await import('./convert/index.mjs');
      try { files.push(...(await convert([r.path], 'pdf')).files); } catch (e) { lines.push(`PDF not made: ${e.message}`); }
    }
    lines.push('Made:', ...files.map((f) => `- ${f.path} (${f.kind.toUpperCase()})`), 'Tell the user where the files are.');
    return { ok: true, text: lines.join('\n'), files, data: r };
  } catch (e) { return { ok: false, text: `Could not fill the template: ${e.message}` }; }
}

export async function runTool(name, params = {}, { cwd = process.cwd() } = {}) {
  const abs = (p) => (p ? path.resolve(cwd, String(p).replace(/^~(?=\/)/, process.env.HOME || '~')) : p);
  const def = ALL_TOOLS.find((t) => t.name === name);
  if (!def && name !== 'doc_doctor') return { ok: false, text: `Unknown tool "${name}". Tools: ${TOOL_DEFS.map((t) => t.name).join(', ')}` };
  if (def && !def.ready) return { ok: false, text: `${name} is not available in this version of Document Studio yet. Available: ${TOOL_DEFS.map((t) => t.name).join(', ')}.` };

  switch (name) {
    case 'doc_templates': {
      if (params.template) {
        const t = resolveTemplate(params.template);
        if (!t) return { ok: false, text: `No template like "${params.template}".\n\n${catalogDoc()}` };
        return { ok: true, text: templateDoc(t), data: { template: t, kind: TEMPLATES[t].kind } };
      }
      if (params.kind && KINDS.includes(String(params.kind).toLowerCase())) {
        const kind = String(params.kind).toLowerCase();
        const names = Object.entries(TEMPLATES).filter(([, t]) => t.kind === kind).map(([n, t]) => `- ${n}: ${t.desc}`);
        return { ok: true, text: `Templates for ${kind}:\n${names.join('\n')}\n\nNext: call doc_templates with { "template": "<name>" }.` };
      }
      return { ok: true, text: catalogDoc() };
    }
    case 'doc_validate': {
      const file = abs(params.spec);
      if (!file || !fs.existsSync(file)) return { ok: false, text: `Spec file not found: ${params.spec}. Write it first with write_file, then call doc_validate with its path.` };
      const r = validateFile(file);
      const next = TOOL_DEFS.some((t) => t.name === 'doc_preview') ? 'Next: call doc_preview.' : 'The spec is ready.';
      const head = r.ok ? `OK: ${r.spec?.template} (${r.spec?.kind}) → ${r.spec?.output?.join(', ')}. ${next}` : 'The spec has errors.';
      const issues = formatIssues(r);
      return { ok: r.ok, text: issues ? `${head}\n${issues}` : head, data: { errors: r.errors, warnings: r.warnings, template: r.spec?.template, kind: r.spec?.kind, output: r.spec?.output } };
    }
    case 'doc_preview': {
      const file = abs(params.spec);
      if (!file || !fs.existsSync(file)) return { ok: false, text: `Spec file not found: ${params.spec}.` };
      if (params.real === true || params.real === 'true') {
        const { realPreview } = await import('./render/real.mjs');
        try {
          const r = await realPreview(file);
          const errs = r.issues.filter((i) => i.severity === 'error').length;
          return { ok: true, text: [...r.lines, ...issueLines(r.issues), errs ? 'Fix the problems above in the spec, then preview again.' : 'The office files look right. Next: call doc_render.'].join('\n'), imageFile: r.contactSheet || undefined, data: { issues: r.issues } };
        } catch (e) { return renderError(e); }
      }
      const { render } = await import('./render/index.mjs');
      try {
        const r = await render(file, { preview: true });
        const lines = issueLines(r.issues);
        const errs = r.issues.filter((i) => i.severity === 'error').length;
        const head = `${r.kind === 'image' ? 'Image' : r.kind === 'presentation' ? `${r.pages} slide(s)` : `${r.pages} page(s)`} laid out (${r.spec.template}).${r.summary ? `\n${r.summary}` : ''}`;
        const next = errs ? 'Fix the problems above in the spec, then call doc_preview again.' : 'Looks good. Next: call doc_render.';
        return { ok: true, text: [head, ...lines, next].join('\n'), imageFile: r.contactSheet || undefined, data: { pages: r.pages, issues: r.issues, kind: r.kind } };
      } catch (e) { return renderError(e); }
    }
    case 'doc_render': {
      const file = abs(params.spec);
      if (!file || !fs.existsSync(file)) return { ok: false, text: `Spec file not found: ${params.spec}.` };
      // { "template_file": "letterhead.docx", "fields": {...} } fills the user's own file instead.
      let raw = null;
      try { raw = loadSpec(file); } catch { /* validated below by render() */ }
      if (raw && (raw.template_file || raw.templateFile)) return fillFromSpec(raw, file, params, abs);
      const { render } = await import('./render/index.mjs');
      const output = params.output ? String(params.output).split(/[,\s]+/).map((o) => o.trim().toLowerCase().replace(/^\./, '').replace('jpeg', 'jpg')).filter(Boolean) : undefined;
      try {
        const r = await render(file, { output, out: params.out ? abs(params.out) : undefined });
        if (!r.files.length) return { ok: false, text: ['No files were made.', ...r.skipped.map((s) => `- ${s}`)].join('\n'), data: { skipped: r.skipped } };
        const lines = [`Made ${r.files.length} file(s):`, ...r.files.map((f) => `- ${f.path} (${f.kind.toUpperCase()}${f.pages > 1 ? `, ${f.pages} pages` : f.page ? `, page ${f.page}` : ''}, ${kb(f.bytes || 0)})`)];
        if (r.computed?.invoice) lines.push(`Grand total: ${r.computed.invoice.grandTotal} (${r.computed.invoice.words})`);
        if (r.skipped.length) lines.push('Not made in this version:', ...r.skipped.map((s) => `- ${s}`));
        const errs = r.issues.filter((i) => i.severity === 'error');
        if (errs.length) lines.push(...issueLines(errs), 'The files were saved anyway; fix these and render again for a clean result.');
        lines.push('Tell the user where the files are.');
        return { ok: true, text: lines.join('\n'), imageFile: r.contactSheet || undefined, files: r.files.map(({ path: p, kind, pages, page, bytes, thumbnail }) => ({ path: p, kind, pages, page, bytes, thumbnail })), data: { pages: r.pages, issues: r.issues, skipped: r.skipped } };
      } catch (e) { return renderError(e); }
    }
    case 'doc_read': {
      const file = abs(params.path);
      if (!file || !fs.existsSync(file)) return { ok: false, text: `File not found: ${params.path}. Check the path (list the folder first if unsure).` };
      const { readFile } = await import('./read/index.mjs');
      const { launch } = await import('./render/browser.mjs');
      let browser = null;
      const base = path.basename(file, path.extname(file));
      const draftDir = path.dirname(file);
      const mediaDir = path.join(draftDir, `${base}-media`);
      try {
        const r = await readFile(file, { pages: params.pages, sheet: params.sheet, maxChars: Number(params.max_chars) || 12000, mediaDir, getBrowser: async () => (browser ||= await launch()) });
        const lines = [`${path.basename(file)}: ${r.kind}${r.info.pages ? `, ${r.info.pages} page(s)` : ''}${r.info.slides ? `, ${r.info.slides} slide(s)` : ''}${r.info.sheets ? `, sheets: ${r.info.sheets.map((s) => `${s.name} (${s.rows} rows)`).join(', ')}` : ''}${r.info.shown ? ` (showing ${params.pages})` : ''}.`];
        if (r.info.scanned) lines.push('No text layer: this looks like a scanned PDF. Its text cannot be read here; ask the user to type the key details or describe it.');
        lines.push('', r.text);
        if (r.truncated) lines.push('', `[Text cut at ${Number(params.max_chars) || 12000} characters. Ask for more with "pages" (PDF/PowerPoint), "sheet" (Excel) or a larger "max_chars".]`);
        let draft;
        if (r.spec) {
          let n = 1;
          draft = path.join(draftDir, `${base}.spec.json`);
          while (fs.existsSync(draft)) draft = path.join(draftDir, `${base}.spec-${++n}.json`);
          fs.writeFileSync(draft, JSON.stringify(r.spec, null, 2));
          lines.push('', `Draft spec saved: ${draft}`, 'To change the document: edit that spec (keep its structure), then doc_validate → doc_render. The theme replaces the original styling.');
        }
        return { ok: true, text: lines.join('\n'), data: { kind: r.kind, format: r.format, info: r.info, truncated: r.truncated, draft } };
      } catch (e) {
        return { ok: false, text: `Could not read ${path.basename(file)}: ${e.message}` };
      } finally {
        if (browser) await browser.close().catch(() => {});
      }
    }
    case 'doc_convert': {
      const inputs = String(params.input || '').split(',').map((p) => abs(p.trim())).filter(Boolean);
      if (!inputs.length) return { ok: false, text: 'Give "input" (a file path) and "to" (a format such as pdf).' };
      const missing = inputs.filter((p) => !fs.existsSync(p));
      if (missing.length) return { ok: false, text: `File not found: ${missing.join(', ')}. Check the path.` };
      const { convert, ConvertError } = await import('./convert/index.mjs');
      try {
        const r = await convert(inputs, params.to, { out: params.out ? abs(params.out) : undefined, pages: params.pages, width: params.width, quality: params.quality, watermark: params.watermark, pageNumbers: params.page_numbers === true || params.page_numbers === 'true' });
        for (const f of r.files) if (fs.existsSync(f.path)) f.bytes = fs.statSync(f.path).size;
        const lines = [`Made ${r.files.length} file(s):`, ...r.files.map((f) => `- ${f.path} (${f.kind.toUpperCase()}${f.pages > 1 ? `, ${f.pages} pages` : f.page ? `, page ${f.page}` : ''}, ${kb(f.bytes || 0)})`), ...r.notes.map((n) => `Note: ${n}`), 'Tell the user where the files are.'];
        return { ok: true, text: lines.join('\n'), files: r.files, data: { notes: r.notes } };
      } catch (e) {
        if (e instanceof ConvertError) return { ok: false, text: `${e.message}.${e.fix ? `\nFIX: ${e.fix}` : ''}` };
        return renderError(e);
      }
    }
    case 'doc_capture': {
      let url = String(params.url || '').trim();
      if (!url) return { ok: false, text: 'Give "url" (https://…, http://localhost:…, or a local .html file) and "out".' };
      if (!/^https?:\/\//i.test(url)) {
        const p = abs(url.replace(/^file:\/\//, ''));
        if (!fs.existsSync(p)) return { ok: false, text: `Not a web address and no such file: ${url}. Use a full URL like https://example.com.` };
        url = pathToFileURL(p).href;
      }
      const out = abs(params.out || 'capture.png');
      const type = (path.extname(out).slice(1) || 'png').toLowerCase().replace('jpeg', 'jpg');
      if (!['png', 'jpg', 'pdf'].includes(type)) return { ok: false, text: 'out must end in .png, .jpg or .pdf.' };
      const { launch } = await import('./render/browser.mjs');
      const browser = await launch();
      try {
        const width = Math.max(320, Math.min(3840, Number(params.width) || 1280));
        const page = await browser.newPage({ viewport: { width, height: Math.round(width * 0.62) }, deviceScaleFactor: type === 'pdf' ? 1 : 2 });
        try { await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 }); }
        catch (e) { if (!/timeout/i.test(e.message)) return { ok: false, text: `Could not open ${url}: ${e.message.split('\n')[0]}. Check the address (is the local app running?).` }; }
        await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
        fs.mkdirSync(path.dirname(out), { recursive: true });
        if (type === 'pdf') await page.pdf({ path: out, format: 'A4', printBackground: true, margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' } });
        else await page.screenshot({ path: out, fullPage: params.full_page !== false && params.full_page !== 'false', type: type === 'jpg' ? 'jpeg' : 'png', ...(type === 'jpg' ? { quality: 88 } : {}) });
        const title = await page.title().catch(() => '');
        const files = [{ path: out, kind: type, bytes: fs.statSync(out).size }];
        return { ok: true, text: `Saved ${title ? `"${title}" ` : ''}as ${out} (${type.toUpperCase()}, ${kb(files[0].bytes)}). Tell the user where the file is.`, files, imageFile: type === 'pdf' ? undefined : out };
      } finally { await browser.close().catch(() => {}); }
    }
    case 'doc_doctor': {
      const rep = await doctor({ install: !!params.install });
      const lines = rep.items.map((i) => `${i.ok ? 'ok ' : i.optional ? '-- ' : 'NO '} ${i.name}: ${i.detail}${i.fix ? ` → ${i.fix}` : ''}`);
      return { ok: rep.ok, text: lines.join('\n'), data: rep };
    }
    default:
      return { ok: false, text: `${name} is not implemented.` };
  }
}
