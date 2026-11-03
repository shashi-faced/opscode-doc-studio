# 03 — Renderers (how each format is produced)

All renderers take the same **normalised spec + resolved theme** and are pure functions to files. No renderer is allowed to fail on long content: it shrinks, wraps, paginates or splits, and reports what it did as a warning.

## 1. HTML engine → PDF, PNG, JPEG, WebP, HTML

Used for: every `document` PDF, every `image`, slide PDFs/PNGs, and table PDFs of spreadsheets.

1. Compile spec → one HTML file + CSS in a temp build folder (`~/.opscode/agents/doc-studio/build/<hash>/`), with fonts referenced from the package and images copied in.
2. Open it in headless Chrome via `playwright-core` (system Chrome, found/installed by `doctor`, same code as Video Studio's `src/deps/locate.mjs`).
3. Wait for `document.fonts.ready` and images; run the layout pass (below); then:
   - PDF: `page.pdf({ format, landscape, printBackground, displayHeaderFooter })` with header/footer templates for page numbers.
   - PNG/JPEG/WebP: `page.screenshot()` of each `.page`/`.canvas` element at device scale 2 for crisp text (JPEG quality 88, WebP via `type: 'webp'` where supported, else convert in-page with `canvas.toBlob`).
   - HTML: the compiled file with fonts inlined as data URLs (single portable file).
4. One browser per CLI call, reused across all outputs (spike: 0.44 s cold start, 26 ms per extra PDF).

**Layout pass (in page JS, deterministic):**
- `fitText(el)`: shrink font size in steps until the element's box doesn't overflow (headlines, slide titles, image text). Same idea as Video Studio's `fitOne`.
- Pagination for documents uses CSS print rules: `break-inside: avoid` for tables rows/figures/callouts, `break-after: avoid` for headings, repeated table headers (`thead { display: table-header-group }`).
- Measurements for QA (see 04): every block reports its box; anything outside the page or overlapping is recorded.

**Charts (HTML):** a small built-in SVG chart renderer (bar, column, line, area, pie, donut, stacked) using theme colours, data labels, ₹/% formatting and Indian grouping. No chart library (keeps size small, output deterministic, text uses our fonts).

## 2. DOCX renderer (`docx` library)

- Theme → Word styles: Title, Heading 1-3, Normal, List Bullet/Number, Quote, Caption, table style, colours, spacing (so users editing in Word keep the look).
- Blocks map 1:1: paragraphs with runs (inline markup), numbering definitions for lists, tables with header row repeat + column widths from content length, images scaled to page width, page breaks, TOC field (Word fills it on open; we also emit a static TOC so it isn't empty in viewers that don't update fields), headers/footers with page numbers (`PageNumber.CURRENT`).
- Charts: rendered to PNG by the HTML engine's SVG chart, inserted as an image (native Word charts are not supported by the library).
- Templates with complex layout (invoice, resume, certificate): built from tables with hidden borders, which is how Word users do it and stays editable.

## 3. XLSX renderer (`exceljs`) + CSV

- Columns → widths (auto from content, min/max), header style from theme, `numFmt` by type (money/percent/date), alignment.
- Formulas: `[col]` references compiled per row to A1 notation; totals row with `SUM/AVERAGE/MIN/MAX/COUNT`; cross-sheet references; the engine also computes the values and stores them as cached results so viewers that don't recalculate still show numbers.
- Freeze header, auto-filter, conditional formatting (negative red, top-N, data bars), data validation for `checkbox`/list columns, print setup (fit to width, landscape for wide sheets), document properties.
- Charts: exceljs can't create native Excel charts → v1 adds a "Chart" sheet with the chart as an image (from the SVG renderer). Native charts are a later phase (see 09: template-workbook injection).
- CSV: one file per sheet, UTF-8 with BOM (so Excel opens ₹ and Hindi correctly), computed values instead of formulas.

## 4. PPTX renderer (`pptxgenjs`)

- Theme → slide master(s): background, title/body placeholders, footer (brand name, slide number), logo.
- Each layout is a function placing text boxes/images/charts at fixed grid positions for 16:9 (and 4:3 option).
- Text fitting: we measure text with the same fonts in Chrome (one batch call for the whole deck) and pick a font size that fits each box. `fit: 'shrink'` is also set as a fallback for PowerPoint. Overflowing bullet lists are split into "(cont.)" slides.
- Charts: **native PowerPoint charts** (verified in the spike: editable bar chart), themed with palette colours, data labels and number formats.
- Tables: native tables with header style, auto column widths, split across slides when long.
- Speaker notes from `notes`.
- PDF/PNG of a deck: produced by the HTML engine from the same layout grid (identical positions), so `output: ["pptx","pdf"]` gives matching files without LibreOffice.

## 5. Text renderers

- Markdown: blocks → GFM (tables, lists, images, code); charts become a small table + image file.
- TXT: wrapped at 80 columns, tables as aligned columns.
- JSON: the normalised spec or extracted data, for further tooling.

## 6. Images and assets

- `image` sources: local paths (relative to the spec), `http(s)` URLs (downloaded to the build folder with a size limit), or `logo`/`qr`/`icon:name` built-ins (a small bundled icon set, e.g. Lucide subset as inline SVG).
- Large photos are resized/compressed in Chrome before embedding in DOCX/PPTX (keeps files small).
- Missing image → validation error with fix ("file not found: assets/logo.png — remove the field or give a correct path"); never a crash at render time.
