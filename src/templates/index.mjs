// Template registry. A template = which kind it is, the fields the model fills (with
// short descriptions used in doc_templates), defaults, and an example spec to copy.
//
// Field spec: { t: type, req?, desc, fields? (object/array items), of? (array of primitives), enum?, max? }
// Types: string, text (string or list of paragraphs), number, money, percent, date, bool,
//        image, enum, object, array, blocks, slides, sheets

const S = (desc, extra = {}) => ({ t: 'string', desc, ...extra });
const R = (field) => ({ ...field, req: true });

const PARTY = {
  name: R(S('business or person name')),
  address: S('full address, lines separated by commas'),
  gstin: S('15-character GSTIN, if registered'),
  state: S('state name or code, e.g. Rajasthan or 08 (taken from GSTIN when given)'),
  phone: S('phone'), email: S('email'),
};
const ITEM = {
  name: R(S('item or service name')),
  hsn: S('HSN/SAC code'),
  qty: R({ t: 'number', desc: 'quantity' }),
  unit: S('unit, e.g. kg, pcs, hrs'),
  rate: R({ t: 'money', desc: 'price per unit before tax' }),
  gst: { t: 'percent', desc: 'GST rate for this item: 0, 5, 12, 18 or 28 (default: the invoice gst)' },
  discount: { t: 'percent', desc: 'discount percent on this line' },
};
const PAYMENT = { t: 'object', desc: 'how to pay', fields: { upi: S('UPI ID, e.g. shop@okhdfc (adds a QR code)'), bank: S('bank name'), account: S('account number'), ifsc: S('IFSC code'), terms: S('e.g. Due in 15 days') } };
const SIGNATURE = { t: 'object', desc: 'signature block', fields: { name: S('signer name'), role: S('e.g. Authorised Signatory'), image: { t: 'image', desc: 'signature image path' } } };

export const TEMPLATES = {
  // ── Documents ──────────────────────────────────────────────────────────
  invoice: {
    kind: 'document', desc: 'GST tax invoice (or plain invoice without GSTIN). The engine computes all totals, CGST/SGST or IGST, round-off and amount in words.',
    defaults: { output: ['pdf'] }, example: 'invoice.json',
    fields: {
      number: S('invoice number, e.g. INV-2026-041 (default: generated)'), date: { t: 'date', desc: 'invoice date (default: today)' }, due: { t: 'date', desc: 'due date' },
      seller: R({ t: 'object', desc: 'your business', fields: PARTY }), buyer: R({ t: 'object', desc: 'customer', fields: PARTY }),
      place_of_supply: S('state where goods/services are supplied (default: buyer state)'),
      items: R({ t: 'array', desc: 'line items', fields: ITEM }),
      gst: { t: 'percent', desc: 'default GST rate for items without one' },
      payment: PAYMENT, notes: { t: 'text', desc: 'notes for the customer' }, terms: { t: 'text', desc: 'terms and conditions' },
      signature: SIGNATURE,
    },
  },
  quotation: {
    kind: 'document', desc: 'Quotation / estimate. Same fields as invoice plus valid_until; marked "not a tax invoice".',
    defaults: { output: ['pdf'] }, example: 'invoice.json', like: 'invoice',
    fields: null, extraFields: { valid_until: { t: 'date', desc: 'quote valid until' } },
  },
  receipt: {
    kind: 'document', desc: 'Payment receipt with amount in words.', defaults: { output: ['pdf'] }, example: 'receipt.json',
    fields: {
      number: S('receipt number (default: generated)'), date: { t: 'date', desc: 'date received (default: today)' },
      from: R(S('who paid')), amount: R({ t: 'money', desc: 'amount received' }), for: R(S('what the payment is for')),
      mode: S('Cash, UPI, Cheque, Bank transfer'), reference: S('transaction / cheque number'),
      seller: R({ t: 'object', desc: 'your business', fields: PARTY }), signature: SIGNATURE,
    },
  },
  resume: {
    kind: 'document', desc: 'Resume / CV, ATS-friendly. Output PDF and/or DOCX.', defaults: { output: ['pdf', 'docx'], theme: 'modern' }, example: 'resume.json',
    fields: {
      name: R(S('full name')), headline: S('e.g. Software Engineer · React, Node.js'), photo: { t: 'image', desc: 'optional photo' },
      contact: { t: 'object', desc: 'contact details', fields: { email: S('email'), phone: S('phone'), location: S('city'), linkedin: S('LinkedIn URL'), github: S('GitHub URL'), website: S('website') } },
      summary: { t: 'text', desc: '2-4 sentence summary' },
      experience: { t: 'array', desc: 'jobs, newest first', fields: { role: R(S('job title')), company: R(S('company')), location: S('city'), start: S('e.g. Jan 2024'), end: S('e.g. Present'), points: { t: 'array', of: 'string', desc: 'achievements, start with a verb, include numbers' } } },
      education: { t: 'array', desc: 'degrees, newest first', fields: { degree: R(S('degree')), school: R(S('college / school')), year: S('year or range'), score: S('CGPA / percentage') } },
      skills: { t: 'array', of: 'string', desc: 'skills' },
      projects: { t: 'array', desc: 'projects', fields: { name: R(S('project name')), description: S('one or two lines'), link: S('URL') } },
      certifications: { t: 'array', of: 'string', desc: 'certifications' }, languages: { t: 'array', of: 'string', desc: 'languages spoken' },
    },
  },
  letter: {
    kind: 'document', desc: 'Formal letter or cover letter on a letterhead (brand).', defaults: { output: ['pdf', 'docx'] }, example: 'letter.json',
    fields: {
      from: { t: 'object', desc: 'sender', fields: { name: S('name'), address: S('address'), phone: S('phone'), email: S('email') } },
      to: R({ t: 'object', desc: 'recipient', fields: { name: R(S('name / designation')), company: S('company'), address: S('address') } }),
      date: { t: 'date', desc: 'letter date (default today)' }, subject: S('subject line'),
      salutation: S('e.g. Dear Sir/Madam'), body: R({ t: 'text', desc: 'paragraphs (a list of strings)' }),
      closing: S('e.g. Yours sincerely'), signature: SIGNATURE,
    },
  },
  report: {
    kind: 'document', desc: 'Report with cover page, table of contents, sections of blocks (text, tables, charts).', defaults: { output: ['pdf', 'docx'] }, example: 'report.json',
    fields: {
      title: R(S('report title')), subtitle: S('subtitle'), author: S('author / department'), date: { t: 'date', desc: 'report date' },
      summary: { t: 'text', desc: 'executive summary' }, cover: { t: 'bool', desc: 'add a cover page (default true)' }, toc: { t: 'bool', desc: 'add a table of contents (default true when 5+ sections)' },
      sections: R({ t: 'blocks', desc: 'sections: [{ heading, blocks: [...] }]' }),
    },
  },
  proposal: {
    kind: 'document', desc: 'Business proposal with scope, timeline and pricing (totals computed).', defaults: { output: ['pdf', 'docx'] }, example: null,
    fields: {
      title: R(S('proposal title')), client: R({ t: 'object', desc: 'client', fields: { name: R(S('client name')), contact: S('contact person') } }),
      date: { t: 'date', desc: 'date' }, valid_until: { t: 'date', desc: 'offer valid until' }, summary: { t: 'text', desc: 'summary' },
      sections: { t: 'blocks', desc: 'problem, solution, scope … as sections' },
      timeline: { t: 'array', desc: 'phases', fields: { label: R(S('phase / week')), text: R(S('what happens')) } },
      pricing: { t: 'array', desc: 'price lines', fields: { name: R(S('item')), qty: { t: 'number', desc: 'quantity (default 1)' }, rate: R({ t: 'money', desc: 'price' }) } },
      gst: { t: 'percent', desc: 'GST on pricing' }, signature: SIGNATURE,
    },
  },
  certificate: {
    kind: 'document', desc: 'Certificate (participation, completion, achievement, appreciation). Landscape; also as PNG.', defaults: { output: ['pdf', 'png'], page: { size: 'A4', orientation: 'landscape' }, theme: 'elegant' }, example: 'certificate.json',
    fields: {
      heading: S('e.g. Certificate of Participation'), recipient: R(S('name of the person')), achievement: R(S('for what, one sentence')),
      date: { t: 'date', desc: 'date' }, issuer: S('organisation name (default brand name)'), id: S('certificate number'),
      signatures: { t: 'array', desc: '1-3 signatures', fields: { name: R(S('signer')), role: S('designation'), image: { t: 'image', desc: 'signature image' } } },
    },
  },
  'meeting-notes': {
    kind: 'document', desc: 'Minutes of meeting with decisions and action items.', defaults: { output: ['pdf', 'docx'] }, example: null,
    fields: {
      title: R(S('meeting title')), date: R({ t: 'date', desc: 'date' }), attendees: { t: 'array', of: 'string', desc: 'attendees' },
      agenda: { t: 'array', of: 'string', desc: 'agenda points' }, notes: { t: 'text', desc: 'discussion notes' },
      decisions: { t: 'array', of: 'string', desc: 'decisions' },
      actions: { t: 'array', desc: 'action items', fields: { task: R(S('task')), owner: S('owner'), due: { t: 'date', desc: 'due date' } } },
    },
  },
  custom: {
    kind: 'document', desc: 'Any document: free sections of blocks (headings, text, lists, tables, charts, images …).', defaults: { output: ['pdf'] }, example: 'report.json',
    fields: { sections: { t: 'blocks', desc: 'sections: [{ heading, blocks }] — or use "blocks" directly' }, blocks: { t: 'blocks', desc: 'blocks without sections' } },
  },

  // ── Presentations ──────────────────────────────────────────────────────
  'pitch-deck': { kind: 'presentation', desc: 'Startup / product pitch deck (8-12 slides).', defaults: { output: ['pptx'] }, example: 'pitch-deck.json', outline: ['title', 'bullets:Problem', 'bullets:Solution', 'image-left:Product', 'stats:Traction', 'chart:Growth', 'comparison:Competition', 'timeline:Roadmap', 'team:Team', 'bullets:The ask', 'closing'], fields: { slides: R({ t: 'slides', desc: 'slides in order' }) } },
  'product-launch': { kind: 'presentation', desc: 'Product launch / feature announcement deck.', defaults: { output: ['pptx'] }, example: 'pitch-deck.json', outline: ['title', 'bullets:Why', 'image:Meet the product', 'bullets:Key features', 'stats:Results', 'comparison:Plans', 'closing'], fields: { slides: R({ t: 'slides', desc: 'slides in order' }) } },
  training: { kind: 'presentation', desc: 'Training / workshop deck.', defaults: { output: ['pptx'] }, example: 'pitch-deck.json', outline: ['title', 'bullets:Agenda', 'section', 'bullets', 'image-left', 'bullets:Summary', 'closing'], fields: { slides: R({ t: 'slides', desc: 'slides in order' }) } },
  lesson: { kind: 'presentation', desc: 'Classroom lesson (for teachers): objectives, concepts, examples, quiz.', defaults: { output: ['pptx', 'pdf'] }, example: 'lesson.json', outline: ['title', 'bullets:Learning objectives', 'section', 'image-left:Concept', 'bullets:Example', 'bullets:Quick quiz', 'closing:Homework'], fields: { slides: R({ t: 'slides', desc: 'slides in order' }) } },
  'project-status': { kind: 'presentation', desc: 'Project status update: progress, timeline, risks, next steps.', defaults: { output: ['pptx'] }, example: 'project-status.json', outline: ['title', 'stats:Progress', 'timeline:Milestones', 'table:Tasks', 'bullets:Risks', 'bullets:Next steps', 'closing'], fields: { slides: R({ t: 'slides', desc: 'slides in order' }) } },
  'custom-deck': { kind: 'presentation', desc: 'Any presentation: write your own slides.', defaults: { output: ['pptx'] }, example: 'pitch-deck.json', fields: { slides: R({ t: 'slides', desc: 'slides in order' }) } },

  // ── Spreadsheets ───────────────────────────────────────────────────────
  budget: {
    kind: 'spreadsheet', desc: 'Budget: planned vs actual by category, with difference and totals.', defaults: { output: ['xlsx'] }, example: 'budget.json',
    columns: [
      { key: 'category', header: 'Category', type: 'text' }, { key: 'type', header: 'Type', type: 'text' },
      { key: 'planned', header: 'Planned', type: 'money' }, { key: 'actual', header: 'Actual', type: 'money' },
      { key: 'difference', header: 'Difference', type: 'money', formula: '[planned] - [actual]', conditional: 'negative-red' },
    ],
    totals: { planned: 'sum', actual: 'sum', difference: 'sum' },
    fields: { period: S('e.g. November 2026'), rows: R({ t: 'array', desc: 'one row per category: { category, type: Income|Expense, planned, actual }' }), chart: { t: 'object', desc: 'optional chart: { "chart": "bar", "labels": "category", "values": ["planned", "actual"] }', fields: {} } },
  },
  'sales-log': {
    kind: 'spreadsheet', desc: 'Sales register with amount, GST and totals.', defaults: { output: ['xlsx'] }, example: 'sales-log.json',
    columns: [
      { key: 'date', header: 'Date', type: 'date' }, { key: 'invoice', header: 'Invoice', type: 'text' }, { key: 'customer', header: 'Customer', type: 'text' },
      { key: 'item', header: 'Item', type: 'text' }, { key: 'qty', header: 'Qty', type: 'number' }, { key: 'rate', header: 'Rate', type: 'money' },
      { key: 'amount', header: 'Amount', type: 'money', formula: '[qty] * [rate]' }, { key: 'gst', header: 'GST %', type: 'percent' },
      { key: 'tax', header: 'GST', type: 'money', formula: '[amount] * [gst]' }, { key: 'total', header: 'Total', type: 'money', formula: '[amount] + [tax]' },
    ],
    totals: { qty: 'sum', amount: 'sum', tax: 'sum', total: 'sum' },
    fields: { period: S('e.g. November 2026'), rows: R({ t: 'array', desc: 'one row per sale: { date, invoice, customer, item, qty, rate, gst }' }) },
  },
  inventory: {
    kind: 'spreadsheet', desc: 'Stock register with value and reorder status.', defaults: { output: ['xlsx'] }, example: 'inventory.json',
    columns: [
      { key: 'sku', header: 'SKU', type: 'text' }, { key: 'item', header: 'Item', type: 'text' }, { key: 'category', header: 'Category', type: 'text' },
      { key: 'qty', header: 'In stock', type: 'number' }, { key: 'reorder', header: 'Reorder level', type: 'number' }, { key: 'cost', header: 'Unit cost', type: 'money' },
      { key: 'value', header: 'Stock value', type: 'money', formula: '[qty] * [cost]' }, { key: 'status', header: 'Status', type: 'text', formula: 'IF([qty] <= [reorder], "Reorder", "OK")' },
    ],
    totals: { qty: 'sum', value: 'sum' },
    fields: { rows: R({ t: 'array', desc: 'one row per item: { sku, item, category, qty, reorder, cost }' }) },
  },
  attendance: {
    kind: 'spreadsheet', desc: 'Monthly attendance grid (one column per day) with present/absent counts and percentage.', defaults: { output: ['xlsx'] }, example: 'attendance.json',
    fields: {
      month: R(S('month name or number, e.g. November')), year: R({ t: 'number', desc: 'year' }), class: S('class / team name'),
      people: R({ t: 'array', of: 'string', desc: 'names, one per row' }),
      holidays: { t: 'array', of: 'number', desc: 'day numbers that are holidays (Sundays are added automatically)' },
      marks: { t: 'object', desc: 'optional: { "Name": "PPAP…" } one letter per working day (P present, A absent, L leave)' },
    },
  },
  'price-list': {
    kind: 'spreadsheet', desc: 'Price list with GST-inclusive price.', defaults: { output: ['xlsx', 'pdf'] }, example: 'price-list.json',
    columns: [
      { key: 'item', header: 'Item', type: 'text' }, { key: 'category', header: 'Category', type: 'text' }, { key: 'unit', header: 'Unit', type: 'text' },
      { key: 'price', header: 'Price', type: 'money' }, { key: 'gst', header: 'GST %', type: 'percent' }, { key: 'final', header: 'Price incl. GST', type: 'money', formula: '[price] * (1 + [gst])' },
    ],
    fields: { rows: R({ t: 'array', desc: 'one row per item: { item, category, unit, price, gst }' }) },
  },
  'expense-claim': {
    kind: 'spreadsheet', desc: 'Employee expense claim with total.', defaults: { output: ['xlsx', 'pdf'] }, example: 'expense-claim.json',
    columns: [
      { key: 'date', header: 'Date', type: 'date' }, { key: 'category', header: 'Category', type: 'text' }, { key: 'description', header: 'Description', type: 'text' },
      { key: 'amount', header: 'Amount', type: 'money' }, { key: 'receipt', header: 'Receipt', type: 'checkbox' },
    ],
    totals: { amount: 'sum' },
    fields: { employee: S('employee name'), period: S('claim period'), rows: R({ t: 'array', desc: 'one row per expense: { date, category, description, amount, receipt }' }) },
  },
  'gst-summary': {
    kind: 'spreadsheet', desc: 'GST summary of invoices (taxable value, CGST, SGST, IGST).', defaults: { output: ['xlsx'] }, example: 'gst-summary.json',
    columns: [
      { key: 'invoice', header: 'Invoice', type: 'text' }, { key: 'date', header: 'Date', type: 'date' }, { key: 'party', header: 'Party', type: 'text' }, { key: 'gstin', header: 'GSTIN', type: 'text' },
      { key: 'taxable', header: 'Taxable value', type: 'money' }, { key: 'cgst', header: 'CGST', type: 'money' }, { key: 'sgst', header: 'SGST', type: 'money' }, { key: 'igst', header: 'IGST', type: 'money' },
      { key: 'total', header: 'Invoice value', type: 'money', formula: '[taxable] + [cgst] + [sgst] + [igst]' },
    ],
    totals: { taxable: 'sum', cgst: 'sum', sgst: 'sum', igst: 'sum', total: 'sum' },
    fields: { period: S('e.g. October 2026'), rows: R({ t: 'array', desc: 'one row per invoice' }) },
  },
  timesheet: {
    kind: 'spreadsheet', desc: 'Timesheet with hours per task and total.', defaults: { output: ['xlsx'] }, example: 'timesheet.json',
    columns: [{ key: 'date', header: 'Date', type: 'date' }, { key: 'project', header: 'Project', type: 'text' }, { key: 'task', header: 'Task', type: 'text' }, { key: 'hours', header: 'Hours', type: 'number' }],
    totals: { hours: 'sum' },
    fields: { person: S('name'), period: S('week / month'), rows: R({ t: 'array', desc: 'one row per entry: { date, project, task, hours }' }) },
  },
  'custom-sheet': { kind: 'spreadsheet', desc: 'Any spreadsheet: your own sheets, columns, formulas and totals.', defaults: { output: ['xlsx'] }, example: 'custom-sheet.json', fields: { sheets: R({ t: 'sheets', desc: 'sheets: [{ name, columns, rows, totals }]' }) } },

  // ── Images ─────────────────────────────────────────────────────────────
  'social-post': { kind: 'image', desc: 'Social media post (Instagram/WhatsApp/LinkedIn).', defaults: { output: ['png'], size: 'instagram-post', theme: 'bold' }, example: 'social-post.json', fields: { kicker: S('small label above the headline'), headline: R(S('main text, use *stars* to highlight', { max: 90 })), subhead: S('second line'), image: { t: 'image', desc: 'photo or product image' }, badge: S('round badge text, e.g. NEW'), cta: S('call to action, e.g. Order on WhatsApp 98290 00000') } },
  story: { kind: 'image', desc: 'Vertical story / WhatsApp status (1080×1920).', defaults: { output: ['png'], size: 'story', theme: 'bold' }, example: 'social-post.json', like: 'social-post' },
  offer: { kind: 'image', desc: 'Sale / discount offer post.', defaults: { output: ['png', 'jpg'], size: 'instagram-post', theme: 'festive' }, example: 'offer.json', fields: { discount: R(S('e.g. 30% OFF or Flat ₹200 off')), headline: R(S('what is on offer', { max: 90 })), subhead: S('details'), validity: S('e.g. Till 15 Nov'), image: { t: 'image', desc: 'product image' }, cta: S('how to buy') } },
  poster: { kind: 'image', desc: 'Event / announcement poster (A4 portrait).', defaults: { output: ['png', 'pdf'], size: 'a4' }, example: null, fields: { title: R(S('event title')), date: S('date and time'), venue: S('venue'), details: { t: 'array', of: 'string', desc: 'key points' }, image: { t: 'image', desc: 'image' }, cta: S('register / contact line') } },
  event: { kind: 'image', desc: 'Event invite post.', defaults: { output: ['png'], size: 'instagram-portrait' }, example: null, like: 'poster' },
  announcement: { kind: 'image', desc: 'Announcement / notice.', defaults: { output: ['png'], size: 'instagram-post' }, example: null, fields: { kicker: S('label'), headline: R(S('announcement', { max: 90 })), text: S('details'), date: S('date') } },
  banner: { kind: 'image', desc: 'Wide banner (LinkedIn/website).', defaults: { output: ['png'], size: 'linkedin-banner' }, example: null, fields: { headline: R(S('main text', { max: 60 })), subhead: S('second line'), cta: S('website / call to action'), image: { t: 'image', desc: 'image' } } },
  'youtube-thumbnail': { kind: 'image', desc: 'YouTube thumbnail: few big words + image.', defaults: { output: ['png', 'jpg'], size: 'youtube-thumbnail', theme: 'bold' }, example: 'youtube-thumbnail.json', fields: { headline: R(S('2-6 big words, *star* one word to highlight', { max: 40 })), image: { t: 'image', desc: 'face / product image' }, badge: S('corner badge, e.g. NEW, #1, 2026') } },
  'quote-card': { kind: 'image', desc: 'Quote / thought card.', defaults: { output: ['png'], size: 'instagram-post', theme: 'elegant' }, example: 'quote-card.json', fields: { quote: R(S('the quote', { max: 220 })), author: S('who said it'), role: S('author role') } },
  infographic: { kind: 'image', desc: 'Infographic: 3-6 stats or steps with icons.', defaults: { output: ['png'], size: 'instagram-portrait' }, example: 'infographic.json', fields: { title: R(S('title')), subtitle: S('subtitle'), items: R({ t: 'array', desc: '3-6 items', fields: { value: S('big number, e.g. 3x or ₹2 lakh'), label: R(S('short label')), text: S('one line'), icon: S('icon name, e.g. rocket, users, rupee, clock, shield, star') } }), source: S('data source line') } },
  'chart-image': { kind: 'image', desc: 'A single chart as an image.', defaults: { output: ['png'], size: 'linkedin-post' }, example: null, fields: { title: R(S('chart title')), chart: R({ t: 'enum', enum: ['bar', 'column', 'line', 'area', 'pie', 'donut', 'stacked'], desc: 'chart type' }), labels: R({ t: 'array', of: 'string', desc: 'x labels / slices' }), series: R({ t: 'array', desc: 'data series', fields: { name: S('series name'), values: R({ t: 'array', of: 'number', desc: 'numbers' }) } }), source: S('source line') } },
  'business-card': { kind: 'image', desc: 'Business / visiting card (front).', defaults: { output: ['png', 'pdf'], size: 'business-card' }, example: 'business-card.json', fields: { name: R(S('name')), role: S('designation'), company: S('company (default brand name)'), phone: S('phone'), email: S('email'), website: S('website'), address: S('address'), logo: { t: 'image', desc: 'logo (default brand logo)' } } },
  menu: { kind: 'image', desc: 'Restaurant / shop menu or rate card.', defaults: { output: ['png', 'pdf'], size: 'a4', theme: 'elegant' }, example: null, fields: { title: R(S('menu title')), sections: R({ t: 'array', desc: 'sections', fields: { name: R(S('section name')), items: R({ t: 'array', desc: 'items', fields: { name: R(S('dish / item')), price: { t: 'money', desc: 'price' }, desc: S('short description'), veg: { t: 'bool', desc: 'vegetarian' } } }) } }), note: S('footer note, e.g. GST extra') } },
  'custom-image': { kind: 'image', desc: 'Any image layout from blocks (headings, text, stats, chart, image).', defaults: { output: ['png'], size: 'instagram-post' }, example: null, fields: { blocks: R({ t: 'blocks', desc: 'blocks stacked top to bottom' }) } },

  // ── Text ───────────────────────────────────────────────────────────────
  note: { kind: 'text', desc: 'Notes, README, email draft, plain report as Markdown/TXT (also HTML/DOCX/PDF).', defaults: { output: ['md'] }, example: 'note.json', fields: { blocks: R({ t: 'blocks', desc: 'blocks' }) } },
};

export const TEMPLATE_ALIASES = {
  'tax-invoice': 'invoice', 'gst-invoice': 'invoice', bill: 'invoice', estimate: 'quotation', quote: 'quotation', proforma: 'quotation',
  cv: 'resume', 'cover-letter': 'letter', 'offer-letter': 'letter', 'experience-letter': 'letter', application: 'letter', notice: 'announcement',
  minutes: 'meeting-notes', mom: 'meeting-notes', doc: 'custom', document: 'custom', article: 'report', 'business-proposal': 'proposal',
  pitch: 'pitch-deck', deck: 'custom-deck', presentation: 'custom-deck', slides: 'custom-deck', ppt: 'custom-deck', launch: 'product-launch', workshop: 'training', class: 'lesson', 'status-report': 'project-status',
  expenses: 'budget', 'household-budget': 'budget', 'monthly-budget': 'budget', sales: 'sales-log', 'sales-register': 'sales-log', stock: 'inventory', 'stock-register': 'inventory',
  'attendance-sheet': 'attendance', 'rate-list': 'price-list', 'rate-card': 'price-list', 'expense-report': 'expense-claim', reimbursement: 'expense-claim', spreadsheet: 'custom-sheet', excel: 'custom-sheet', sheet: 'custom-sheet', table: 'custom-sheet',
  post: 'social-post', 'instagram-post': 'social-post', instagram: 'social-post', 'whatsapp-status': 'story', sale: 'offer', discount: 'offer', festival: 'offer',
  thumbnail: 'youtube-thumbnail', youtube: 'youtube-thumbnail', quote_card: 'quote-card', thought: 'quote-card', 'visiting-card': 'business-card', card: 'business-card',
  chart: 'chart-image', graph: 'chart-image', flyer: 'poster', invite: 'event', invitation: 'event', image: 'custom-image', design: 'custom-image',
  notes: 'note', readme: 'note', email: 'note', markdown: 'note', text: 'note',
};

/** Fields of a template, following "like" links (story → social-post, quotation → invoice). */
export function templateFields(name) {
  const t = TEMPLATES[name];
  if (!t) return {};
  const base = t.fields || (t.like ? templateFields(t.like) : {});
  return { ...base, ...(t.extraFields || {}) };
}

/** Default template for a kind when the model gives none. */
export const DEFAULT_TEMPLATE = { document: 'custom', presentation: 'custom-deck', spreadsheet: 'custom-sheet', image: 'custom-image', text: 'note' };
