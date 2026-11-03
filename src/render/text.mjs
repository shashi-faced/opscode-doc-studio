// Blocks → Markdown / plain text (for the text kind and block-based documents).
import { formatMoney, formatNumber, formatDate } from '../layout/locale.mjs';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const plain = (s) => String(s ?? '').replace(/\*(\S[^*]*?)\*/g, '$1').replace(/_(\S[^_]*?)_/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)');
const md = (s) => String(s ?? '').replace(/\*(\S[^*]*?)\*/g, '**$1**');

function cell(v, kind, ctx) {
  if (kind === 'money' && isNum(v)) return formatMoney(v, ctx);
  if (isNum(v)) return formatNumber(v, ctx);
  return String(v ?? '');
}

function blockLines(b, ctx, mode) {
  const t = mode === 'md' ? md : plain;
  switch (b.type) {
    case 'heading': return mode === 'md' ? [`${'#'.repeat(Math.min(6, (b.level || 2) + 1))} ${plain(b.text)}`, ''] : [plain(b.text).toUpperCase(), ''];
    case 'paragraph': return [t(b.text), ''];
    case 'bullets': case 'numbered': {
      const out = [];
      (b.items || []).forEach((x, i) => {
        const mark = b.type === 'bullets' ? '-' : `${i + 1}.`;
        out.push(`${mark} ${t(typeof x === 'string' ? x : x.text)}`);
        if (x && typeof x === 'object' && Array.isArray(x.items)) x.items.forEach((y) => out.push(`  - ${t(typeof y === 'string' ? y : y.text)}`));
      });
      return [...out, ''];
    }
    case 'table': {
      const cols = b.columns || [];
      const kinds = cols.map((c) => ((b.money || []).includes(c) ? 'money' : null));
      const rows = (b.rows || []).map((r) => cols.map((_, i) => cell(r[i], kinds[i], ctx)));
      if (mode === 'md') return [`| ${cols.join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`), ''];
      const w = cols.map((c, i) => Math.max(String(c).length, ...rows.map((r) => r[i].length)));
      const fmt = (r) => r.map((c, i) => String(c).padEnd(w[i])).join('  ').trimEnd();
      return [fmt(cols), w.map((n) => '-'.repeat(n)).join('  '), ...rows.map(fmt), ''];
    }
    case 'chart': {
      const head = b.title ? [mode === 'md' ? `**${plain(b.title)}**` : plain(b.title)] : [];
      const rows = (b.labels || []).map((l, i) => [l, ...(b.series || []).map((s) => cell(s.values?.[i], null, ctx))]);
      return [...head, ...blockLines({ type: 'table', columns: ['', ...(b.series || []).map((s) => s.name || 'Value')], rows }, ctx, mode)];
    }
    case 'image': return mode === 'md' ? [`![${b.caption || ''}](${b.src})`, ''] : [b.caption ? `[Image: ${b.caption}]` : '[Image]', ''];
    case 'kv': return [...(b.items || []).map((x) => (mode === 'md' ? `- **${plain(x.label)}:** ${md(x.value)}` : `${plain(x.label)}: ${plain(x.value)}`)), ''];
    case 'stats': return [(b.items || []).map((x) => `${x.value} ${x.label || ''}`.trim()).join(' · '), ''];
    case 'quote': return [`> ${t(b.text)}${b.author ? ` — ${plain(b.author)}` : ''}`, ''];
    case 'callout': return [mode === 'md' ? `> **${(b.tone || 'note').toUpperCase()}:** ${md(b.text)}` : `[${(b.tone || 'note').toUpperCase()}] ${plain(b.text)}`, ''];
    case 'code': return mode === 'md' ? ['```' + (b.language || ''), b.text, '```', ''] : [b.text, ''];
    case 'divider': return [mode === 'md' ? '---' : '-'.repeat(40), ''];
    case 'signature': return ['', `${plain(b.name)}${b.role ? `, ${plain(b.role)}` : ''}`, ''];
    case 'qr': return [`${b.caption || 'Link'}: ${b.text}`, ''];
    default: return [];
  }
}

/** Markdown or plain text for a block-based spec. Returns null if the template has no text form. */
export function renderText(spec, ctx, mode = 'md') {
  if (!['custom', 'note', 'report', 'meeting-notes'].includes(spec.template)) return null;
  const lines = [];
  if (spec.title) lines.push(mode === 'md' ? `# ${plain(spec.title)}` : plain(spec.title).toUpperCase(), '');
  if (spec.subtitle) lines.push(plain(spec.subtitle), '');
  if (spec.template === 'report' && (spec.author || spec.date)) lines.push([spec.author, spec.date ? formatDate(spec.date, ctx) : ''].filter(Boolean).join(' · '), '');
  if (spec.summary) lines.push(...blockLines({ type: 'heading', text: 'Executive summary', level: 1 }, ctx, mode), ...[].concat(spec.summary).flatMap((p) => [mode === 'md' ? md(p) : plain(p), '']));
  if (spec.template === 'meeting-notes') {
    const add = (title, blocks) => { lines.push(...blockLines({ type: 'heading', text: title, level: 1 }, ctx, mode)); blocks.forEach((b) => lines.push(...blockLines(b, ctx, mode))); };
    if (spec.date) lines.push(formatDate(spec.date, ctx), '');
    if (spec.attendees?.length) add('Attendees', [{ type: 'paragraph', text: spec.attendees.join(', ') }]);
    if (spec.agenda?.length) add('Agenda', [{ type: 'numbered', items: spec.agenda }]);
    if (spec.notes) add('Discussion', [].concat(spec.notes).map((text) => ({ type: 'paragraph', text })));
    if (spec.decisions?.length) add('Decisions', [{ type: 'bullets', items: spec.decisions }]);
    if (spec.actions?.length) add('Action items', [{ type: 'table', columns: ['Task', 'Owner', 'Due'], rows: spec.actions.map((a) => [a.task, a.owner || '', a.due || '']) }]);
  }
  for (const s of spec.sections || []) {
    if (s.heading) lines.push(...blockLines({ type: 'heading', text: s.heading, level: 1 }, ctx, mode));
    for (const b of s.blocks || []) lines.push(...blockLines(b, ctx, mode));
  }
  for (const b of spec.blocks || []) lines.push(...blockLines(b, ctx, mode));
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
