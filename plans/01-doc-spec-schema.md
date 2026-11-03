# 01 — The doc spec (what the model writes)

One JSON file describes one document. It is designed so a small model can fill it in by copying an example: flat fields, short names, no styling, no coordinates, no cell references.

## 1. Top-level fields

```jsonc
{
  "kind": "document",            // document | presentation | spreadsheet | image | text
  "template": "invoice",         // see 02-templates-themes.md; "custom" = free blocks
  "output": ["pdf", "docx"],     // formats to produce; default depends on kind
  "file": "out/sharma-invoice",  // base path without extension (default: slug of title)
  "title": "Tax Invoice",
  "theme": "corporate",          // corporate | modern | minimal | festive | elegant | bold | dark
  "brand": { "name": "Sharma Sweets", "logo": "assets/logo.png", "color": "#c2410c", "accent": "#f59e0b" },
  "locale": "en-IN",             // number/date formats; hi-IN for Hindi labels
  "currency": "INR",
  "page": { "size": "A4", "orientation": "portrait" },   // document/image-pdf only
  "language": "en"               // en | hi | mixed (fonts with Devanagari are always loaded)
  // …kind-specific fields below
}
```

`kind` is optional when it can be inferred: `template` implies it (`invoice` → document), and so does `output` (`pptx` → presentation, `xlsx` → spreadsheet, `png` → image).

## 2. Kind-specific structure

### document → `sections` of `blocks`

```jsonc
"sections": [
  { "heading": "Summary", "blocks": [
      { "type": "paragraph", "text": "Revenue grew *32%* this quarter." },
      { "type": "bullets", "items": ["Launched Video Studio", "Hired 4 engineers"] },
      { "type": "table", "columns": ["Month", "Revenue"], "rows": [["Oct", 1250000], ["Nov", 1410000]], "money": ["Revenue"], "total": true },
      { "type": "chart", "chart": "bar", "labels": ["Oct", "Nov"], "series": [{ "name": "Revenue", "values": [1250000, 1410000] }] }
  ]}
]
```

A flat `"blocks": [...]` is also accepted (one unnamed section).

### presentation → `slides`

Each slide picks a **layout** and fills its fields (like Video Studio scenes):

```jsonc
"slides": [
  { "layout": "title",   "title": "Opscode Agent", "subtitle": "India's coding agent" },
  { "layout": "bullets", "title": "Why now", "bullets": ["Many agents", "Browser automation", "Runs on your PC"] },
  { "layout": "chart",   "title": "Growth", "chart": "bar", "labels": ["Jan", "Feb", "Mar"], "series": [{ "name": "Users", "values": [120, 340, 910] }] },
  { "layout": "stats",   "title": "Traction", "stats": [{ "value": "12k", "label": "users" }, { "value": "4.8★", "label": "rating" }] },
  { "layout": "closing", "title": "Thank you", "subtitle": "opscode.ai" }
]
```

Layouts: `title, section, bullets, two-column, image, image-left, chart, table, stats, quote, timeline, team, comparison, closing`. Every slide may have `notes` (speaker notes).

### spreadsheet → `sheets`

```jsonc
"sheets": [{
  "name": "Sales",
  "columns": [
    { "key": "item",  "header": "Item" },
    { "key": "qty",   "header": "Qty",   "type": "number" },
    { "key": "rate",  "header": "Rate",  "type": "money" },
    { "key": "total", "header": "Total", "type": "money", "formula": "[qty] * [rate]" }
  ],
  "rows": [
    { "item": "Kaju Katli", "qty": 4, "rate": 950 },
    ["Gulab Jamun", 10, 320]                 // array rows follow column order
  ],
  "totals": { "qty": "sum", "total": "sum" }, // sum | avg | min | max | count
  "freeze": true, "filter": true
}]
```

The model never writes `B2`. `[qty]` means "the qty cell in this row"; the engine compiles it (`=B2*C2`, `=B3*C3`, …). Totals become `=SUM(D2:D{last})`. Cross-sheet: `[Sales!total:sum]`.

Column `type`: `text | number | money | percent | date | formula | checkbox`. Optional `width`, `align`, `format` (Excel format string), `conditional` (`"negative-red"`, `"top-3-green"`, `"databar"`).

### image → one `canvas`

```jsonc
{ "kind": "image", "template": "social-post", "size": "instagram-post",
  "kicker": "Diwali Special", "headline": "*30%* off all sweets", "subhead": "Till 15 Nov · Jaipur",
  "image": "assets/kaju.jpg", "badge": "Order now", "cta": "Call 98290 00000", "output": ["png", "jpg"] }
```

Sizes: `instagram-post 1080×1080`, `instagram-portrait 1080×1350`, `story 1080×1920`, `youtube-thumbnail 1280×720`, `linkedin-post 1200×627`, `og-image 1200×630`, `a4`, `a5`, `business-card 1050×600`, or `"1600x900"`.

### text

`{ "kind": "text", "output": ["md", "txt", "docx"], "blocks": [...] }`: same blocks as documents, rendered to plain formats.

## 3. Block vocabulary (shared by documents, text and some slides)

| Block | Fields |
|---|---|
| `heading` | `text`, `level` 1-3 |
| `paragraph` | `text` (inline markup: `*bold*`, `_italic_`, `` `code` ``, `[link](url)`) |
| `bullets` / `numbered` | `items` (strings, or `{ text, items }` for one nested level) |
| `table` | `columns`, `rows`, optional `money`/`percent` column names, `total`, `widths`, `striped` |
| `chart` | `chart`: `bar|column|line|area|pie|donut|stacked`, `labels`, `series[{name, values}]`, `title` |
| `image` | `src` (path or URL), `caption`, `width` (`small|medium|full` or %) |
| `kv` | `items[{label, value}]` (key-value grid: details, contact info) |
| `stats` | `items[{value, label}]` |
| `quote` | `text`, `author` |
| `callout` | `tone`: `info|success|warning|danger`, `text` |
| `code` | `language`, `text` |
| `divider`, `pagebreak`, `spacer` | none |
| `signature` | `name`, `role`, `image` (optional signature image) |
| `toc` | none (table of contents from headings) |
| `qr` | `text` (UPI link, URL, phone) |

## 4. Normaliser (runs before validation; never fails)

Learned from Video Studio's eval: small models make the same mistakes repeatedly. The normaliser silently fixes them and reports each as a warning:

- Aliases: `type: "bullet"|"list"|"ul"` → `bullets`; `"img"|"picture"` → `image`; `layout: "title-slide"` → `title`; `output: "PDF"|"pdf file"|".pdf"` → `pdf`; `size: "insta"|"ig"` → `instagram-post`.
- Shapes: comma strings → arrays (`"a, b, c"`); a single string where an array is expected → `[string]`; `rows` as objects or arrays both accepted; `{"value": "₹1,200.50"}` → `1200.5`; `"12%"` → `0.12` in percent columns; dates in `DD/MM/YYYY`, `YYYY-MM-DD`, `12 Nov 2026`.
- Empty optional fields (`null`, `""`, `[]`) dropped (the `"logo": null` bug from the video eval).
- `kind`/`output` inferred (see §1); unknown `theme`/`template` → closest match by edit distance, with a warning.
- Markdown in `text` fields (`**bold**`, `# Heading` lines) converted to blocks.

## 5. Validation (LLM-friendly errors)

Same contract as Video Studio: every error has a JSON path, the problem and a concrete `fix`.

```json
{ "ok": false, "errors": [
  { "path": "sheets[0].columns[3].formula", "problem": "unknown column [price]", "fix": "use one of: [item] [qty] [rate] [total]" },
  { "path": "slides[2].bullets", "problem": "9 bullets; max 6 per slide", "fix": "split into two slides or shorten to 6" }
]}
```

Limits are generous and the engine auto-fixes where it safely can (long bullet lists split into "(cont.)" slides, long tables paginate). Validation only blocks what cannot be rendered: missing required fields, unknown column references, unreadable image paths, unsupported output for a kind.
