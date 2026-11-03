// Fill the user's own Word / PowerPoint / Excel file: {{placeholders}} are replaced in place,
// so their exact design (letterhead, fonts, logos) is kept. Word often splits "{{name}}"
// across several runs; placeholders are matched across runs within one paragraph.
import fs from 'node:fs';
import path from 'node:path';
import { readZip, writeZip, xmlEsc, xmlText } from '../read/zip.mjs';

const PH = /\{\{\s*([^{}]+?)\s*\}\}/g;
const keyOf = (k) => String(k).trim().toLowerCase().replace(/[\s-]+/g, '_');

/** Parts of the file that can hold placeholders. */
function partsOf(zip, ext) {
  const names = [...zip.keys()];
  if (ext === 'docx') return names.filter((n) => /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(n));
  if (ext === 'pptx') return names.filter((n) => /^ppt\/(slides\/slide\d+|notesSlides\/notesSlide\d+)\.xml$/.test(n));
  if (ext === 'xlsx') return names.filter((n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  return [];
}

/**
 * Replace placeholders inside one XML part. textTag: 'w:t' (Word), 'a:t' (PowerPoint), 't' (Excel).
 * Paragraph = innermost <w:p>/<a:p>/<si>/<is> element; placeholders are matched across its text nodes.
 */
export function fillXml(xml, fields, { textTag, paraTag, lineBreak }) {
  const found = new Set();
  const paraRe = new RegExp(`<${paraTag}\\b(?:(?!<${paraTag}\\b)[\\s\\S])*?</${paraTag}>`, 'g');
  const textRe = new RegExp(`(<${textTag}(?:\\s[^>]*)?>)([\\s\\S]*?)(</${textTag}>)`, 'g');
  const out = xml.replace(paraRe, (para) => {
    const nodes = [];
    let m;
    textRe.lastIndex = 0;
    while ((m = textRe.exec(para))) nodes.push({ start: m.index, len: m[0].length, open: m[1], text: xmlText(m[2]), close: m[3] });
    if (!nodes.length) return para;
    const joined = nodes.map((n) => n.text).join('');
    if (!joined.includes('{{')) return para;
    // Character offset → node index.
    const owner = [];
    nodes.forEach((n, i) => { for (let k = 0; k < n.text.length; k++) owner.push(i); });
    const matches = [...joined.matchAll(PH)];
    if (!matches.length) return para;
    const texts = nodes.map((n) => n.text);
    // Replace from the end so earlier offsets stay valid.
    for (const mt of matches.reverse()) {
      const key = keyOf(mt[1]);
      found.add(key);
      if (!(key in fields)) continue;
      const a = mt.index, b = mt.index + mt[0].length - 1;
      const na = owner[a], nb = owner[b];
      const offA = a - nodes.slice(0, na).reduce((s, n) => s + n.text.length, 0);
      const offB = b - nodes.slice(0, nb).reduce((s, n) => s + n.text.length, 0);
      const value = fields[key] === null || fields[key] === undefined ? '' : String(fields[key]);
      if (na === nb) texts[na] = texts[na].slice(0, offA) + value + texts[na].slice(offB + 1);
      else {
        texts[na] = texts[na].slice(0, offA) + value;
        for (let i = na + 1; i < nb; i++) texts[i] = '';
        texts[nb] = texts[nb].slice(offB + 1);
      }
      // Keep the original lengths for the next (earlier) match: only nodes ≥ na changed.
    }
    let res = '', last = 0;
    nodes.forEach((n, i) => {
      res += para.slice(last, n.start);
      const open = n.open.includes('xml:space') || textTag !== 'w:t' ? n.open : n.open.replace(/>$/, ' xml:space="preserve">');
      const body = xmlEsc(texts[i]);
      res += open + (lineBreak && texts[i].includes('\n') ? body.split('\n').join(`${n.close}${lineBreak}${open}`) : body) + n.close;
      last = n.start + n.len;
    });
    return res + para.slice(last);
  });
  return { xml: out, found };
}

/** List the placeholders in a file (so the model knows which fields to give). */
export function placeholders(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const zip = readZip(file);
  const keys = new Set();
  for (const part of partsOf(zip, ext)) {
    const { found } = fillXml(zip.get(part).toString('utf8'), {}, cfg(ext));
    found.forEach((k) => keys.add(k));
  }
  return [...keys];
}

const cfg = (ext) => (ext === 'docx' ? { textTag: 'w:t', paraTag: 'w:p', lineBreak: '<w:br/>' } : ext === 'pptx' ? { textTag: 'a:t', paraTag: 'a:p', lineBreak: '' } : { textTag: 't', paraTag: 'si', lineBreak: '' });

/** Fill template → new file. Returns { path, used, missing (placeholders with no value), unused (fields not in the file) }. */
export function fillTemplate(templateFile, fields, outFile) {
  const ext = path.extname(templateFile).slice(1).toLowerCase();
  if (!['docx', 'pptx', 'xlsx'].includes(ext)) throw new Error('template_file must be a .docx, .pptx or .xlsx file');
  const zip = readZip(templateFile);
  const values = Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [keyOf(k), v]));
  const seen = new Set();
  for (const part of partsOf(zip, ext)) {
    const conf = cfg(ext);
    // Excel inline strings live in <is>; shared strings in <si>.
    const passes = ext === 'xlsx' ? [conf, { ...conf, paraTag: 'is' }] : [conf];
    let xml = zip.get(part).toString('utf8');
    for (const c of passes) { const r = fillXml(xml, values, c); xml = r.xml; r.found.forEach((k) => seen.add(k)); }
    zip.set(part, Buffer.from(xml, 'utf8'));
  }
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  writeZip(zip, outFile);
  return { path: outFile, used: [...seen].filter((k) => k in values), missing: [...seen].filter((k) => !(k in values)), unused: Object.keys(values).filter((k) => !seen.has(k)) };
}
