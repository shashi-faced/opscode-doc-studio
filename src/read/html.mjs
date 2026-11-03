// HTML → blocks, read in Chrome (so the page's own markup decides what is a heading, list,
// table, quote or image). Scripts on the page are not run.
import fs from 'node:fs';
import path from 'node:path';

export async function htmlBlocks(browser, file) {
  const page = await browser.newPage({ javaScriptEnabled: false });
  try {
    const html = fs.readFileSync(file, 'utf8');
    // <base> keeps relative image paths working; content is set directly (no network wait).
    await page.setContent(html.replace(/<head(\s[^>]*)?>/i, (m) => `${m}<base href="file://${path.dirname(path.resolve(file))}/">`), { waitUntil: 'domcontentloaded' });
    return await page.evaluate(() => {
      const blocks = [];
      const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
      const inline = (el) => {
        let s = '';
        el.childNodes.forEach((n) => {
          if (n.nodeType === 3) s += n.data;
          else if (n.nodeType === 1) {
            const t = n.tagName;
            if (['UL', 'OL', 'TABLE', 'SCRIPT', 'STYLE'].includes(t)) return;
            const inner = inline(n);
            if (t === 'B' || t === 'STRONG') s += inner.trim() ? `*${inner.trim()}* ` : '';
            else if (t === 'I' || t === 'EM') s += inner.trim() ? `_${inner.trim()}_ ` : '';
            else if (t === 'CODE') s += `\`${inner}\``;
            else if (t === 'A' && /^(https?:|mailto:)/.test(n.getAttribute('href') || '')) s += `[${clean(inner)}](${n.getAttribute('href')})`;
            else if (t === 'BR') s += '\n';
            else s += inner;
          }
        });
        return s;
      };
      const text = (el) => clean(inline(el)).replace(/ ([.,;:!?])/g, '$1');
      const list = (el) => [...el.children].filter((li) => li.tagName === 'LI').map((li) => {
        const sub = li.querySelector(':scope > ul, :scope > ol');
        const t = text(li);
        return sub ? { text: t, items: [...sub.children].filter((x) => x.tagName === 'LI').map(text) } : t;
      });
      const walk = (el) => {
        for (const n of el.children) {
          const t = n.tagName;
          if (['SCRIPT', 'STYLE', 'NAV', 'NOSCRIPT', 'TEMPLATE', 'HEAD'].includes(t) || n.hidden) continue;
          if (/^H[1-6]$/.test(t)) { const s = text(n); if (s) blocks.push({ type: 'heading', text: s, level: Math.min(3, +t[1]) }); }
          else if (t === 'P') { const s = text(n); if (s) blocks.push({ type: 'paragraph', text: s }); n.querySelectorAll('img').forEach((i) => i.src && blocks.push({ type: 'image', src: i.src, ...(i.alt ? { caption: i.alt } : {}) })); }
          else if (t === 'UL' || t === 'OL') { const items = list(n); if (items.length) blocks.push({ type: t === 'UL' ? 'bullets' : 'numbered', items }); }
          else if (t === 'TABLE') {
            const rows = [...n.rows].map((r) => [...r.cells].map((c) => clean(c.innerText)));
            if (rows.length > 1) blocks.push({ type: 'table', columns: rows[0], rows: rows.slice(1) });
          } else if (t === 'BLOCKQUOTE') { const s = text(n); if (s) blocks.push({ type: 'quote', text: s }); }
          else if (t === 'PRE') blocks.push({ type: 'code', text: n.innerText.replace(/\n$/, '') });
          else if (t === 'HR') blocks.push({ type: 'divider' });
          else if (t === 'IMG') { if (n.src) blocks.push({ type: 'image', src: n.src, ...(n.alt ? { caption: n.alt } : {}) }); }
          else if (n.children.length) walk(n);
          else { const s = text(n); if (s) blocks.push({ type: 'paragraph', text: s }); }
        }
      };
      walk(document.body);
      let title = clean(document.title);
      if (blocks[0]?.type === 'heading' && (blocks[0].level === 1 || !title)) title = blocks.shift().text;
      // file:// image URLs → paths, so the spec stays readable.
      for (const b of blocks) if (b.type === 'image' && b.src.startsWith('file://')) b.src = decodeURIComponent(b.src.replace(/^file:\/\//, ''));
      return { title, blocks };
    });
  } finally {
    await page.close().catch(() => {});
  }
}
