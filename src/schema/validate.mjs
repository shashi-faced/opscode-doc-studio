// Validation with LLM-friendly errors: every error has a JSON path, the problem and a
// concrete fix. Warnings never block rendering.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BLOCK_TYPES, CHART_TYPES, SLIDE_LAYOUTS, SLIDE_COMMON, LIMITS, TOP_FIELDS, BRAND_FIELDS, COLUMN_TYPES, TOTAL_FUNCS, CALLOUT_TONES, CONDITIONALS } from './spec.mjs';
import { normalizeSpec } from './normalize.mjs';
import { TEMPLATES, templateFields } from '../templates/index.mjs';
import { checkFormula, formulaOrder, closest, parseRefs } from '../layout/formula.mjs';
import { resolveState, checkGstin, computeInvoice, parseNumber, formatMoney } from '../layout/locale.mjs';
import { monthIndex } from '../render/sheets/model.mjs';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const short = (v) => { const s = JSON.stringify(v); return s && s.length > 60 ? `${s.slice(0, 57)}...` : s; };

/** Read a spec file, tolerating // comments and trailing commas (small models write both). */
const EXAMPLES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'examples');

export function loadSpec(file) {
  let raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').trim();
  // Models sometimes write the spec inside a markdown ```json fence, or with a line of text around it.
  const fence = /```[\w-]*\s*\n([\s\S]*?)\n?\s*```/.exec(raw);
  if (fence) raw = fence[1].trim();
  else if (!raw.startsWith('{') && raw.includes('{')) raw = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
  try { return JSON.parse(raw); } catch {
    return JSON.parse(stripJsonNoise(raw));
  }
}

// Remove line and block comments outside strings, and trailing commas.
export function stripJsonNoise(src) {
  let out = '', i = 0, inStr = false;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (inStr) { out += c; if (c === '\\') { out += n ?? ''; i += 2; continue; } if (c === '"') inStr = false; i++; continue; }
    if (c === '"') { inStr = true; out += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { const j = src.indexOf('*/', i + 2); i = j < 0 ? src.length : j + 2; continue; }
    out += c; i++;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

export function validateFile(file) {
  let input;
  try { input = loadSpec(file); } catch (e) {
    return { ok: false, errors: [{ path: '', problem: `not valid JSON: ${e.message}`, fix: 'write the file again as plain JSON (no comments), with double quotes around keys and text' }], warnings: [] };
  }
  return validateSpec(input, { baseDir: path.dirname(path.resolve(file)) });
}

export function validateSpec(input, { baseDir = process.cwd() } = {}) {
  const warnings = [];
  const spec = normalizeSpec(input, warnings);
  const errors = [];
  const err = (p, problem, fix) => errors.push({ path: p, problem, fix });
  const warn = (p, message) => warnings.push({ path: p, message });
  const template = TEMPLATES[spec.template];
  const fields = templateFields(spec.template);

  // Unknown top-level fields: ignored, but tell the model.
  for (const k of Object.keys(spec)) {
    if (TOP_FIELDS.includes(k) || fields[k] || ['sections', 'blocks', 'slides', 'sheets'].includes(k)) continue;
    if (['invoice', 'quotation'].includes(spec.template) && ['total', 'grand_total', 'subtotal', 'tax_total', 'amount'].includes(k)) continue; // explained by the invoice check
    const sug = closest(k, [...Object.keys(fields), ...TOP_FIELDS]);
    warn(k, `unknown field, ignored${sug ? ` (did you mean "${sug}"?)` : ''}`);
  }
  if (isObj(spec.brand)) {
    for (const k of Object.keys(spec.brand)) if (!BRAND_FIELDS.includes(k)) warn(`brand.${k}`, 'unknown brand field, ignored');
    for (const k of ['color', 'accent']) if (spec.brand[k] && !/^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test(spec.brand[k]) && !/^[a-z]+$/i.test(spec.brand[k])) err(`brand.${k}`, `"${spec.brand[k]}" is not a colour`, 'use a hex colour like "#c2410c"');
    if (spec.brand.logo) checkImage(spec.brand.logo, 'brand.logo', baseDir, err);
  }

  // Template fields. Column templates (budget, sales-log …) moved "rows" into sheets[0].
  const { rows: rowsField, ...otherFields } = fields;
  checkFields(spec, template.columns ? otherFields : fields, '', { err, warn, baseDir });
  if (template.columns && rowsField) {
    const rows = spec.sheets?.[0]?.rows;
    if (!Array.isArray(rows) || rows.length === 0) err('rows', 'missing required field', `add "rows": ${rowsField.desc}`);
  }

  // Structures.
  if (spec.kind === 'document' || spec.kind === 'text' || spec.template === 'custom-image') {
    if (spec.template === 'custom' && !spec.sections && !spec.blocks) err('sections', 'the document has no content', 'add "sections": [{ "heading": "…", "blocks": [ { "type": "paragraph", "text": "…" } ] }]');
    if (Array.isArray(spec.sections)) spec.sections.forEach((s, i) => {
      if (!isObj(s)) return err(`sections[${i}]`, 'a section must be an object', 'use { "heading": "…", "blocks": [ … ] }');
      checkBlocks(s.blocks, `sections[${i}].blocks`, { err, warn, baseDir });
    });
    if (spec.blocks !== undefined) checkBlocks(spec.blocks, 'blocks', { err, warn, baseDir });
  }
  if (spec.kind === 'presentation') checkSlides(spec.slides, { err, warn, baseDir });
  if (spec.kind === 'spreadsheet' && spec.template !== 'attendance') checkSheets(spec.sheets, { err, warn });

  // Business checks.
  if (spec.template === 'invoice' || spec.template === 'quotation') checkInvoice(spec, { err, warn });
  if (spec.template === 'attendance' && spec.year !== undefined && !(isNum(spec.year) && spec.year > 1999 && spec.year < 2101)) err('year', `"${spec.year}" is not a year`, 'write a year like 2026');
  if (spec.template === 'attendance') checkAttendance(spec, { err, warn });

  checkLeftovers(spec, warn);
  return { ok: errors.length === 0, errors, warnings, spec };
}

// ── Placeholders and copied sample data ──────────────────────────────────

const PLACEHOLDER = [
  /^\s*[[<{(]\s*(add|your|enter|insert|fill|put|type|replace|tbd|todo)\b[^\]>})]*[\]>})]\s*$/i,
  /[[<]\s*(add|enter|insert|fill in|replace)\s[^\]>]{2,60}[\]>]/i,
  /^\s*(your|buyer|customer|client|seller|company|recipient)('s)?\s+(gstin|gst number|name|company|address|phone|mobile|email|contact|account( number)?|ifsc|upi( id)?|pan|website|logo|signature)\b/i,
  /\b(x{4,}|lorem ipsum|tbd|to be decided|placeholder)\b/i,
];
const SENSITIVE = /^(gstin|account|ifsc|upi|phone|email|pan|website|mobile)$/i;
const exampleCache = {};

/** Leaf strings of a spec with their paths. */
function* leaves(v, p = '') {
  if (typeof v === 'string') yield [p, v];
  else if (Array.isArray(v)) for (let i = 0; i < v.length; i++) yield* leaves(v[i], `${p}[${i}]`);
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) if (!['template', 'output', 'theme', 'kind', 'file', 'locale', 'currency'].includes(k)) yield* leaves(x, p ? `${p}.${k}` : k);
}

/**
 * Text left as a placeholder ("[Add contact details]", "Your GSTIN") would be printed in the
 * file, and details copied from the template example (its bank account, GSTIN, phone) are
 * someone else's. Both are warnings: the model should ask the user or remove the field.
 */
function checkLeftovers(spec, warn) {
  for (const [p, v] of leaves(spec)) {
    if (v.length < 120 && PLACEHOLDER.some((re) => re.test(v))) warn(p, `"${v}" looks like a placeholder and will be printed as written; ask the user for the real value (ask_question) or remove the field`);
  }
  const ex = TEMPLATES[spec.template]?.example;
  if (!ex) return;
  if (!(ex in exampleCache)) {
    try { exampleCache[ex] = JSON.parse(fs.readFileSync(path.join(EXAMPLES_DIR, ex), 'utf8')); } catch { exampleCache[ex] = null; }
  }
  // The example itself (same business/person) is not a copy of someone else's details.
  const who = (o) => [o?.brand?.name, o?.seller?.name, o?.name, o?.recipient, o?.from?.name].filter(Boolean).map((x) => String(x).toLowerCase());
  if (who(spec).some((n) => who(exampleCache[ex]).includes(n))) return;
  const sample = new Map();
  for (const [p, v] of leaves(exampleCache[ex] || {})) { const key = p.split('.').pop().replace(/\[\d+\]$/, ''); if (SENSITIVE.test(key) && v.length > 3) sample.set(v.trim().toLowerCase(), key); }
  if (!sample.size) return;
  for (const [p, v] of leaves(spec)) {
    const key = p.split('.').pop().replace(/\[\d+\]$/, '');
    if (SENSITIVE.test(key) && sample.has(v.trim().toLowerCase())) warn(p, `"${v}" is the template example's sample ${sample.get(v.trim().toLowerCase())}, not the user's; ask the user for the real one or remove it`);
  }
}

// ── Template fields ───────────────────────────────────────────────────────

function checkFields(obj, fields, base, ctx) {
  for (const [name, f] of Object.entries(fields)) {
    const p = base ? `${base}.${name}` : name;
    const v = obj?.[name];
    if (v === undefined || v === null || v === '') {
      // Slides and sheets are checked as structures, with better fixes.
      if (f.req && (f.t === 'slides' || f.t === 'sheets')) continue;
      if (f.req && f.t === 'blocks') ctx.err(p, 'missing required field', `add "${name}": [{ "heading": "…", "blocks": [ { "type": "paragraph", "text": "…" } ] }]`);
      else if (f.req) ctx.err(p, 'missing required field', `add "${name}": ${f.desc}`);
      continue;
    }
    checkValue(v, f, p, ctx);
  }
}

function checkValue(v, f, p, ctx) {
  switch (f.t) {
    case 'string':
      if (typeof v !== 'string') return ctx.err(p, `expected text, got ${short(v)}`, `write it as a string: ${f.desc}`);
      if (f.max && v.length > f.max) ctx.warn(p, `${v.length} characters; best under ${f.max} (it will be shrunk to fit)`);
      return;
    case 'text':
      if (typeof v !== 'string' && !(Array.isArray(v) && v.every((x) => typeof x === 'string'))) ctx.err(p, `expected text, got ${short(v)}`, 'write a string, or a list of paragraph strings');
      return;
    case 'number': case 'money': case 'percent':
      if (!isNum(v)) ctx.err(p, `"${v}" is not a number`, `write a plain number like ${f.t === 'percent' ? '18' : '1200'}${f.t === 'money' ? ' (no ₹ sign or commas needed)' : ''}`);
      else if (f.t === 'percent' && (v < 0 || v > 100)) ctx.err(p, `${v}% is out of range`, 'use a percent between 0 and 100, e.g. 18');
      return;
    case 'date':
      if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) ctx.warn(p, `"${v}" is not a recognised date; it will be shown as written`);
      return;
    case 'bool':
      if (typeof v !== 'boolean') ctx.err(p, `"${v}" is not true/false`, 'write true or false');
      return;
    case 'image':
      if (typeof v !== 'string') return ctx.err(p, 'expected an image path', 'write a file path like "assets/logo.png" or an https URL');
      return checkImage(v, p, ctx.baseDir, ctx.err);
    case 'enum':
      if (!f.enum.includes(v)) ctx.err(p, `"${v}" is not allowed`, `use one of: ${f.enum.join(', ')}`);
      return;
    case 'object':
      if (!isObj(v)) return ctx.err(p, `expected an object, got ${short(v)}`, `write { ${Object.keys(f.fields || {}).slice(0, 4).map((k) => `"${k}": …`).join(', ')} }`);
      return checkFields(v, f.fields || {}, p, ctx);
    case 'array':
      if (!Array.isArray(v)) {
        if (isObj(v) && p.endsWith('marks')) return;
        return ctx.err(p, `expected a list, got ${short(v)}`, `write a list: [ … ] (${f.desc})`);
      }
      if (f.req && v.length === 0) ctx.err(p, 'the list is empty', `add at least one entry (${f.desc})`);
      if (f.of) v.forEach((x, i) => checkValue(x, { t: f.of === 'number' ? 'number' : 'string', desc: f.desc }, `${p}[${i}]`, ctx));
      else if (f.fields) v.forEach((x, i) => checkValue(x, { t: 'object', fields: f.fields }, `${p}[${i}]`, ctx));
      return;
    default: return; // blocks / slides / sheets are checked as structures
  }
}

function checkImage(src, p, baseDir, err) {
  if (/^(https?:|data:image\/|icon:|qr:)/i.test(src)) return;
  const file = path.resolve(baseDir, src.replace(/^file:\/\//, '').replace(/^~(?=\/)/, process.env.HOME || '~'));
  if (!fs.existsSync(file)) err(p, `image file not found: ${src}`, 'give the correct path (relative to the spec file), an https URL, or remove this field');
  else if (!/\.(png|jpe?g|webp|gif|svg)$/i.test(file)) err(p, `${src} is not an image`, 'use a .png, .jpg, .webp, .gif or .svg file');
}

// ── Blocks ────────────────────────────────────────────────────────────────

function checkBlocks(blocks, p, ctx) {
  if (!Array.isArray(blocks)) return ctx.err(p, 'expected a list of blocks', 'write [ { "type": "paragraph", "text": "…" } ]');
  blocks.forEach((b, i) => {
    const bp = `${p}[${i}]`;
    const def = BLOCK_TYPES[b.type];
    if (!def) {
      const sug = closest(String(b.type), Object.keys(BLOCK_TYPES));
      return ctx.err(`${bp}.type`, `unknown block type "${b.type}"`, `${sug ? `did you mean "${sug}"? ` : ''}types: ${Object.keys(BLOCK_TYPES).join(', ')}`);
    }
    for (const r of def.required) if (b[r] === undefined || b[r] === '' || (Array.isArray(b[r]) && !b[r].length)) ctx.err(`${bp}.${r}`, `a ${b.type} block needs "${r}"`, fixFor(b.type, r));
    const known = new Set(['type', ...def.required, ...def.optional]);
    for (const k of Object.keys(b)) if (!known.has(k)) ctx.warn(`${bp}.${k}`, `not used by a ${b.type} block, ignored`);
    if (['heading', 'paragraph', 'quote', 'callout', 'code'].includes(b.type) && b.text !== undefined && typeof b.text !== 'string') ctx.err(`${bp}.text`, 'expected text', 'write a string');
    if (b.type === 'callout' && b.tone && !CALLOUT_TONES.includes(b.tone)) ctx.err(`${bp}.tone`, `unknown tone "${b.tone}"`, `use one of: ${CALLOUT_TONES.join(', ')}`);
    if ((b.type === 'bullets' || b.type === 'numbered') && Array.isArray(b.items)) b.items.forEach((x, j) => { if (typeof x !== 'string' && !(isObj(x) && typeof x.text === 'string')) ctx.err(`${bp}.items[${j}]`, 'expected text', 'write each item as a string'); });
    if (b.type === 'table') checkTable(b, bp, ctx);
    if (b.type === 'chart') checkChart(b, bp, ctx);
    if (b.type === 'image' && typeof b.src === 'string') checkImage(b.src, `${bp}.src`, ctx.baseDir, ctx.err);
    if (b.type === 'kv' && Array.isArray(b.items)) b.items.forEach((x, j) => { if (!isObj(x) || x.label === undefined) ctx.err(`${bp}.items[${j}]`, 'expected { label, value }', 'write { "label": "GSTIN", "value": "08ABCDE1234F1Z0" }'); });
    if (b.type === 'stats' && Array.isArray(b.items)) b.items.forEach((x, j) => { if (!isObj(x) || x.value === undefined) ctx.err(`${bp}.items[${j}]`, 'expected { value, label }', 'write { "value": "32%", "label": "growth" }'); });
  });
}

const fixFor = (type, field) => ({
  'heading.text': 'add "text": "Section title"', 'paragraph.text': 'add "text": "…"', 'bullets.items': 'add "items": ["first point", "second point"]',
  'numbered.items': 'add "items": ["step one", "step two"]', 'table.columns': 'add "columns": ["Name", "Amount"]', 'table.rows': 'add "rows": [["Rent", 15000]]',
  'chart.chart': 'add "chart": "bar" (bar, column, line, area, pie, donut, stacked)', 'chart.labels': 'add "labels": ["Jan", "Feb"]', 'chart.series': 'add "series": [{ "name": "Sales", "values": [10, 20] }]',
  'image.src': 'add "src": "assets/photo.jpg" or remove the block', 'kv.items': 'add "items": [{ "label": "Phone", "value": "98290 00000" }]', 'stats.items': 'add "items": [{ "value": "32%", "label": "growth" }]',
  'quote.text': 'add "text": "…"', 'callout.text': 'add "text": "…"', 'code.text': 'add "text": "…"', 'signature.name': 'add "name": "Signer name"', 'qr.text': 'add "text": "upi://pay?pa=shop@okhdfc" or a URL',
}[`${type}.${field}`] || `add "${field}"`);

function checkTable(t, p, ctx) {
  if (!Array.isArray(t.columns) || !Array.isArray(t.rows)) return;
  if (t.columns.length > LIMITS.tableColumns) ctx.warn(`${p}.columns`, `${t.columns.length} columns; more than ${LIMITS.tableColumns} may not fit a portrait page (use page orientation landscape or split the table)`);
  t.rows.forEach((r, i) => {
    if (!Array.isArray(r)) return ctx.err(`${p}.rows[${i}]`, 'expected a list of cells', `write [${t.columns.map(() => '…').join(', ')}]`);
    if (r.length > t.columns.length) ctx.err(`${p}.rows[${i}]`, `${r.length} cells but ${t.columns.length} columns`, 'remove the extra cells or add a column');
  });
  for (const k of ['money', 'percent']) if (Array.isArray(t[k])) for (const c of t[k]) if (!t.columns.includes(c)) ctx.err(`${p}.${k}`, `"${c}" is not a column`, `use column names from: ${t.columns.join(', ')}`);
}

function checkChart(c, p, ctx) {
  if (c.chart !== undefined && !CHART_TYPES.includes(c.chart)) ctx.err(`${p}.chart`, `unknown chart "${c.chart}"`, `use one of: ${CHART_TYPES.join(', ')}`);
  if (!Array.isArray(c.labels) || !Array.isArray(c.series)) return;
  c.series.forEach((s, i) => {
    if (!Array.isArray(s.values)) return ctx.err(`${p}.series[${i}].values`, 'missing values', 'add "values": [numbers, one per label]');
    if (s.values.length !== c.labels.length) ctx.err(`${p}.series[${i}].values`, `${s.values.length} values for ${c.labels.length} labels`, 'give exactly one value per label');
    s.values.forEach((v, j) => { if (!isNum(v)) ctx.err(`${p}.series[${i}].values[${j}]`, `"${v}" is not a number`, 'write a plain number'); });
  });
  if ((c.chart === 'pie' || c.chart === 'donut') && c.series.length > 1) ctx.warn(`${p}.series`, 'pie/donut charts show only the first series');
}

// ── Slides ────────────────────────────────────────────────────────────────

function checkSlides(slides, ctx) {
  if (!Array.isArray(slides) || !slides.length) return ctx.err('slides', 'the presentation has no slides', 'add "slides": [ { "layout": "title", "title": "…" }, { "layout": "bullets", "title": "…", "bullets": ["…"] } ]');
  slides.forEach((s, i) => {
    const p = `slides[${i}]`;
    const def = SLIDE_LAYOUTS[s.layout];
    if (!def) return ctx.err(`${p}.layout`, `unknown layout "${s.layout}"`, `use one of: ${Object.keys(SLIDE_LAYOUTS).join(', ')}`);
    for (const r of def.required) if (s[r] === undefined || s[r] === '' || (Array.isArray(s[r]) && !s[r].length)) ctx.err(`${p}.${r}`, `a "${s.layout}" slide needs "${r}"`, slideFix(s.layout, r));
    const known = new Set([...SLIDE_COMMON, ...def.required, ...def.optional]);
    for (const k of Object.keys(s)) if (!known.has(k)) ctx.warn(`${p}.${k}`, `not used by a "${s.layout}" slide, ignored`);
    if (typeof s.title === 'string' && s.title.length > LIMITS.slideTitleChars) ctx.warn(`${p}.title`, `${s.title.length} characters; slide titles read best under ${LIMITS.slideTitleChars} (it will be shrunk)`);
    if (Array.isArray(s.bullets) && s.bullets.length > LIMITS.slideBullets) ctx.warn(`${p}.bullets`, `${s.bullets.length} bullets; slides after ${LIMITS.slideBullets} continue on a "(cont.)" slide`);
    if (s.layout === 'chart') checkChart(s, p, ctx);
    if (s.layout === 'table') checkTable(s, p, ctx);
    if (s.image && typeof s.image === 'string') checkImage(s.image, `${p}.image`, ctx.baseDir, ctx.err);
    if (s.layout === 'comparison' && Array.isArray(s.options) && (s.options.length < 2 || s.options.length > 4)) ctx.err(`${p}.options`, `${s.options.length} options`, 'compare 2 to 4 options');
    if (s.layout === 'two-column') for (const side of ['left', 'right']) if (s[side] !== undefined && !isObj(s[side])) ctx.err(`${p}.${side}`, 'expected { heading, bullets } or { heading, text }', `write "${side}": { "heading": "…", "bullets": ["…"] }`);
  });
}

const slideFix = (layout, field) => ({
  title: 'add "title": "…"', bullets: 'add "bullets": ["point 1", "point 2"]', image: 'add "image": "assets/screen.png" or use the "bullets" layout',
  stats: 'add "stats": [{ "value": "12k", "label": "users" }]', quote: 'add "quote": "…"', steps: 'add "steps": [{ "label": "Q1", "text": "Launch" }]',
  people: 'add "people": [{ "name": "…", "role": "…" }]', options: 'add "options": [{ "name": "Basic", "points": ["…"] }, { "name": "Pro", "points": ["…"] }]',
  left: 'add "left": { "heading": "…", "bullets": ["…"] }', right: 'add "right": { "heading": "…", "bullets": ["…"] }',
  chart: 'add "chart": "bar"', labels: 'add "labels": ["Jan", "Feb"]', series: 'add "series": [{ "name": "Users", "values": [10, 20] }]',
  columns: 'add "columns": ["Task", "Owner"]', rows: 'add "rows": [["…", "…"]]',
}[field] || `add "${field}"`);

// ── Sheets ────────────────────────────────────────────────────────────────

function checkSheets(sheets, ctx) {
  if (!Array.isArray(sheets) || !sheets.length) return ctx.err('sheets', 'the spreadsheet has no sheets', 'add "sheets": [{ "name": "Sales", "columns": ["Item", "Qty", "Rate"], "rows": [["Pen", 10, 5]] }]');
  const all = Object.fromEntries(sheets.filter((s) => isObj(s) && Array.isArray(s.columns)).map((s) => [s.name, { columns: s.columns }]));
  sheets.forEach((sh, i) => {
    const p = `sheets[${i}]`;
    if (!isObj(sh)) return ctx.err(p, 'a sheet must be an object', 'write { "name": "…", "columns": [ … ], "rows": [ … ] }');
    if (!Array.isArray(sh.columns) || !sh.columns.length) return ctx.err(`${p}.columns`, 'no columns', 'add "columns": ["Item", { "header": "Amount", "type": "money" }]');
    sh.columns.forEach((c, j) => {
      const cp = `${p}.columns[${j}]`;
      if (!COLUMN_TYPES.includes(c.type)) ctx.err(`${cp}.type`, `unknown type "${c.type}"`, `use one of: ${COLUMN_TYPES.join(', ')}`);
      if (c.formula) for (const pr of checkFormula(c.formula, { columns: sh.columns, sheetName: sh.name, sheets: all, selfKey: c.key })) ctx.err(`${cp}.formula`, pr.problem, pr.fix);
      if (c.conditional && !CONDITIONALS.includes(c.conditional)) ctx.err(`${cp}.conditional`, `unknown "${c.conditional}"`, `use one of: ${CONDITIONALS.join(', ')}`);
    });
    // A column formula made only of whole-column totals gives every row the same number.
    if (Array.isArray(sh.rows) && sh.rows.length > 1) for (const c of sh.columns) {
      if (!c.formula) continue;
      const refs = parseRefs(c.formula);
      const rowsUsingIt = sh.rows.filter((r) => !(typeof r?.[c.key] === 'string' && /^=/.test(r[c.key])));
      if (refs.length && refs.every((r) => r.agg) && rowsUsingIt.length > 1) ctx.warn(`${p}.columns.${c.key}`, `every row gets the same value from "${c.formula}". For a different total on each row, remove the column formula and give each row its own, e.g. "${c.key}": "=${c.formula}" in one row and "${c.key}": "=[…:sum]" in the next`);
    }
    try { formulaOrder(sh.columns); } catch (e) { ctx.err(`${p}.columns`, e.message, 'make one of these columns a plain value instead of a formula'); }
    if (!Array.isArray(sh.rows)) ctx.err(`${p}.rows`, 'no rows', 'add "rows": [ … ] (a list of rows; each row is a list of cells or an object with column keys)');
    else sh.rows.forEach((r, ri) => {
      for (const c of sh.columns) {
        const v = r[c.key];
        if (typeof v === 'string' && /^=\s*\S/.test(v)) {
          for (const pr of checkFormula(v.trim().slice(1), { columns: sh.columns, sheetName: sh.name, sheets: all, selfKey: c.key })) ctx.err(`${p}.rows[${ri}].${c.key}`, pr.problem, pr.fix);
          continue;
        }
        if (v === undefined || v === null || v === '' || c.formula) continue;
        if (['number', 'money', 'percent'].includes(c.type) && !isNum(v)) ctx.err(`${p}.rows[${ri}].${c.key}`, `"${v}" is not a number`, `write a plain number in the "${c.header}" column`);
        if (c.type === 'checkbox' && typeof v !== 'boolean') ctx.warn(`${p}.rows[${ri}].${c.key}`, `"${v}" is not yes/no; shown as text`);
      }
    });
    if (sh.chart !== undefined) {
      const c = sh.chart, keys = sh.columns.map((x) => x.key);
      if (!isObj(c)) ctx.err(`${p}.chart`, 'expected { chart, labels, values }', 'write "chart": { "chart": "column", "labels": "month", "values": ["amount"] }');
      else {
        if (!c.labels || !keys.includes(c.labels)) ctx.err(`${p}.chart.labels`, `"${c.labels ?? ''}" is not a column`, `use the column with the names, one of: ${keys.join(', ')}`);
        if (!Array.isArray(c.values) || !c.values.length) ctx.err(`${p}.chart.values`, 'no value columns', `write "values": ["${keys.find((k) => ['number', 'money', 'percent'].includes(sh.columns.find((x) => x.key === k).type)) || keys[1]}"]`);
        else for (const v of c.values) {
          const col = sh.columns.find((x) => x.key === v);
          if (!col) ctx.err(`${p}.chart.values`, `"${v}" is not a column`, `use number columns from: ${keys.join(', ')}`);
          else if (!['number', 'money', 'percent'].includes(col.type) && !col.formula) ctx.err(`${p}.chart.values`, `"${v}" is not a number column`, 'chart number or money columns only');
        }
      }
    }
    if (isObj(sh.totals)) for (const [k, fn] of Object.entries(sh.totals)) {
      if (!sh.columns.some((c) => c.key === k)) ctx.err(`${p}.totals.${k}`, `"${k}" is not a column`, `use one of: ${sh.columns.map((c) => c.key).join(', ')}`);
      if (!TOTAL_FUNCS.includes(fn)) ctx.err(`${p}.totals.${k}`, `unknown total "${fn}"`, `use one of: ${TOTAL_FUNCS.join(', ')}`);
    }
  });
}

// ── Attendance ────────────────────────────────────────────────────────────

function checkAttendance(spec, { err, warn }) {
  const mi = monthIndex(spec.month);
  if (mi < 0) return err('month', `"${spec.month}" is not a month`, 'write a month name like "November" or a number 1-12');
  const year = isNum(spec.year) ? spec.year : new Date().getFullYear();
  const days = new Date(Date.UTC(year, mi + 1, 0)).getUTCDate();
  const holidays = new Set((spec.holidays || []).map(Number));
  for (const h of holidays) if (!(h >= 1 && h <= days)) err('holidays', `day ${h} is not in this month`, `use day numbers 1-${days}`);
  let working = 0;
  for (let d = 1; d <= days; d++) if (new Date(Date.UTC(year, mi, d)).getUTCDay() !== 0 && !holidays.has(d)) working++;
  for (const [name, marks] of Object.entries(isObj(spec.marks) ? spec.marks : {})) {
    const n = String(marks).toUpperCase().replace(/[^PAL]/g, '').length;
    if (n !== working) warn(`marks.${name}`, `${n} marks for ${working} working days; ${n > working ? 'extra marks are ignored' : 'the remaining days are left blank'}`);
    if (Array.isArray(spec.people) && !spec.people.some((p) => String(p).trim().toLowerCase() === name.trim().toLowerCase())) warn(`marks.${name}`, 'not in "people"; ignored');
  }
}

// ── Invoice ───────────────────────────────────────────────────────────────

function checkInvoice(spec, { warn }) {
  const seller = isObj(spec.seller) ? spec.seller : {};
  const buyer = isObj(spec.buyer) ? spec.buyer : {};
  for (const [who, party] of [['seller', seller], ['buyer', buyer]]) {
    if (party.gstin && !PLACEHOLDER.some((re) => re.test(party.gstin))) { const g = checkGstin(party.gstin); if (!g.valid) warn(`${who}.gstin`, `${g.problem}; printed as written`); }
  }
  const usesGst = (spec.gst ?? 0) > 0 || (Array.isArray(spec.items) && spec.items.some((x) => (x?.gst ?? 0) > 0));
  if (usesGst) {
    const s = resolveState(seller);
    const b = resolveState({ state: spec.place_of_supply ?? buyer.state, gstin: buyer.gstin });
    if (!seller.gstin) warn('seller.gstin', 'GST is charged but the seller has no GSTIN, which a tax invoice needs; ask the user for it (or render now and add it later)');
    if (!s) warn('seller.state', 'seller state unknown; add "state" or a GSTIN so CGST/SGST vs IGST is correct (assumed same state as buyer)');
    if (!b) warn('buyer.state', 'buyer state / place of supply unknown; assumed same state as seller (CGST + SGST)');
  }
  // Totals typed by the model are ignored; say whether they matched the engine's maths.
  const inv = computeInvoice({ items: Array.isArray(spec.items) ? spec.items : [], sellerState: resolveState(seller), buyerState: resolveState({ state: spec.place_of_supply ?? buyer.state, gstin: buyer.gstin }), defaultGst: spec.gst ?? 0, currency: spec.currency });
  const engine = { total: inv.grandTotal, grand_total: inv.grandTotal, subtotal: inv.subtotal, tax_total: inv.tax, amount: inv.grandTotal };
  const money = (n) => formatMoney(n, { currency: spec.currency, locale: spec.locale });
  for (const k of Object.keys(engine)) {
    if (spec[k] === undefined) continue;
    const typed = parseNumber(spec[k]);
    if (typed !== null && Math.abs(typed - engine[k]) > 1) warn(k, `you wrote ${money(typed)} but the items add up to ${money(engine[k])}; the engine's ${money(engine[k])} is printed. Remove "${k}" (or fix the item qty/rate if your number was right)`);
    else warn(k, 'not needed: the engine calculates totals from the items (yours matched)');
  }
  (Array.isArray(spec.items) ? spec.items : []).forEach((it, i) => {
    if (!isObj(it)) return;
    for (const k of ['amount', 'total']) {
      const typed = parseNumber(it[k]);
      const line = inv.lines[i];
      if (typed === null || !line) continue;
      const want = k === 'amount' ? line.amount : line.total;
      if (Math.abs(typed - want) > 1 && Math.abs(typed - line.taxable) > 1) warn(`items[${i}].${k}`, `you wrote ${money(typed)} but qty × rate = ${money(line.amount)}; the engine's number is printed. Check qty and rate`);
    }
  });
}
