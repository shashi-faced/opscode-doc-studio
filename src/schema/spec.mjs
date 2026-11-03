// The doc spec vocabulary: kinds, outputs, themes, sizes, blocks, slide layouts,
// spreadsheet column types, and the aliases small models tend to use instead.

export const KINDS = ['document', 'presentation', 'spreadsheet', 'image', 'text'];

/** Formats each kind can produce; the first is the default. */
export const OUTPUTS = {
  document: ['pdf', 'docx', 'html', 'md', 'png'],
  presentation: ['pptx', 'pdf', 'png'],
  spreadsheet: ['xlsx', 'csv', 'pdf'],
  image: ['png', 'jpg', 'webp', 'pdf', 'html'],
  text: ['md', 'txt', 'html', 'docx', 'pdf'],
};

export const OUTPUT_ALIASES = {
  jpeg: 'jpg', word: 'docx', doc: 'docx', msword: 'docx', excel: 'xlsx', xls: 'xlsx', sheet: 'xlsx', spreadsheet: 'xlsx',
  powerpoint: 'pptx', ppt: 'pptx', slides: 'pptx', markdown: 'md', text: 'txt', plain: 'txt', image: 'png', picture: 'png',
  web: 'html', htm: 'html', webpage: 'html',
};

/** Output → kind, used when the model gives an output but no kind/template. */
export const OUTPUT_KIND = { pptx: 'presentation', xlsx: 'spreadsheet', csv: 'spreadsheet', png: 'image', jpg: 'image', webp: 'image', docx: 'document', pdf: 'document', md: 'text', txt: 'text', html: 'document' };

export const THEMES = ['corporate', 'modern', 'minimal', 'elegant', 'bold', 'festive', 'dark'];
export const THEME_ALIASES = { professional: 'corporate', business: 'corporate', formal: 'corporate', clean: 'minimal', simple: 'minimal', classic: 'elegant', luxury: 'elegant', vibrant: 'bold', colorful: 'bold', colourful: 'bold', diwali: 'festive', holi: 'festive', festival: 'festive', night: 'dark', black: 'dark' };

export const PAGE_SIZES = ['A4', 'A5', 'A3', 'Letter', 'Legal'];

/** Image canvas sizes in pixels. */
export const IMAGE_SIZES = {
  'instagram-post': [1080, 1080],
  'instagram-portrait': [1080, 1350],
  story: [1080, 1920],
  'youtube-thumbnail': [1280, 720],
  'linkedin-post': [1200, 627],
  'linkedin-banner': [1584, 396],
  'og-image': [1200, 630],
  'facebook-cover': [1640, 624],
  'twitter-post': [1600, 900],
  a4: [1240, 1754],
  a5: [874, 1240],
  'business-card': [1050, 600],
  'certificate': [1754, 1240],
  widescreen: [1920, 1080],
};
export const SIZE_ALIASES = {
  insta: 'instagram-post', instagram: 'instagram-post', ig: 'instagram-post', square: 'instagram-post', post: 'instagram-post', '1:1': 'instagram-post',
  portrait: 'instagram-portrait', '4:5': 'instagram-portrait', reel: 'story', stories: 'story', status: 'story', whatsapp: 'story', '9:16': 'story', vertical: 'story',
  youtube: 'youtube-thumbnail', thumbnail: 'youtube-thumbnail', '16:9': 'youtube-thumbnail', linkedin: 'linkedin-post', twitter: 'twitter-post', x: 'twitter-post',
  og: 'og-image', 'open-graph': 'og-image', banner: 'linkedin-banner', 'facebook': 'facebook-cover', card: 'business-card', 'visiting-card': 'business-card', hd: 'widescreen', '1080p': 'widescreen',
};

export const BLOCK_TYPES = {
  heading: { required: ['text'], optional: ['level'] },
  paragraph: { required: ['text'], optional: [] },
  bullets: { required: ['items'], optional: [] },
  numbered: { required: ['items'], optional: [] },
  table: { required: ['columns', 'rows'], optional: ['money', 'percent', 'total', 'widths', 'striped', 'caption', 'footer', 'compact'] },
  chart: { required: ['chart', 'labels', 'series'], optional: ['title', 'money', 'percent'] },
  image: { required: ['src'], optional: ['caption', 'width', 'alt'] },
  kv: { required: ['items'], optional: ['columns'] },
  stats: { required: ['items'], optional: [] },
  quote: { required: ['text'], optional: ['author'] },
  callout: { required: ['text'], optional: ['tone', 'title'] },
  code: { required: ['text'], optional: ['language'] },
  divider: { required: [], optional: [] },
  pagebreak: { required: [], optional: [] },
  spacer: { required: [], optional: ['size'] },
  signature: { required: ['name'], optional: ['role', 'image', 'date'] },
  toc: { required: [], optional: ['title'] },
  qr: { required: ['text'], optional: ['caption', 'size'] },
};
export const BLOCK_ALIASES = {
  bullet: 'bullets', list: 'bullets', ul: 'bullets', unordered: 'bullets', points: 'bullets', 'bullet-list': 'bullets',
  ol: 'numbered', ordered: 'numbered', steps: 'numbered', 'numbered-list': 'numbered',
  p: 'paragraph', para: 'paragraph', text: 'paragraph', body: 'paragraph',
  h: 'heading', h1: 'heading', h2: 'heading', h3: 'heading', title: 'heading', header: 'heading', subheading: 'heading',
  img: 'image', picture: 'image', photo: 'image', figure: 'image', logo: 'image',
  graph: 'chart', plot: 'chart',
  keyvalue: 'kv', 'key-value': 'kv', details: 'kv', fields: 'kv', info: 'kv', definition: 'kv',
  stat: 'stats', metrics: 'stats', kpi: 'stats', kpis: 'stats', numbers: 'stats', highlights: 'stats',
  blockquote: 'quote', testimonial: 'quote',
  note: 'callout', alert: 'callout', tip: 'callout', warning: 'callout', important: 'callout', box: 'callout',
  hr: 'divider', line: 'divider', separator: 'divider', rule: 'divider',
  'page-break': 'pagebreak', break: 'pagebreak', newpage: 'pagebreak', 'new-page': 'pagebreak',
  space: 'spacer', gap: 'spacer', sign: 'signature', contents: 'toc', 'table-of-contents': 'toc', qrcode: 'qr', 'qr-code': 'qr', upi: 'qr',
  grid: 'table', tabular: 'table',
};
/** Callout tone implied by an alias (note → info, warning → warning …). */
export const CALLOUT_TONE_FROM_ALIAS = { note: 'info', alert: 'danger', tip: 'success', warning: 'warning', important: 'warning', info: 'info' };
export const CALLOUT_TONES = ['info', 'success', 'warning', 'danger'];

export const CHART_TYPES = ['bar', 'column', 'line', 'area', 'pie', 'donut', 'stacked'];
export const CHART_ALIASES = { doughnut: 'donut', ring: 'donut', histogram: 'column', vertical: 'column', horizontal: 'bar', 'stacked-bar': 'stacked', 'stacked-column': 'stacked', trend: 'line', 'line-chart': 'line', 'bar-chart': 'bar', 'pie-chart': 'pie' };

/** Presentation slide layouts: required and optional fields. */
export const SLIDE_LAYOUTS = {
  title: { required: ['title'], optional: ['subtitle', 'image', 'date'] },
  section: { required: ['title'], optional: ['subtitle'] },
  bullets: { required: ['title', 'bullets'], optional: ['image'] },
  'two-column': { required: ['title', 'left', 'right'], optional: [] },
  image: { required: ['image'], optional: ['title', 'caption'] },
  'image-left': { required: ['title', 'image'], optional: ['bullets', 'text'] },
  chart: { required: ['title', 'chart', 'labels', 'series'], optional: ['caption', 'money', 'percent'] },
  table: { required: ['title', 'columns', 'rows'], optional: ['caption', 'money'] },
  stats: { required: ['title', 'stats'], optional: ['caption'] },
  quote: { required: ['quote'], optional: ['author', 'role', 'image'] },
  timeline: { required: ['title', 'steps'], optional: [] },
  team: { required: ['title', 'people'], optional: [] },
  comparison: { required: ['title', 'options'], optional: [] },
  closing: { required: ['title'], optional: ['subtitle', 'contact'] },
};
export const SLIDE_COMMON = ['layout', 'notes', 'background'];
export const LAYOUT_ALIASES = {
  'title-slide': 'title', cover: 'title', intro: 'title', opening: 'title', hero: 'title',
  divider: 'section', chapter: 'section', 'section-header': 'section',
  list: 'bullets', points: 'bullets', agenda: 'bullets', content: 'bullets', text: 'bullets', 'bullet-points': 'bullets',
  split: 'two-column', columns: 'two-column', 'two-columns': 'two-column', twocolumn: 'two-column',
  picture: 'image', photo: 'image', 'full-image': 'image', screenshot: 'image',
  'image-text': 'image-left', 'image-right': 'image-left', 'picture-text': 'image-left',
  graph: 'chart', numbers: 'stats', metrics: 'stats', kpi: 'stats', kpis: 'stats', stat: 'stats', traction: 'stats',
  testimonial: 'quote', review: 'quote', roadmap: 'timeline', steps: 'timeline', process: 'timeline', milestones: 'timeline',
  people: 'team', founders: 'team', vs: 'comparison', versus: 'comparison', compare: 'comparison', pricing: 'comparison',
  end: 'closing', thanks: 'closing', 'thank-you': 'closing', cta: 'closing', contact: 'closing', outro: 'closing', conclusion: 'closing',
};
/** Field names models use for slide fields. */
export const SLIDE_FIELD_ALIASES = { heading: 'title', headline: 'title', header: 'title', subheading: 'subtitle', subheadline: 'subtitle', subhead: 'subtitle', points: 'bullets', items: 'bullets', list: 'bullets', speaker_notes: 'notes', speakerNotes: 'notes', img: 'image', picture: 'image', metrics: 'stats', milestones: 'steps', members: 'people' };

export const LIMITS = {
  slideBullets: 6,          // more are split into a "(cont.)" slide
  slideTitleChars: 70,
  tableColumns: 12,
  imageHeadlineChars: 90,
};

/** Spreadsheet column types. */
export const COLUMN_TYPES = ['text', 'number', 'money', 'percent', 'date', 'formula', 'checkbox'];
export const COLUMN_TYPE_ALIASES = {
  string: 'text', str: 'text', name: 'text', currency: 'money', inr: 'money', rupees: 'money', rupee: 'money', amount: 'money', price: 'money', cost: 'money', rate: 'money', usd: 'money',
  int: 'number', integer: 'number', float: 'number', decimal: 'number', qty: 'number', quantity: 'number', count: 'number', numeric: 'number',
  pct: 'percent', '%': 'percent', percentage: 'percent', bool: 'checkbox', boolean: 'checkbox', 'yes-no': 'checkbox', yesno: 'checkbox', tick: 'checkbox',
  datetime: 'date', day: 'date', calc: 'formula', calculated: 'formula',
};
export const TOTAL_FUNCS = ['sum', 'avg', 'min', 'max', 'count'];
export const TOTAL_ALIASES = { total: 'sum', average: 'avg', mean: 'avg', minimum: 'min', maximum: 'max', counta: 'count', number: 'count' };
export const CONDITIONALS = ['negative-red', 'positive-green', 'top-3-green', 'bottom-3-red', 'databar', 'color-scale'];

/** Top-level fields every spec may have (template fields come on top of these). */
export const TOP_FIELDS = ['kind', 'template', 'output', 'file', 'title', 'subtitle', 'theme', 'brand', 'locale', 'currency', 'page', 'language', 'size', 'author', 'date', '$schema', 'notes'];
export const BRAND_FIELDS = ['name', 'logo', 'color', 'accent', 'font', 'tagline', 'website', 'phone', 'email', 'address'];

export const DEFAULTS = { theme: 'corporate', locale: 'en-IN', currency: 'INR', page: { size: 'A4', orientation: 'portrait' }, language: 'en' };
