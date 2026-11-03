// Normaliser: turns what a small model writes into the canonical spec. It never fails;
// every change it makes is reported as a warning { path, message } so the model learns.
import {
  KINDS, OUTPUTS, OUTPUT_ALIASES, OUTPUT_KIND, THEMES, THEME_ALIASES, PAGE_SIZES, IMAGE_SIZES, SIZE_ALIASES,
  BLOCK_TYPES, BLOCK_ALIASES, CALLOUT_TONE_FROM_ALIAS, CHART_TYPES, CHART_ALIASES, SLIDE_LAYOUTS, LAYOUT_ALIASES,
  SLIDE_FIELD_ALIASES, COLUMN_TYPES, COLUMN_TYPE_ALIASES, TOTAL_FUNCS, TOTAL_ALIASES, DEFAULTS, TOP_FIELDS,
} from './spec.mjs';
import { TEMPLATES, TEMPLATE_ALIASES, DEFAULT_TEMPLATE, templateFields } from '../templates/index.mjs';
import { parseNumber, parseDate } from '../layout/locale.mjs';
import { slug, closest, findColumn, bracketBareRefs } from '../layout/formula.mjs';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isEmpty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0) || (isObj(v) && Object.keys(v).length === 0);
const key = (s) => String(s).trim().toLowerCase().replace(/[\s_]+/g, '-');
const KIND_ALIASES = { doc: 'document', pdf: 'document', word: 'document', docx: 'document', report: 'document', ppt: 'presentation', pptx: 'presentation', slides: 'presentation', deck: 'presentation', powerpoint: 'presentation', excel: 'spreadsheet', xlsx: 'spreadsheet', sheet: 'spreadsheet', sheets: 'spreadsheet', table: 'spreadsheet', csv: 'spreadsheet', img: 'image', picture: 'image', graphic: 'image', poster: 'image', png: 'image', jpg: 'image', md: 'text', markdown: 'text', txt: 'text', note: 'text' };

/** Synonyms models use for template fields: canonical → aliases (applied where the canonical field exists). */
const FIELD_SYNONYMS = {
  buyer: ['customer', 'client', 'bill_to', 'billto', 'to', 'billed_to', 'recipient_party'],
  seller: ['from', 'vendor', 'company', 'supplier', 'business', 'shop', 'store', 'issuer_details'],
  number: ['invoice_no', 'invoice_number', 'invoiceno', 'no', 'num', 'receipt_no', 'receipt_number', 'quote_no', 'id_number'],
  items: ['line_items', 'lineitems', 'products', 'lines', 'services', 'entries'],
  rate: ['price', 'unit_price', 'unitprice', 'cost', 'mrp', 'amount_per_unit'],
  qty: ['quantity', 'units', 'count', 'nos'],
  gst: ['tax', 'gst_rate', 'tax_rate', 'gst_percent', 'gstrate', 'vat'],
  name: ['description', 'product', 'item', 'title', 'service', 'label_name'],
  hsn: ['hsn_code', 'sac', 'hsn_sac', 'sac_code'],
  due: ['due_date', 'duedate', 'payment_due'],
  date: ['invoice_date', 'dated', 'on'],
  experience: ['experiences', 'work', 'jobs', 'employment', 'work_experience', 'career'],
  education: ['studies', 'qualifications', 'academics', 'qualification'],
  skills: ['skill', 'technologies', 'tech_stack', 'tools'],
  projects: ['project', 'portfolio'],
  points: ['bullets', 'highlights', 'achievements', 'responsibilities', 'details'],
  role: ['position', 'designation', 'job_title', 'title_role'],
  school: ['college', 'university', 'institute', 'institution'],
  body: ['content', 'paragraphs', 'text', 'message', 'letter'],
  recipient: ['awarded_to', 'student', 'participant', 'person', 'to_name'],
  achievement: ['for', 'reason', 'description_text', 'course', 'event'],
  headline: ['title', 'heading', 'main', 'main_text', 'text'],
  subhead: ['subtitle', 'subheading', 'sub', 'tagline', 'description'],
  cta: ['call_to_action', 'button', 'contact', 'action'],
  kicker: ['label', 'eyebrow', 'tag'],
  quote: ['text', 'thought', 'message'],
  people: ['students', 'employees', 'names', 'members', 'staff'],
  rows: ['data', 'entries', 'records', 'lines', 'items'],
  slides: ['pages', 'deck'],
  sections: ['chapters', 'parts', 'content'],
  blocks: ['content', 'body', 'elements'],
  signatures: ['signatories', 'signed_by'],
  signature: ['signatory', 'signed_by', 'sign'],
  payment: ['payment_details', 'bank_details', 'pay'],
  discount: ['discount_percent', 'off'],
  valid_until: ['validity', 'valid_till', 'expires'],
};

export function normalizeSpec(input, warnings = []) {
  const warn = (path, message) => warnings.push({ path, message });
  let spec;
  if (Array.isArray(input)) {
    const looksLikeSlides = input.some((x) => isObj(x) && (x.layout || x.slide));
    spec = looksLikeSlides ? { slides: input } : { blocks: input };
    warn('', `top level was a list; treated as ${looksLikeSlides ? 'slides' : 'blocks'}`);
  } else spec = isObj(input) ? structuredClone(input) : {};

  // Top-level aliases.
  renameField(spec, 'output', ['format', 'formats', 'outputs', 'export', 'exports', 'type_of_file', 'filetype', 'file_type'], warn, '');
  renameField(spec, 'file', ['filename', 'file_name', 'out', 'output_file', 'path', 'save_as'], warn, '');
  renameField(spec, 'kind', ['doc_type', 'document_type', 'category'], warn, '');
  if (spec.type && !spec.kind && !spec.template) {
    const t = key(spec.type);
    if (KINDS.includes(t) || KIND_ALIASES[t]) { spec.kind = spec.type; delete spec.type; warn('type', 'renamed to "kind"'); }
    else if (TEMPLATES[t] || TEMPLATE_ALIASES[t]) { spec.template = spec.type; delete spec.type; warn('type', 'renamed to "template"'); }
  }
  if (typeof spec.style === 'string' && !spec.theme) { spec.theme = spec.style; delete spec.style; warn('style', 'renamed to "theme"'); }

  // Template.
  if (spec.template !== undefined) {
    const t = key(spec.template);
    const resolved = resolveTemplateName(t);
    if (resolved && resolved !== spec.template) warn('template', `"${spec.template}" changed to "${resolved}"`);
    if (resolved) spec.template = resolved;
  }

  // Output list.
  if (spec.output !== undefined) {
    const list = (Array.isArray(spec.output) ? spec.output : String(spec.output).split(/[,+/&]|\band\b/)).map((o) => String(o).trim().toLowerCase().replace(/^\./, '').replace(/\s*(file|format|document)s?$/, '')).filter(Boolean);
    spec.output = [...new Set(list.map((o) => { const a = OUTPUT_ALIASES[o] || o; if (a !== o) warn('output', `"${o}" changed to "${a}"`); return a; }))];
  }

  // Kind.
  if (spec.kind !== undefined) {
    const k = key(spec.kind);
    const resolved = KINDS.includes(k) ? k : KIND_ALIASES[k];
    if (resolved && resolved !== spec.kind) warn('kind', `"${spec.kind}" changed to "${resolved}"`);
    if (resolved) spec.kind = resolved;
  }
  const tpl = TEMPLATES[spec.template];
  if (tpl && spec.kind && spec.kind !== tpl.kind) { warn('kind', `template "${spec.template}" is a ${tpl.kind}; kind changed from "${spec.kind}"`); spec.kind = tpl.kind; }
  if (!spec.kind) spec.kind = tpl?.kind || inferKind(spec);
  if (!spec.template || !TEMPLATES[spec.template]) {
    if (spec.template) warn('template', `unknown template "${spec.template}"; using "${DEFAULT_TEMPLATE[spec.kind]}"`);
    spec.template = DEFAULT_TEMPLATE[spec.kind];
  }
  const template = TEMPLATES[spec.template];

  // Outputs supported by the kind.
  const allowed = OUTPUTS[spec.kind] || [];
  if (!spec.output || !spec.output.length) spec.output = [...(template.defaults?.output || [allowed[0]])];
  const bad = spec.output.filter((o) => !allowed.includes(o));
  if (bad.length) {
    spec.output = spec.output.filter((o) => allowed.includes(o));
    warn('output', `${bad.join(', ')} not available for a ${spec.kind}; available: ${allowed.join(', ')}`);
    if (!spec.output.length) spec.output = [...(template.defaults?.output || [allowed[0]])];
  }

  // Theme, brand, page, size, locale.
  if (spec.theme !== undefined) {
    const t = key(spec.theme);
    const resolved = THEMES.includes(t) ? t : THEME_ALIASES[t] || closest(t, THEMES);
    if (resolved !== spec.theme) warn('theme', resolved ? `"${spec.theme}" changed to "${resolved}"` : `unknown theme "${spec.theme}"; using default`);
    if (resolved) spec.theme = resolved; else delete spec.theme;
  }
  spec.theme ||= template.defaults?.theme || DEFAULTS.theme;
  // "gst": true means "this is a GST invoice"; the rates are on the items.
  if (['invoice', 'quotation', 'proposal'].includes(spec.template) && typeof spec.gst === 'boolean') {
    const items = Array.isArray(spec.items) ? spec.items : [];
    if (spec.gst === false) { spec.gst = 0; warn('gst', 'false changed to 0 (no GST)'); }
    else if (items.length && items.every((it) => it && it.gst !== undefined && it.gst !== null && it.gst !== '')) { delete spec.gst; warn('gst', 'true ignored: every item has its own GST rate'); }
  }
  // Invoices, quotations and receipts work without a number or date: today, and a generated number.
  const PREFIX = { invoice: 'INV', quotation: 'QT', receipt: 'RCPT' };
  if (PREFIX[spec.template]) {
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    if (spec.date === undefined || spec.date === null || spec.date === '') { spec.date = iso; warn('date', `not given; today (${iso}) is used`); }
    if (spec.number === undefined || spec.number === null || spec.number === '') { spec.number = `${PREFIX[spec.template]}-${String(spec.date).replace(/-/g, '').slice(0, 8)}-01`; warn('number', `not given; "${spec.number}" is used (change it if you have your own numbering)`); }
  }
  if (typeof spec.brand === 'string') { spec.brand = { name: spec.brand }; warn('brand', 'string changed to { name }'); }
  if (isObj(spec.brand)) {
    renameField(spec.brand, 'color', ['colour', 'primary', 'primary_color', 'main_color'], warn, 'brand');
    renameField(spec.brand, 'accent', ['secondary', 'accent_color', 'secondary_color'], warn, 'brand');
    if (isObj(spec.brand.colors)) { spec.brand.color ??= spec.brand.colors.primary; spec.brand.accent ??= spec.brand.colors.accent || spec.brand.colors.secondary; delete spec.brand.colors; warn('brand.colors', 'changed to brand.color / brand.accent'); }
    dropEmpty(spec.brand, 'brand', warn);
  }
  if (spec.kind === 'document' || spec.kind === 'text' || (spec.kind === 'spreadsheet' && spec.output.includes('pdf'))) {
    const def = { ...DEFAULTS.page, ...(template.defaults?.page || {}) };
    if (typeof spec.page === 'string') {
      const p = spec.page.trim();
      spec.page = /landscape|portrait/i.test(p) ? { ...def, orientation: p.toLowerCase().includes('land') ? 'landscape' : 'portrait' } : { ...def, size: p };
    }
    spec.page = { ...def, ...(isObj(spec.page) ? spec.page : {}) };
    const size = PAGE_SIZES.find((s) => s.toLowerCase() === String(spec.page.size).toLowerCase());
    if (!size) warn('page.size', `"${spec.page.size}" changed to "A4"`);
    spec.page.size = size || 'A4';
    spec.page.orientation = String(spec.page.orientation).toLowerCase().startsWith('land') ? 'landscape' : 'portrait';
  }
  if (spec.kind === 'image') {
    let s = spec.size ?? template.defaults?.size ?? 'instagram-post';
    if (typeof s === 'string') {
      const k = key(s);
      const m = k.match(/^(\d{2,5})\s*[x×*]\s*(\d{2,5})$/);
      if (m) s = [+m[1], +m[2]];
      else if (IMAGE_SIZES[k]) s = k;
      else if (SIZE_ALIASES[k]) { warn('size', `"${spec.size}" changed to "${SIZE_ALIASES[k]}"`); s = SIZE_ALIASES[k]; }
      else { const c = closest(k, Object.keys(IMAGE_SIZES)); warn('size', `unknown size "${spec.size}"; using "${c || 'instagram-post'}"`); s = c || 'instagram-post'; }
    } else if (isObj(s) && s.width && s.height) s = [Number(s.width), Number(s.height)];
    spec.size = s;
  }
  spec.locale ||= DEFAULTS.locale;
  const cur = String(spec.currency || DEFAULTS.currency).trim().toUpperCase();
  spec.currency = { '₹': 'INR', RS: 'INR', 'RS.': 'INR', RUPEE: 'INR', RUPEES: 'INR', $: 'USD', DOLLAR: 'USD', DOLLARS: 'USD', '€': 'EUR', EURO: 'EUR', '£': 'GBP', POUND: 'GBP' }[cur] || cur;
  if (spec.date !== undefined && typeof spec.date === 'string') { const d = parseDate(spec.date); if (d) spec.date = d; }

  // Template fields (recursive coercion).
  const fields = templateFields(spec.template);
  applySynonyms(spec, fields, warn, '');
  for (const [name, f] of Object.entries(fields)) {
    if (spec[name] === undefined) continue;
    spec[name] = coerce(spec[name], f, name, warn, spec);
    if (isEmpty(spec[name]) && !f.req) { delete spec[name]; warn(name, 'empty optional field removed'); }
  }

  // Generic structures (also used by custom templates).
  if (spec.kind === 'document' || spec.kind === 'text' || spec.template === 'custom-image') {
    if (spec.sections !== undefined && !fields.sections) spec.sections = normalizeSections(spec.sections, warn);
    if (spec.blocks !== undefined && !fields.blocks) spec.blocks = normalizeBlocks(spec.blocks, 'blocks', warn);
  }
  if (spec.kind === 'presentation' && spec.slides !== undefined && !fields.slides) spec.slides = normalizeSlides(spec.slides, warn);
  if (spec.kind === 'spreadsheet') {
    if (spec.template === 'budget' && Array.isArray(spec.rows) && spec.rows.length) {
      spec.sheets = budgetSheets(spec, template);
      delete spec.rows; delete spec.chart;
    } else if (template.columns) {
      // Column-based templates become one sheet; the model only gave rows.
      const rows = spec.rows ?? [];
      spec.sheets = [{ name: sheetTitle(spec), columns: structuredClone(template.columns), rows, totals: template.totals ? { ...template.totals } : undefined, freeze: true, filter: true, ...(spec.chart !== undefined ? { chart: spec.chart } : {}) }];
      delete spec.rows; delete spec.chart;
    }
    if (spec.sheets !== undefined) { if (!fields.sheets || template.columns) spec.sheets = normalizeSheets(spec.sheets, warn); }
    else if (spec.columns || spec.rows) {
      spec.sheets = normalizeSheets([{ name: spec.title || 'Sheet1', columns: spec.columns, rows: spec.rows, totals: spec.totals }], warn);
      delete spec.columns; delete spec.rows; delete spec.totals;
      warn('sheets', 'top-level columns/rows moved into sheets[0]');
    }
  }
  if (spec.kind === 'image' && spec.headline === undefined && spec.title !== undefined && fields.headline) { spec.headline = spec.title; warn('title', 'used as headline'); }
  return spec;
}

/** Exact name, alias, then words inside the name ("gst-tax-invoice" → invoice), then closest spelling. */
export function resolveTemplateName(t) {
  if (TEMPLATES[t]) return t;
  if (TEMPLATE_ALIASES[t]) return TEMPLATE_ALIASES[t];
  const words = t.split('-').filter(Boolean);
  for (let n = words.length - 1; n >= 1; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const w = words.slice(i, i + n).join('-');
      if (TEMPLATES[w]) return w;
      if (TEMPLATE_ALIASES[w]) return TEMPLATE_ALIASES[w];
    }
  }
  return closest(t, Object.keys(TEMPLATES));
}

/**
 * Budget rows → Summary (income, expenses, balance), Income and Expenses sheets, so totals
 * never add income and expenses together. All summary cells are live formulas.
 */
function budgetSheets(spec, template) {
  const keys = template.columns.map((c) => c.key);
  const rows = spec.rows.map((r) => (Array.isArray(r) ? Object.fromEntries(keys.map((k, i) => [k, r[i]])) : isObj(r) ? r : {}));
  const isIncome = (r) => /income|salary|earning|revenue|आय|interest|rent received|bonus/i.test(String(r.type ?? '')) && !/expense|spend/i.test(String(r.type ?? ''));
  const income = rows.filter(isIncome), expenses = rows.filter((r) => !isIncome(r));
  const col = (key, header, type, extra = {}) => ({ key, header, type, ...extra });
  const base = [col('category', 'Category', 'text'), col('planned', 'Planned', 'money'), col('actual', 'Actual', 'money')];
  const strip = (r) => ({ category: r.category ?? r.name ?? '', planned: r.planned, actual: r.actual, ...(r.note ? { note: r.note } : {}) });
  const chart = spec.chart && typeof spec.chart === 'object' ? { ...spec.chart, labels: 'category' } : undefined;
  const sheets = [];
  if (income.length) {
    sheets.push({ name: 'Summary', columns: [col('item', 'Item', 'text'), col('planned', 'Planned', 'money'), col('actual', 'Actual', 'money')], freeze: false, filter: false, rows: [
      { item: 'Total income', planned: '=[Income!planned:sum]', actual: '=[Income!actual:sum]' },
      { item: 'Total expenses', planned: '=[Expenses!planned:sum]', actual: '=[Expenses!actual:sum]' },
      { item: 'Balance (income − expenses)', planned: '=[Income!planned:sum] - [Expenses!planned:sum]', actual: '=[Income!actual:sum] - [Expenses!actual:sum]' },
    ] });
    sheets.push({ name: 'Income', columns: [...base, col('difference', 'More / less than planned', 'money', { formula: '[actual] - [planned]', conditional: 'negative-red' })], rows: income.map(strip), totals: { planned: 'sum', actual: 'sum', difference: 'sum' }, freeze: true, filter: true });
  }
  sheets.push({ name: 'Expenses', columns: [...base, col('difference', 'Saved (+) / over (−)', 'money', { formula: '[planned] - [actual]', conditional: 'negative-red' })], rows: expenses.map(strip), totals: { planned: 'sum', actual: 'sum', difference: 'sum' }, freeze: true, filter: true, ...(chart ? { chart } : {}) });
  return sheets;
}

function sheetTitle(spec) {
  const t = TEMPLATES[spec.template];
  const base = spec.title || (t ? spec.template.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Sheet1');
  return safeSheetName(base);
}

function inferKind(spec) {
  if (spec.slides) return 'presentation';
  if (spec.sheets || (spec.columns && spec.rows)) return 'spreadsheet';
  const out = Array.isArray(spec.output) ? spec.output[0] : null;
  if (out && OUTPUT_KIND[out] && out !== 'pdf' && out !== 'html') return OUTPUT_KIND[out];
  if (spec.size || spec.headline) return 'image';
  return 'document';
}

function renameField(obj, canonical, aliases, warn, base) {
  if (!isObj(obj) || obj[canonical] !== undefined) return;
  for (const a of aliases) {
    if (obj[a] !== undefined) { obj[canonical] = obj[a]; delete obj[a]; warn(base ? `${base}.${a}` : a, `renamed to "${canonical}"`); return; }
  }
}

/** Rename synonym keys to the canonical names this object's field spec uses. */
function applySynonyms(obj, fields, warn, base) {
  if (!isObj(obj)) return;
  for (const canonical of Object.keys(fields)) {
    if (obj[canonical] !== undefined) continue;
    for (const alias of FIELD_SYNONYMS[canonical] || []) {
      // At the top level, spec fields like "title" keep their own meaning.
      if (!base && TOP_FIELDS.includes(alias)) continue;
      if (obj[alias] !== undefined && !fields[alias]) {
        obj[canonical] = obj[alias]; delete obj[alias];
        warn(base ? `${base}.${alias}` : alias, `renamed to "${canonical}"`);
        break;
      }
    }
  }
}

function dropEmpty(obj, base, warn) {
  for (const [k, v] of Object.entries(obj)) if (isEmpty(v)) { delete obj[k]; warn(base ? `${base}.${k}` : k, 'empty optional field removed'); }
}

const toBool = (v) => (typeof v === 'boolean' ? v : /^(true|yes|y|1|on|veg|✓|✔)$/i.test(String(v).trim()) ? true : /^(false|no|n|0|off|non-veg|nonveg|✗|✘|x)$/i.test(String(v).trim()) ? false : v);
const splitList = (s) => String(s).split(/\n|;|,(?![^(]*\))/).map((x) => x.replace(/^\s*[-*•\d.)]+\s+/, '').trim()).filter(Boolean);

/** Whole-number percent for template fields ("18%" → 18, 0.18 → 18). */
function percentWhole(v, path, warn) {
  if (typeof v === 'string' && v.trim().endsWith('%')) return parseNumber(v.replace('%', ''));
  const n = parseNumber(v);
  if (n !== null && n > 0 && n < 1) { warn(path, `${v} read as ${Math.round(n * 10000) / 100}%`); return Math.round(n * 10000) / 100; }
  return n;
}

function coerce(value, f, path, warn, root) {
  if (value === null || value === undefined) return value;
  switch (f.t) {
    case 'string':
      if (typeof value === 'number' || typeof value === 'boolean') return String(value);
      if (Array.isArray(value)) { warn(path, 'list joined into one line'); return value.join(', '); }
      if (isObj(value)) { const s = value.name ?? value.text ?? value.value; if (s !== undefined) { warn(path, 'object changed to its text'); return String(s); } }
      return typeof value === 'string' ? value.trim() : value;
    case 'text':
      if (Array.isArray(value)) return value.map((x) => (typeof x === 'string' ? x : x?.text ?? String(x))).filter(Boolean);
      if (typeof value === 'string' && /\n\s*\n/.test(value)) return value.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
      return typeof value === 'string' ? value.trim() : String(value);
    case 'number': case 'money': {
      const n = parseNumber(value);
      if (n === null) return value; // validator reports it
      if (typeof value !== 'number') warn(path, `"${value}" read as ${n}`);
      return n;
    }
    case 'percent': {
      const n = percentWhole(value, path, warn);
      return n === null ? value : n;
    }
    case 'date': {
      if (typeof value !== 'string') return value;
      const d = parseDate(value);
      if (d && d !== value) warn(path, `"${value}" read as ${d}`);
      return d || value;
    }
    case 'bool': return toBool(value);
    case 'image': return typeof value === 'string' ? value.trim() : value?.src ?? value?.path ?? value;
    case 'enum': {
      const k = key(value);
      const hit = f.enum.includes(k) ? k : CHART_ALIASES[k] && f.enum.includes(CHART_ALIASES[k]) ? CHART_ALIASES[k] : closest(k, f.enum);
      if (hit && hit !== value) warn(path, `"${value}" changed to "${hit}"`);
      return hit || value;
    }
    case 'object': {
      if (typeof value === 'string' && f.fields?.name) { warn(path, 'text changed to { name }'); value = { name: value }; }
      if (!isObj(value)) return value;
      const o = { ...value };
      for (const [k, v] of Object.entries(o)) if (isEmpty(v) && !(f.fields || {})[k]) { delete o[k]; warn(`${path}.${k}`, 'empty field removed'); }
      applySynonyms(o, f.fields || {}, warn, path);
      for (const [k, sub] of Object.entries(f.fields || {})) {
        if (o[k] === undefined) continue;
        o[k] = coerce(o[k], sub, `${path}.${k}`, warn, root);
        if (isEmpty(o[k]) && !sub.req) { delete o[k]; warn(`${path}.${k}`, 'empty optional field removed'); }
      }
      return o;
    }
    case 'array': {
      let arr = value;
      if (typeof arr === 'string') { arr = f.of ? splitList(arr) : [arr]; warn(path, 'text changed to a list'); }
      else if (isObj(arr) && f.fields) { arr = [arr]; warn(path, 'single object changed to a list'); }
      else if (isObj(arr) && path.endsWith('marks')) return arr;
      if (!Array.isArray(arr)) return value;
      if (f.of) {
        const sub = { t: f.of === 'number' ? 'number' : 'string' };
        return arr.map((x, i) => coerce(x, sub, `${path}[${i}]`, warn, root)).filter((x) => !isEmpty(x));
      }
      if (f.fields) {
        const first = Object.entries(f.fields).find(([, s]) => s.req)?.[0];
        return arr.filter((x) => !isEmpty(x)).map((x, i) => {
          if (typeof x === 'string' && first) { warn(`${path}[${i}]`, `text changed to { ${first} }`); x = { [first]: x }; }
          return coerce(x, { t: 'object', fields: f.fields }, `${path}[${i}]`, warn, root);
        });
      }
      return arr;
    }
    case 'blocks': return path === 'sections' ? normalizeSections(value, warn) : normalizeBlocks(value, path, warn);
    case 'slides': return normalizeSlides(value, warn);
    case 'sheets': return normalizeSheets(value, warn);
    default: return value;
  }
}

// ── Blocks ────────────────────────────────────────────────────────────────

/** Light Markdown → blocks for raw text. */
export function markdownToBlocks(text) {
  const blocks = [];
  let list = null, para = null;
  const flush = () => { if (list) { blocks.push(list); list = null; } para = null; };
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    let m;
    if (!line.trim()) { flush(); continue; }
    // ``` fenced code
    if ((m = line.match(/^\s*(```|~~~)\s*([\w+-]*)/))) {
      flush();
      const fence = m[1], body = [];
      while (++i < lines.length && !lines[i].trim().startsWith(fence)) body.push(lines[i]);
      blocks.push({ type: 'code', text: body.join('\n'), ...(m[2] ? { language: m[2] } : {}) });
      continue;
    }
    // | a | b | table with a |---| separator line
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] || '')) {
      flush();
      const columns = cells(line).map(mdInline);
      const rows = [];
      i++;
      while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) { i++; rows.push(cells(lines[i]).map(mdInline)); }
      blocks.push({ type: 'table', columns, rows: rows.map((r) => columns.map((_, k) => r[k] ?? '')) });
      continue;
    }
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) { flush(); blocks.push({ type: 'heading', text: m[2].trim(), level: m[1].length }); continue; }
    if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) { if (list?.type !== 'bullets') { flush(); list = { type: 'bullets', items: [] }; } list.items.push(mdInline(m[1])); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) { if (list?.type !== 'numbered') { flush(); list = { type: 'numbered', items: [] }; } list.items.push(mdInline(m[1])); continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { flush(); blocks.push({ type: 'quote', text: mdInline(m[1]) }); continue; }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) { flush(); blocks.push({ type: 'divider' }); continue; }
    if (list) { blocks.push(list); list = null; }
    if (para) para.text += ` ${mdInline(line.trim())}`;
    else { para = { type: 'paragraph', text: mdInline(line.trim()) }; blocks.push(para); }
  }
  flush();
  return blocks;
}
/** **bold** / __bold__ → *bold* (our inline markup). */
const mdInline = (s) => String(s).replace(/\*\*(.+?)\*\*/g, '*$1*').replace(/__(.+?)__/g, '*$1*');

export function normalizeSections(value, warn) {
  let arr = value;
  if (typeof arr === 'string') { warn('sections', 'text changed to blocks'); return [{ blocks: markdownToBlocks(arr) }]; }
  if (isObj(arr)) arr = Object.entries(arr).map(([heading, v]) => ({ heading, ...(isObj(v) ? v : { blocks: v }) }));
  if (!Array.isArray(arr)) return value;
  return arr.filter((s) => !isEmpty(s)).map((s, i) => {
    const p = `sections[${i}]`;
    if (typeof s === 'string') return { blocks: markdownToBlocks(s) };
    if (isObj(s) && BLOCK_TYPES[blockType(s.type)] && !s.blocks) { warn(p, 'a block was given as a section; wrapped'); return { blocks: normalizeBlocks([s], `${p}.blocks`, warn) }; }
    const sec = { ...s };
    renameField(sec, 'heading', ['title', 'name', 'header', 'section'], warn, p);
    renameField(sec, 'blocks', ['content', 'body', 'items', 'elements', 'paragraphs'], warn, p);
    if (sec.blocks === undefined) {
      const extra = [];
      if (sec.text) { extra.push(...markdownToBlocks(sec.text)); delete sec.text; }
      if (sec.bullets) { extra.push({ type: 'bullets', items: sec.bullets }); delete sec.bullets; }
      if (sec.table) { extra.push({ type: 'table', ...sec.table }); delete sec.table; }
      if (sec.chart) { extra.push({ type: 'chart', ...sec.chart }); delete sec.chart; }
      if (sec.image) { extra.push({ type: 'image', src: sec.image }); delete sec.image; }
      sec.blocks = extra;
    }
    sec.blocks = normalizeBlocks(sec.blocks, `${p}.blocks`, warn);
    return sec;
  });
}

const blockType = (t) => { const k = key(t || ''); return BLOCK_TYPES[k] ? k : BLOCK_ALIASES[k] || null; };

export function normalizeBlocks(value, path, warn) {
  let arr = value;
  if (typeof arr === 'string') { warn(path, 'text changed to blocks'); return markdownToBlocks(arr); }
  if (isObj(arr)) arr = [arr];
  if (!Array.isArray(arr)) return value;
  const out = [];
  arr.forEach((b, i) => {
    const p = `${path}[${i}]`;
    if (isEmpty(b)) return;
    if (typeof b === 'string') { out.push(...markdownToBlocks(b)); return; }
    if (!isObj(b)) return;
    const blk = { ...b };
    renameField(blk, 'type', ['block', 'kind', 'element'], warn, p);
    if (blk.type === undefined) {
      // Infer from fields.
      blk.type = blk.items && blk.items.every?.((x) => isObj(x) && 'value' in x && 'label' in x) ? 'stats'
        : blk.columns && blk.rows ? 'table' : blk.series || blk.labels ? 'chart' : blk.src || blk.image ? 'image'
        : blk.items ? 'bullets' : blk.quote ? 'quote' : 'paragraph';
      warn(p, `no type; treated as "${blk.type}"`);
    }
    const original = key(blk.type);
    const t = blockType(blk.type);
    if (!t) { out.push(blk); return; } // validator reports unknown type
    if (t !== original) {
      if (t === 'heading' && /^h([1-3])$/.test(original)) blk.level ??= Number(original[1]);
      if (t === 'callout' && CALLOUT_TONE_FROM_ALIAS[original]) blk.tone ??= CALLOUT_TONE_FROM_ALIAS[original];
      warn(`${p}.type`, `"${blk.type}" changed to "${t}"`);
    }
    blk.type = t;
    switch (t) {
      case 'heading': case 'paragraph': case 'quote': case 'callout': case 'code':
        renameField(blk, 'text', ['content', 'value', 'body', 'title', 'heading', 'quote', 'message'], warn, p);
        if (Array.isArray(blk.text)) blk.text = blk.text.join(t === 'code' ? '\n' : ' ');
        if (t !== 'code' && typeof blk.text === 'string') blk.text = mdInline(blk.text);
        if (t === 'paragraph' && typeof blk.text === 'string' && /(^|\n)\s*([-*•]|#{1,3}|\d+[.)])\s/.test(blk.text) && blk.text.includes('\n')) { warn(p, 'markdown text split into blocks'); out.push(...markdownToBlocks(blk.text)); return; }
        if (t === 'heading') blk.level = Math.min(3, Math.max(1, Number(blk.level) || 2));
        if (t === 'callout' && blk.tone) blk.tone = { note: 'info', error: 'danger', success: 'success', ok: 'success', tip: 'success', warn: 'warning', alert: 'danger' }[key(blk.tone)] || key(blk.tone);
        if (t === 'quote') renameField(blk, 'author', ['by', 'source', 'name', 'cite'], warn, p);
        break;
      case 'bullets': case 'numbered':
        renameField(blk, 'items', ['points', 'list', 'bullets', 'values', 'content', 'text'], warn, p);
        if (typeof blk.items === 'string') blk.items = splitList(blk.items).map(mdInline);
        if (Array.isArray(blk.items)) blk.items = blk.items.filter((x) => !isEmpty(x)).map((x) => (typeof x === 'string' ? mdInline(x) : isObj(x) ? { text: mdInline(x.text ?? x.title ?? x.name ?? ''), items: x.items ?? x.children ?? x.sub } : String(x)));
        break;
      case 'table': normalizeTable(blk, p, warn); break;
      case 'chart': normalizeChart(blk, p, warn); break;
      case 'image':
        renameField(blk, 'src', ['image', 'url', 'path', 'file', 'source', 'href'], warn, p);
        if (blk.width !== undefined && typeof blk.width === 'string' && !/^(small|medium|full|\d+%)$/.test(blk.width)) blk.width = 'medium';
        break;
      case 'kv': {
        renameField(blk, 'items', ['fields', 'pairs', 'data', 'rows', 'values'], warn, p);
        if (isObj(blk.items)) { blk.items = Object.entries(blk.items).map(([label, value]) => ({ label, value: String(value) })); warn(p, 'object changed to { label, value } items'); }
        if (Array.isArray(blk.items)) blk.items = blk.items.map((x) => (Array.isArray(x) ? { label: String(x[0]), value: String(x[1] ?? '') } : typeof x === 'string' && x.includes(':') ? { label: x.split(':')[0].trim(), value: x.split(':').slice(1).join(':').trim() } : isObj(x) ? { label: String(x.label ?? x.key ?? x.name ?? ''), value: String(x.value ?? x.val ?? '') } : x));
        break;
      }
      case 'stats':
        renameField(blk, 'items', ['stats', 'metrics', 'data', 'values', 'numbers'], warn, p);
        if (Array.isArray(blk.items)) blk.items = blk.items.map(statItem);
        break;
      case 'signature': renameField(blk, 'name', ['signer', 'by', 'signatory'], warn, p); renameField(blk, 'role', ['designation', 'title', 'position'], warn, p); break;
      case 'qr': renameField(blk, 'text', ['data', 'url', 'link', 'value', 'upi'], warn, p); break;
      default: break;
    }
    out.push(blk);
  });
  return out;
}

/** "12k users" → { value: "12k", label: "users" }. */
function statItem(x) {
  if (isObj(x)) { const o = { ...x }; o.value ??= o.number ?? o.stat ?? o.metric; o.label ??= o.text ?? o.name ?? o.title ?? o.description; if (o.value !== undefined) o.value = String(o.value); return o; }
  const m = String(x).match(/^\s*([₹$]?[\d.,]+\s*[%xX★+kKmMbBLlcCrR]*\+?)\s+(.*)$/);
  return m ? { value: m[1].trim(), label: m[2].trim() } : { value: String(x), label: '' };
}

function normalizeTable(blk, p, warn) {
  renameField(blk, 'columns', ['headers', 'header', 'head', 'cols', 'fields'], warn, p);
  renameField(blk, 'rows', ['data', 'body', 'values', 'items', 'entries'], warn, p);
  if (typeof blk.columns === 'string') blk.columns = splitList(blk.columns);
  if (Array.isArray(blk.columns)) blk.columns = blk.columns.map((c) => (isObj(c) ? String(c.header ?? c.name ?? c.title ?? c.label ?? c.key ?? '') : String(c)));
  if (!blk.columns && Array.isArray(blk.rows) && isObj(blk.rows[0])) { blk.columns = Object.keys(blk.rows[0]); warn(`${p}.columns`, 'taken from the row keys'); }
  if (Array.isArray(blk.rows) && Array.isArray(blk.columns)) {
    blk.rows = blk.rows.filter((r) => !isEmpty(r)).map((r, i) => {
      if (isObj(r)) return blk.columns.map((c) => { const k = Object.keys(r).find((rk) => slug(rk) === slug(c)); return k === undefined ? '' : r[k]; });
      if (typeof r === 'string') return splitList(r.replace(/\|/g, ','));
      if (Array.isArray(r) && r.length < blk.columns.length) { warn(`${p}.rows[${i}]`, `had ${r.length} cells; padded to ${blk.columns.length}`); return [...r, ...Array(blk.columns.length - r.length).fill('')]; }
      return r;
    });
  }
  for (const k of ['money', 'percent']) if (typeof blk[k] === 'string') blk[k] = splitList(blk[k]);
  if (blk.total === 'yes' || blk.total === 'true') blk.total = true;
}

function normalizeChart(blk, p, warn) {
  renameField(blk, 'chart', ['chart_type', 'charttype', 'kind', 'style', 'graph'], warn, p);
  if (isObj(blk.data)) {
    blk.labels ??= blk.data.labels ?? blk.data.categories ?? blk.data.x;
    blk.series ??= blk.data.series ?? blk.data.datasets ?? (blk.data.values ? [{ name: blk.title || '', values: blk.data.values }] : undefined);
    delete blk.data; warn(`${p}.data`, 'changed to labels + series');
  } else if (Array.isArray(blk.data) && blk.data.every((d) => isObj(d) && ('label' in d || 'name' in d) && 'value' in d)) {
    blk.labels = blk.data.map((d) => String(d.label ?? d.name)); blk.series = [{ name: blk.title || '', values: blk.data.map((d) => d.value) }];
    delete blk.data; warn(`${p}.data`, 'changed to labels + series');
  }
  renameField(blk, 'labels', ['categories', 'x', 'xlabels', 'x_labels', 'months'], warn, p);
  renameField(blk, 'series', ['datasets', 'data_series'], warn, p);
  if (blk.series === undefined && Array.isArray(blk.values)) { blk.series = [{ name: blk.title || '', values: blk.values }]; delete blk.values; warn(`${p}.values`, 'changed to series'); }
  if (typeof blk.labels === 'string') blk.labels = splitList(blk.labels);
  if (Array.isArray(blk.series) && blk.series.every((v) => typeof v === 'number' || typeof v === 'string')) { blk.series = [{ name: blk.title || '', values: blk.series }]; warn(`${p}.series`, 'numbers wrapped as one series'); }
  if (isObj(blk.series)) { blk.series = Object.entries(blk.series).map(([name, values]) => ({ name, values })); warn(`${p}.series`, 'object changed to a list'); }
  if (Array.isArray(blk.series)) blk.series = blk.series.map((s) => {
    const o = isObj(s) ? { ...s } : { values: s };
    o.name ??= o.label ?? o.title ?? '';
    o.values ??= o.data ?? o.y;
    delete o.label; delete o.data; delete o.y;
    if (typeof o.values === 'string') o.values = splitList(o.values);
    if (Array.isArray(o.values)) o.values = o.values.map((v) => { const n = parseNumber(v); return n === null ? v : n; });
    return o;
  });
  if (blk.chart !== undefined) { const k = key(blk.chart).replace(/-?chart$/, ''); const c = CHART_TYPES.includes(k) ? k : CHART_ALIASES[k] || closest(k, CHART_TYPES); if (c && c !== blk.chart) warn(`${p}.chart`, `"${blk.chart}" changed to "${c}"`); blk.chart = c || blk.chart; }
  else { blk.chart = 'column'; warn(`${p}.chart`, 'missing; using "column"'); }
}

// ── Slides ────────────────────────────────────────────────────────────────

export function normalizeSlides(value, warn) {
  let arr = value;
  if (isObj(arr)) arr = [arr];
  if (!Array.isArray(arr)) return value;
  const list = arr.filter((s) => !isEmpty(s));
  return list.map((s, i) => {
    const p = `slides[${i}]`;
    if (typeof s === 'string') return { layout: i === 0 ? 'title' : 'section', title: s };
    const sl = { ...s };
    renameField(sl, 'layout', ['type', 'template', 'kind', 'slide_type', 'slidetype'], warn, p);
    for (const [alias, canonical] of Object.entries(SLIDE_FIELD_ALIASES)) {
      if (sl[alias] !== undefined && sl[canonical] === undefined) { sl[canonical] = sl[alias]; delete sl[alias]; warn(`${p}.${alias}`, `renamed to "${canonical}"`); }
    }
    if (sl.content !== undefined && sl.bullets === undefined) {
      if (Array.isArray(sl.content)) sl.bullets = sl.content; else if (typeof sl.content === 'string') sl.bullets = splitList(sl.content);
      delete sl.content; warn(`${p}.content`, 'renamed to "bullets"');
    }
    if (typeof sl.bullets === 'string') sl.bullets = splitList(sl.bullets);
    if (Array.isArray(sl.bullets)) sl.bullets = sl.bullets.filter((x) => !isEmpty(x)).map((x) => (typeof x === 'string' ? mdInline(x) : x?.text ?? String(x)));
    if (sl.layout !== undefined) {
      const k = key(sl.layout);
      const l = SLIDE_LAYOUTS[k] ? k : LAYOUT_ALIASES[k] || closest(k, Object.keys(SLIDE_LAYOUTS));
      if (l && l !== sl.layout) warn(`${p}.layout`, `"${sl.layout}" changed to "${l}"`);
      if (l) sl.layout = l;
    } else {
      sl.layout = sl.chart || sl.series ? 'chart' : sl.stats ? 'stats' : sl.quote ? 'quote' : sl.steps ? 'timeline' : sl.people ? 'team'
        : sl.options ? 'comparison' : sl.left && sl.right ? 'two-column' : sl.columns && sl.rows ? 'table'
        : sl.image && (sl.bullets || sl.text) ? 'image-left' : sl.image ? 'image' : sl.bullets ? 'bullets'
        : i === 0 ? 'title' : i === list.length - 1 ? 'closing' : 'section';
      warn(`${p}.layout`, `missing; using "${sl.layout}"`);
    }
    if (sl.layout === 'chart') normalizeChart(sl, p, warn);
    if (sl.layout === 'table') normalizeTable(sl, p, warn);
    if (Array.isArray(sl.stats)) sl.stats = sl.stats.map(statItem);
    if (Array.isArray(sl.steps)) sl.steps = sl.steps.map((x, j) => (isObj(x) ? { label: String(x.label ?? x.title ?? x.date ?? x.when ?? `Step ${j + 1}`), text: String(x.text ?? x.description ?? x.detail ?? '') } : { label: `Step ${j + 1}`, text: String(x) }));
    if (typeof sl.people === 'string') sl.people = splitList(sl.people);
    if (Array.isArray(sl.people)) sl.people = sl.people.map((x) => (isObj(x) ? { name: String(x.name ?? ''), role: x.role ?? x.title ?? x.designation, image: x.image ?? x.photo } : { name: String(x) }));
    if (Array.isArray(sl.options)) sl.options = sl.options.map((x) => (isObj(x) ? { name: String(x.name ?? x.title ?? ''), points: Array.isArray(x.points ?? x.bullets ?? x.features) ? (x.points ?? x.bullets ?? x.features) : splitList(x.points ?? x.bullets ?? x.features ?? ''), highlight: x.highlight } : { name: String(x), points: [] }));
    // Both columns starting with a short title ("Risks" / "Next steps"): that is the column heading.
    const headingLike = (x) => typeof x === 'string' && x.length <= 28 && x.trim().split(/\s+/).length <= 3 && !/[.,;:!?]$/.test(x.trim());
    if (Array.isArray(sl.left) && Array.isArray(sl.right) && sl.left.length > 1 && sl.right.length > 1 && headingLike(sl.left[0]) && headingLike(sl.right[0])) {
      sl.left = { heading: sl.left[0], bullets: sl.left.slice(1) };
      sl.right = { heading: sl.right[0], bullets: sl.right.slice(1) };
      warn(`${p}.left`, 'first items used as the column headings');
    }
    for (const side of ['left', 'right']) {
      if (typeof sl[side] === 'string') sl[side] = { text: sl[side] };
      else if (Array.isArray(sl[side])) sl[side] = { bullets: sl[side] };
      if (isObj(sl[side])) { renameField(sl[side], 'heading', ['title', 'header'], warn, `${p}.${side}`); renameField(sl[side], 'bullets', ['points', 'items', 'list'], warn, `${p}.${side}`); if (typeof sl[side].bullets === 'string') sl[side].bullets = splitList(sl[side].bullets); }
    }
    for (const [k, v] of Object.entries(sl)) if (isEmpty(v) && k !== 'layout') delete sl[k];
    return sl;
  });
}

// ── Sheets ────────────────────────────────────────────────────────────────

/** Excel sheet names: ≤31 chars, no []:*?/\ . */
export function safeSheetName(name) {
  return String(name || 'Sheet').replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Sheet';
}

export function normalizeSheets(value, warn) {
  let arr = value;
  if (isObj(arr)) arr = arr.columns || arr.rows ? [arr] : Object.entries(arr).map(([name, v]) => ({ name, ...(isObj(v) ? v : { rows: v }) }));
  if (!Array.isArray(arr)) return value;
  const used = new Set();
  return arr.filter((s) => !isEmpty(s)).map((s, i) => {
    const p = `sheets[${i}]`;
    const sh = { ...s };
    renameField(sh, 'name', ['title', 'sheet', 'tab', 'sheet_name'], warn, p);
    renameField(sh, 'rows', ['data', 'entries', 'records', 'values', 'items'], warn, p);
    renameField(sh, 'columns', ['headers', 'header', 'fields', 'cols'], warn, p);
    let name = safeSheetName(sh.name || `Sheet${i + 1}`);
    if (name !== sh.name && sh.name) warn(`${p}.name`, `"${sh.name}" changed to "${name}" (Excel sheet names: max 31 characters, no [ ] : * ? / \\)`);
    while (used.has(name.toLowerCase())) name = safeSheetName(`${name.slice(0, 28)} ${i + 1}`);
    used.add(name.toLowerCase());
    sh.name = name;
    if (!sh.columns && Array.isArray(sh.rows) && isObj(sh.rows[0])) { sh.columns = Object.keys(sh.rows[0]); warn(`${p}.columns`, 'taken from the row keys'); }
    if (typeof sh.columns === 'string') sh.columns = splitList(sh.columns);
    if (Array.isArray(sh.columns)) {
      const keys = new Set();
      sh.columns = sh.columns.map((c, j) => {
        const col = isObj(c) ? { ...c } : { header: String(c) };
        const cp = `${p}.columns[${j}]`;
        renameField(col, 'header', ['name', 'title', 'label', 'heading'], warn, cp);
        if (col.header === undefined && col.key !== undefined) col.header = String(col.key).replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
        let k = col.key ? slug(col.key) : slug(col.header ?? `col${j + 1}`);
        while (keys.has(k)) k = `${k}_${j + 1}`;
        keys.add(k); col.key = k;
        if (col.type !== undefined) {
          const t = key(col.type);
          const r = COLUMN_TYPES.includes(t) ? t : COLUMN_TYPE_ALIASES[t] || closest(t, COLUMN_TYPES);
          if (r && r !== col.type) warn(`${cp}.type`, `"${col.type}" changed to "${r}"`);
          col.type = r || 'text';
        }
        if (typeof col.formula === 'string') col.formula = col.formula.trim().replace(/^=/, '');
        if (col.formula && !col.type) col.type = 'number';
        if (!col.type) col.type = guessType(col);
        return col;
      });
      // Bare words in formulas → [refs] (needs all keys first).
      for (const col of sh.columns) if (col.formula) { const b = bracketBareRefs(col.formula, sh.columns); if (b !== col.formula) { warn(`${p}.columns.${col.key}.formula`, `"${col.formula}" read as "${b}"`); col.formula = b; } }
    }
    if (Array.isArray(sh.rows) && Array.isArray(sh.columns)) {
      const inputCols = sh.columns.filter((c) => !c.formula);
      sh.rows = sh.rows.filter((r) => !isEmpty(r)).map((r, ri) => {
        const row = {};
        if (Array.isArray(r)) {
          const cols = r.length === sh.columns.length ? sh.columns : inputCols;
          cols.forEach((c, ci) => { if (r[ci] !== undefined) row[c.key] = r[ci]; });
          if (r.length > sh.columns.length) warn(`${p}.rows[${ri}]`, `had ${r.length} cells for ${sh.columns.length} columns; extra cells ignored`);
        } else if (isObj(r)) {
          for (const [k, v] of Object.entries(r)) {
            const ci = findColumn(sh.columns, k);
            const fm = /^(.+?)[_\s-]?formula$/i.exec(k);
            const fi = fm && typeof v === 'string' ? findColumn(sh.columns, fm[1]) : -1;
            if (ci >= 0) row[sh.columns[ci].key] = v;
            else if (fi >= 0) {
              // "amount_formula": "[Sales!gst:sum]" → this row's own formula for the amount column.
              row[sh.columns[fi].key] = `=${v.trim().replace(/^=/, '')}`;
              warn(`${p}.rows[${ri}].${k}`, `used as this row's formula for [${sh.columns[fi].key}] (write it as "${sh.columns[fi].key}": "=${v.trim().replace(/^=/, '')}")`);
            } else warn(`${p}.rows[${ri}].${k}`, 'no such column; ignored');
          }
        } else return null;
        for (const c of sh.columns) if (row[c.key] !== undefined) row[c.key] = cellValue(row[c.key], c, `${p}.rows[${ri}].${c.key}`, warn);
        return row;
      }).filter(Boolean);
    }
    if (sh.totals !== undefined) {
      let t = sh.totals;
      if (t === true || t === 'yes') t = Object.fromEntries((sh.columns || []).filter((c) => ['number', 'money'].includes(c.type) || c.formula).map((c) => [c.key, 'sum']));
      else if (typeof t === 'string') t = Object.fromEntries(splitList(t).map((k) => [k, 'sum']));
      else if (Array.isArray(t)) t = Object.fromEntries(t.map((k) => [k, 'sum']));
      if (isObj(t)) {
        const fixed = {};
        for (const [k, fn] of Object.entries(t)) {
          const ci = Array.isArray(sh.columns) ? findColumn(sh.columns, k) : -1;
          const kk = ci >= 0 ? sh.columns[ci].key : k;
          const f = key(fn === true ? 'sum' : fn);
          fixed[kk] = TOTAL_FUNCS.includes(f) ? f : TOTAL_ALIASES[f] || f;
        }
        t = fixed;
      }
      sh.totals = t;
    }
    for (const k of ['freeze', 'filter']) if (sh[k] !== undefined) sh[k] = toBool(sh[k]);
    // Optional chart: { chart, labels: <column>, values: [<columns>], title }
    if (sh.chart !== undefined) {
      if (typeof sh.chart === 'string') sh.chart = { chart: sh.chart };
      if (isObj(sh.chart)) {
        const c = { ...sh.chart };
        renameField(c, 'chart', ['type', 'kind', 'chart_type', 'style'], warn, `${p}.chart`);
        renameField(c, 'labels', ['label', 'x', 'category', 'categories', 'by'], warn, `${p}.chart`);
        renameField(c, 'values', ['value', 'y', 'series', 'columns', 'data'], warn, `${p}.chart`);
        if (typeof c.values === 'string') c.values = splitList(c.values);
        const key = (k) => { const i = Array.isArray(sh.columns) ? findColumn(sh.columns, String(k)) : -1; return i >= 0 ? sh.columns[i].key : String(k); };
        if (c.labels !== undefined) c.labels = key(c.labels);
        if (Array.isArray(c.values)) c.values = c.values.map(key);
        const t = key(c.chart || 'column').toLowerCase().replace(/-?chart$/, '');
        c.chart = CHART_TYPES.includes(t) ? t : CHART_ALIASES[t] || closest(t, CHART_TYPES) || 'column';
        sh.chart = c;
      }
    }
    return sh;
  });
}

function guessType(col) {
  const h = slug(col.header || col.key);
  if (/(^|_)(date|dob|day|due|on)($|_)/.test(h)) return 'date';
  if (/(percent|pct|margin|growth|share)/.test(h) || /%/.test(col.header || '')) return 'percent';
  if (/(amount|price|rate|cost|total|salary|fee|fees|revenue|expense|income|value|balance|mrp|paid|budget|spent|planned|actual|inr|rs)/.test(h)) return 'money';
  if (/(qty|quantity|count|units|number|no_of|hours|age|marks|score|stock|pcs|days)/.test(h)) return 'number';
  return 'text';
}

function cellValue(v, col, path, warn) {
  if (v === null || v === undefined) return v;
  switch (col.type) {
    case 'number': case 'money': { const n = parseNumber(v); if (n === null) return v; return n; }
    case 'percent': {
      if (typeof v === 'string' && v.trim().endsWith('%')) return parseNumber(v);
      const n = parseNumber(v);
      if (n === null) return v;
      if (n > 1) { warn(path, `${v} read as ${n}%`); return n / 100; }
      return n;
    }
    case 'date': { if (typeof v !== 'string') return v; const d = parseDate(v); return d || v; }
    case 'checkbox': return toBool(v);
    default: return typeof v === 'number' ? v : String(v);
  }
}
