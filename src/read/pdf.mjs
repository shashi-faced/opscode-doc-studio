// PDFs through pdf.js inside a Chrome page: text per page (with simple line rebuilding)
// and page pictures. No native PDF tools needed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PDFJS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'vendor', 'pdf.browser.js');

/** Open a PDF in a fresh page; returns { page, pages, close }. */
export async function openPdf(browser, file) {
  const data = fs.readFileSync(file);
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 });
  await page.setContent('<!doctype html><html><body style="margin:0;background:#fff"></body></html>');
  await page.addScriptTag({ path: PDFJS });
  const pages = await page.evaluate(async (b64) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    window.__pdf = await window.pdfjsLib.getDocument({ data: bytes, useSystemFonts: true, isEvalSupported: false }).promise;
    return window.__pdf.numPages;
  }, data.toString('base64')).catch((e) => { throw new Error(/password/i.test(e.message) ? 'this PDF is password-protected' : `this file could not be read as a PDF (${e.message})`); });
  return { page, pages, close: () => page.close().catch(() => {}) };
}

/** Text of the given pages (1-based list), rebuilt into lines by position. */
export async function pdfText(doc, pageList) {
  return doc.page.evaluate(async (list) => {
    const out = [];
    for (const n of list) {
      const p = await window.__pdf.getPage(n);
      const tc = await p.getTextContent();
      // Group items into lines by their baseline (y), then order left to right.
      const lines = [];
      for (const it of tc.items) {
        if (!('str' in it)) continue;
        const y = it.transform[5], x = it.transform[4], h = Math.abs(it.transform[3]) || it.height || 10;
        let line = lines.find((l) => Math.abs(l.y - y) < h * 0.5);
        if (!line) { line = { y, h, parts: [] }; lines.push(line); }
        line.parts.push({ x, w: it.width, s: it.str });
      }
      lines.sort((a, b) => b.y - a.y);
      const text = [];
      let prevY = null, prevH = 0;
      for (const l of lines) {
        l.parts.sort((a, b) => a.x - b.x);
        let s = '', end = null;
        for (const pt of l.parts) {
          if (end !== null) { const gap = pt.x - end; if (gap > l.h * 1.2) s += '  |  '; else if (gap > l.h * 0.15 && !s.endsWith(' ') && !pt.s.startsWith(' ')) s += ' '; }
          s += pt.s;
          end = pt.x + pt.w;
        }
        if (prevY !== null && prevY - l.y > Math.max(prevH, l.h) * 1.9) text.push('');
        if (s.trim()) text.push(s.replace(/\s+$/, ''));
        prevY = l.y; prevH = l.h;
      }
      out.push({ page: n, text: text.join('\n').replace(/\n{3,}/g, '\n\n').trim() });
    }
    return out;
  }, pageList);
}

/** PNG of one page at the given width in pixels. */
export async function pdfPagePng(doc, n, { width = 1240 } = {}) {
  const b64 = await doc.page.evaluate(async ({ n, width }) => {
    const p = await window.__pdf.getPage(n);
    const v1 = p.getViewport({ scale: 1 });
    const vp = p.getViewport({ scale: width / v1.width });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await p.render({ canvasContext: ctx, viewport: vp }).promise;
    return c.toDataURL('image/png').split(',')[1];
  }, { n, width });
  return Buffer.from(b64, 'base64');
}
