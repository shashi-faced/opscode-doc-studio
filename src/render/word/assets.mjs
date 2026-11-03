// Pictures for the Word file. The writer runs twice: the first pass only records what it
// needs (charts, QR codes, images); those are turned into PNG/JPG here (Chrome draws the
// SVG charts with the packaged fonts), then the second pass builds the real document.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fontFaceCss } from '../theme.mjs';
import { renderChart } from '../html/chart.mjs';
import { qrSvg } from '../html/blocks.mjs';

const WORD_TYPES = new Set(['png', 'jpg', 'gif', 'bmp']);

/** Pixel size and type of a PNG / JPEG / GIF / BMP buffer (null for anything else). */
export function imageInfo(buf) {
  if (!buf || buf.length < 24) return null;
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return { type: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.toString('ascii', 0, 3) === 'GIF') return { type: 'gif', width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  if (buf[0] === 0x42 && buf[1] === 0x4d) return { type: 'bmp', width: buf.readInt32LE(18), height: Math.abs(buf.readInt32LE(22)) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { type: 'jpg', width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** Records and serves the pictures the Word writer asks for. */
export class WordAssets {
  constructor(theme, ctx) {
    this.theme = theme;
    this.ctx = ctx;
    this.want = new Map();
    this.have = new Map();
  }

  chart(block, width = 680, height = 320) {
    const key = `chart:${JSON.stringify([block.chart, block.labels, block.series, block.money, block.percent, width, height])}`;
    if (!this.have.has(key)) this.want.set(key, { kind: 'chart', block, width, height });
    return this.have.get(key) || null;
  }

  qr(text, size = 120) {
    const key = `qr:${size}:${text}`;
    if (!this.have.has(key)) this.want.set(key, { kind: 'qr', text, size });
    return this.have.get(key) || null;
  }

  image(src) {
    if (!src) return null;
    const key = `img:${src}`;
    if (!this.have.has(key)) this.want.set(key, { kind: 'image', src });
    return this.have.get(key) || null;
  }

  get pending() { return this.want.size > 0; }

  /** Turn every recorded request into a picture. getBrowser() is only called when Chrome is needed. */
  async resolve(getBrowser, buildDir) {
    const light = { ...this.theme, ink: '#0f172a', muted: '#64748b', border: '#e2e8f0', bg: '#ffffff' };
    const draw = [];
    for (const [key, job] of this.want) {
      if (job.kind === 'chart') {
        draw.push({ key, width: job.width, html: renderChart(job.block, { width: job.width, height: job.height, theme: light, currency: this.ctx.currency, locale: this.ctx.locale }) });
      } else if (job.kind === 'qr') {
        draw.push({ key, width: job.size, html: qrSvg(job.text, { size: job.size, color: '#0f172a' }) });
      } else {
        const buf = await loadImage(job.src, this.ctx.baseDir);
        if (!buf) { this.have.set(key, null); continue; }
        const info = imageInfo(buf);
        if (info && WORD_TYPES.has(info.type)) { this.have.set(key, { data: buf, ...info }); continue; }
        // WebP, SVG and other formats: Chrome redraws them as PNG.
        const ext = /<svg[\s>]/i.test(buf.subarray(0, 2000).toString('utf8')) ? 'svg' : 'img';
        const file = path.join(buildDir, `word-src-${draw.length}.${ext}`);
        fs.writeFileSync(file, buf);
        draw.push({ key, image: pathToFileURL(file).href });
      }
    }
    this.want.clear();
    if (!draw.length) return;
    const browser = await getBrowser();
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 });
    try {
      for (const d of draw) {
        const body = d.image
          ? `<img id="c" src="${d.image}" style="display:block;max-width:1600px;max-height:1600px"/>`
          : `<div id="c" style="width:${d.width}px;display:inline-block">${d.html}</div>`;
        const file = path.join(buildDir, `word-asset.html`);
        fs.writeFileSync(file, `<!doctype html><html><head><meta charset="utf-8"><style>${fontFaceCss()}body{margin:0;background:#fff;font-family:Hind,sans-serif}svg{display:block}</style></head><body>${body}</body></html>`);
        await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        const el = await page.$('#c');
        const box = el && (await el.boundingBox());
        if (!box || box.width < 2 || box.height < 2) { this.have.set(d.key, null); continue; }
        const data = await el.screenshot({ type: 'png' });
        this.have.set(d.key, { data, type: 'png', width: Math.round(box.width), height: Math.round(box.height) });
      }
    } finally {
      await page.close().catch(() => {});
    }
  }
}

async function loadImage(src, baseDir) {
  try {
    if (/^data:/i.test(src)) {
      const m = /^data:[^;,]*(;base64)?,(.*)$/is.exec(src);
      return m ? Buffer.from(m[1] ? m[2] : decodeURIComponent(m[2]), m[1] ? 'base64' : 'utf8') : null;
    }
    if (/^https?:/i.test(src)) {
      const res = await fetch(src, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      return buf.length > 15 * 1024 * 1024 ? null : buf;
    }
    const p = path.resolve(baseDir || process.cwd(), src.replace(/^file:\/\//, '').replace(/^~(?=\/)/, process.env.HOME || '~'));
    return fs.existsSync(p) ? fs.readFileSync(p) : null;
  } catch {
    return null;
  }
}
