// Reference text returned by doc_templates. Short on purpose: small models read it
// once and copy the example.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEMPLATES, templateFields } from './templates/index.mjs';
import { OUTPUTS, THEMES, IMAGE_SIZES, BLOCK_TYPES, SLIDE_LAYOUTS, COLUMN_TYPES, CHART_TYPES } from './schema/spec.mjs';
import { resolveTemplateName } from './schema/normalize.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const EXAMPLES_DIR = path.join(ROOT, 'examples');

export function loadExample(name) {
  const t = TEMPLATES[name];
  if (!t?.example) return null;
  const ex = JSON.parse(fs.readFileSync(path.join(EXAMPLES_DIR, t.example), 'utf8'));
  // Examples shared between templates (quotation uses the invoice example) get the right name.
  if (ex.template !== name) ex.template = name;
  return ex;
}

/** Resolve a template name the way the normaliser does. */
export function resolveTemplate(name) {
  if (!name) return null;
  return resolveTemplateName(String(name).trim().toLowerCase().replace(/[\s_]+/g, '-'));
}

export function catalogDoc() {
  const byKind = {};
  for (const [name, t] of Object.entries(TEMPLATES)) (byKind[t.kind] ||= []).push(`  ${name.padEnd(18)} ${t.desc}`);
  return [
    '# Document Studio templates',
    'Pick ONE template, then call doc_templates with { "template": "<name>" } to get its fields and a complete example to copy.',
    '',
    ...Object.entries(byKind).flatMap(([kind, lines]) => [`## ${kind} (outputs: ${OUTPUTS[kind].join(', ')})`, ...lines, '']),
    `Themes: ${THEMES.join(', ')}. Brand: { "name", "logo", "color": "#hex", "accent": "#hex" }.`,
    `Image sizes: ${Object.keys(IMAGE_SIZES).join(', ')} or "1600x900".`,
    '',
    'Steps: doc_templates {template} → write_file <name>.doc.json → doc_validate → doc_preview → doc_render.',
  ].join('\n');
}

function fieldLines(fields, indent = '  ') {
  const out = [];
  for (const [k, f] of Object.entries(fields || {})) {
    const type = f.t === 'array' ? (f.of ? `list of ${f.of}` : 'list') : f.t === 'enum' ? f.enum.join('|') : f.t;
    out.push(`${indent}${k}${f.req ? ' (required)' : ''} — ${type}: ${f.desc}`);
    if (f.fields && (f.t === 'object' || f.t === 'array')) out.push(...fieldLines(f.fields, `${indent}    `));
  }
  return out;
}

const BLOCK_REF = [
  '## Blocks (inside sections[].blocks)',
  '  { "type": "heading", "text": "…", "level": 2 }      { "type": "paragraph", "text": "Use *stars* for bold" }',
  '  { "type": "bullets", "items": ["…", "…"] }          { "type": "numbered", "items": ["…"] }',
  '  { "type": "table", "columns": ["Item", "Amount"], "rows": [["Rent", 15000]], "money": ["Amount"], "total": true }',
  `  { "type": "chart", "chart": "${CHART_TYPES.join('|')}", "labels": ["Jan", "Feb"], "series": [{ "name": "Sales", "values": [10, 20] }] }`,
  '  { "type": "image", "src": "assets/photo.jpg", "caption": "…" }   { "type": "kv", "items": [{ "label": "Phone", "value": "…" }] }',
  '  { "type": "stats", "items": [{ "value": "32%", "label": "growth" }] }   { "type": "quote", "text": "…", "author": "…" }',
  '  { "type": "callout", "tone": "info|success|warning|danger", "text": "…" }   { "type": "pagebreak" }   { "type": "signature", "name": "…", "role": "…" }',
  `  All types: ${Object.keys(BLOCK_TYPES).join(', ')}`,
].join('\n');

const SLIDE_REF = [
  '## Slide layouts (each slide: { "layout": …, fields })',
  ...Object.entries(SLIDE_LAYOUTS).map(([k, d]) => `  ${k.padEnd(11)} needs ${d.required.join(', ')}${d.optional.length ? `; optional ${d.optional.join(', ')}` : ''}${k === 'two-column' ? ' — left/right: { "heading": "…", "bullets": ["…"] }' : ''}`),
  '  Any slide may have "notes" (speaker notes). Keep 3-6 bullets per slide; more continue on a new slide automatically (same for long tables, timelines and teams).',
  '  Images: a file path relative to the spec, or an https URL. Output: pptx (editable, native charts), pdf, png (one per slide).',
].join('\n');

const SHEET_REF = [
  '## Sheets',
  '  { "name": "Sales", "columns": [ "Item", { "header": "Qty", "type": "number" }, { "header": "Rate", "type": "money" },',
  '      { "header": "Total", "type": "money", "formula": "[qty] * [rate]" } ],',
  '    "rows": [ ["Pen", 10, 5], { "item": "Book", "qty": 2, "rate": 120 } ], "totals": { "qty": "sum", "total": "sum" }, "freeze": true }',
  `  Column types: ${COLUMN_TYPES.join(', ')}. A column key is its header in lower case with _ (e.g. "Unit Price" → [unit_price]).`,
  '  Formulas use column keys in brackets: [qty] * [rate], ROUND([total] * 0.18, 2), IF([qty] > 10, "bulk", "single"),',
  '  [total:sum] for a whole column (sum, avg, min, max, count), [OtherSheet!total:sum] for another sheet. Never write cell addresses like B2.',
  '  One cell can have its own formula: write the value as "=…". A summary sheet with a different total per row:',
  '    "columns": ["Label", { "header": "Amount", "type": "money" }], "rows": [ { "label": "Total sales", "amount": "=[Sales!amount:sum]" }, { "label": "Total GST", "amount": "=[Sales!gst:sum]" } ]',
  '  Optional chart per sheet: "chart": { "chart": "column", "labels": "item", "values": ["total"] } (placed next to the table in Excel and below it in the PDF).',
].join('\n');

export function templateDoc(name) {
  const t = TEMPLATES[name];
  const fields = templateFields(name);
  const lines = [`# Template "${name}" (${t.kind})`, t.desc, `Default output: ${(t.defaults?.output || [OUTPUTS[t.kind][0]]).join(', ')}. Possible: ${OUTPUTS[t.kind].join(', ')}.`, ''];
  lines.push('## Fields', ...fieldLines(fields));
  lines.push('  Also allowed on every spec: output, file, title, theme, brand { name, logo, color, accent }, locale, currency, page { size, orientation }.');
  if (t.columns) lines.push('', `## Columns (fixed by the template; give values for the input columns in each row)`, ...t.columns.map((c) => `  ${c.key.padEnd(12)} ${c.header} (${c.type})${c.formula ? ` = ${c.formula} (computed, do not fill)` : ''}`), t.totals ? `  Totals row: ${Object.entries(t.totals).map(([k, f]) => `${f}(${k})`).join(', ')}` : '');
  if (t.outline) lines.push('', `## Suggested slide order: ${t.outline.join(' → ')}`);
  if (Object.values(fields).some((f) => f.t === 'blocks')) lines.push('', BLOCK_REF);
  if (Object.values(fields).some((f) => f.t === 'slides')) lines.push('', SLIDE_REF);
  if (Object.values(fields).some((f) => f.t === 'sheets')) lines.push('', SHEET_REF);
  if (name === 'invoice' || name === 'quotation') lines.push('', 'The engine computes line amounts, taxable value, CGST+SGST (same state) or IGST (different states), round-off, grand total and amount in words. Do NOT write totals.');
  const ex = loadExample(name);
  if (ex) lines.push('', '## Example — copy this, keep the structure, replace the values with the user\'s', '```json', JSON.stringify(ex, null, 2), '```');
  else lines.push('', `No ready example for "${name}". Build the spec from the fields above (one key per field).`);
  return lines.filter((l) => l !== undefined).join('\n');
}
