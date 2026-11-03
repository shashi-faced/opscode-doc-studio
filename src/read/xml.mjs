// Small XML → tree parser for Office parts. Good enough for well-formed OOXML (no DTDs).
import { xmlText } from './zip.mjs';

const TOKEN = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
const ATTR = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Parse → root node { name: '#root', children }. Element: { name, attrs, children, parent }. Text: { text }. */
export function parseXml(xml) {
  const root = { name: '#root', attrs: {}, children: [] };
  let cur = root, m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(xml))) {
    if (m[1] !== undefined) cur.children.push({ text: m[1] });
    else if (m[2]) { if (cur.parent) cur = cur.parent; }
    else if (m[3]) {
      const attrs = {};
      let a;
      ATTR.lastIndex = 0;
      while ((a = ATTR.exec(m[4] || ''))) attrs[a[1]] = xmlText(a[2] ?? a[3] ?? '');
      const el = { name: m[3], attrs, children: [], parent: cur };
      cur.children.push(el);
      if (!m[5]) cur = el;
    } else if (m[6] !== undefined && cur !== root) cur.children.push({ text: xmlText(m[6]) });
  }
  return root;
}

export const kids = (n, name) => (n?.children || []).filter((c) => c.name && (!name || c.name === name));
export const kid = (n, name) => (n?.children || []).find((c) => c.name === name);
/** All descendants named `name` (depth-first), not descending into `stop` elements. */
export function all(n, name, stop) {
  const out = [];
  const walk = (x) => { for (const c of x.children || []) { if (!c.name) continue; if (c.name === name) out.push(c); if (!stop || !stop.includes(c.name)) walk(c); } };
  walk(n);
  return out;
}
export const first = (n, name) => all(n, name)[0];
export function textOf(n) {
  if (!n) return '';
  if (n.text !== undefined) return n.text;
  return (n.children || []).map(textOf).join('');
}
