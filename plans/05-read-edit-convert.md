# 05 — Reading, editing and converting existing documents

Users will say "summarise this PDF", "add a row to my budget.xlsx", "make slides from this report.docx", "convert these PNGs to one PDF". v1 supports these by **reading into the spec model, then regenerating**.

## 1. `doc_read` — extract content

| Input | Method | Returns |
|---|---|---|
| XLSX | exceljs | sheets → columns + rows (values, formulas noted), as JSON + markdown preview of first rows |
| CSV | built-in parser (quotes, BOM, delimiters) | same as XLSX |
| DOCX | unzip + parse `word/document.xml` (headings, paragraphs, lists, tables, images list) | markdown + a draft `document` spec |
| PPTX | unzip + parse `ppt/slides/*.xml` (titles, text, notes, images, chart data) | markdown per slide + draft `presentation` spec |
| PDF | text layer via `pdfjs-dist` (bundled, legacy build) with page numbers; fallback `pdftotext` if installed | text per page; tables best-effort |
| Images | dimensions, format; text only via the model's own vision | metadata |

Output is paged (`pages: "1-5"`, `sheet: "Sales"`, `maxChars`) so small models never get a 200 KB dump. Long results return a summary and tell the model how to ask for more.

## 2. Editing flows

- **Spreadsheet edit**: `doc_read` → spec (with `source` link) → model edits `rows`/`columns` → render. Formulas and formats of untouched columns are kept from the original where the template matches; otherwise regenerated.
- **Document/presentation edit**: regenerate from the draft spec. The original's styling is replaced by the chosen theme (documented limitation; exact-layout editing is a non-goal for v1).
- **Fill a template**: user provides their own DOCX with `{{placeholders}}`; `doc_render` with `{ "template_file": "letterhead.docx", "fields": {...} }` replaces placeholders in the XML (keeps their exact design). Same for PPTX text placeholders. This covers most "use our company format" requests.

## 3. `doc_convert`

| From → To | How |
|---|---|
| md / txt / html → pdf, docx, png | parse into blocks → normal render |
| docx / pptx / xlsx → pdf | LibreOffice if installed (exact); else read → regenerate (themed) with a warning |
| xlsx ↔ csv | exceljs / CSV parser |
| png / jpg / webp ↔ each other, resize, compress | Chrome canvas (no native image libraries) |
| images → one pdf | HTML engine, one image per page, fit modes |
| pdf → png pages | Chrome's PDF viewer is not scriptable headless → use `pdfjs-dist` render to canvas in the page; fallback `pdftoppm` |
| merge / split pdf, add page numbers, watermark | `pdf-lib` |
