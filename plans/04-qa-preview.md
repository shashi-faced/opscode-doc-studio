# 04 — QA and previews (how a small model "sees" its document)

Video Studio showed that small models can fix problems they are *told* about, but can't find them alone. So `doc_preview` returns two things: **measured issues as text** (works for any model) and **a contact sheet image** (useful for models with vision).

## 1. Measured checks

Run on the HTML render of the spec (the same layout grid is used for every format):

| Check | How | Fix hint returned |
|---|---|---|
| Text overflow | element scrollHeight/Width > box after fitText at min size | "slides[3] title is too long (82 chars); keep it under 50" |
| Slide/bullet overload | bullets that needed a split, min font reached | "slides[2]: 9 bullets were split into 2 slides" (warning) |
| Off-page / overlap | block boxes vs page box and each other | "sections[1].blocks[4] image is wider than the page; set width: full" |
| Empty or near-empty pages | page with < 3 lines or only a heading | "page 4 has only a heading; remove the pagebreak before it" |
| Orphan heading | heading as last element on a page | auto-fixed by CSS; reported if still happens |
| Table width | table wider than page at min font | "table has 11 columns; landscape page or split the table" |
| Broken images / fonts | `img.naturalWidth == 0`, `document.fonts` failures | path fix |
| Spreadsheet formulas | recompute in JS; compare totals; detect `#REF`-like references | "total column formula uses [price]; did you mean [rate]?" |
| Invoice maths | recompute and compare to any totals the model typed | "you wrote grand total 8,500 but items add to 8,680; remove your total, the engine computes it" |
| Contrast | text colour vs background (WCAG ratio) for brand colours | "brand.color #fde68a is too light for white text; theme switched to dark text" (auto-fixed) |

Issues are `{ severity: error|warning, path, problem, fix }`, mirroring validation errors, so the same repair loop handles both.

## 2. Previews

- **Contact sheet**: thumbnails of every page/slide/canvas in one PNG (grid, page numbers), made by Chrome from the HTML render. Returned as an image file (`imageFile`, like Video Studio's `--image-path` mode, so the Tauri 64 KB output limit is never hit).
- **Spreadsheet preview**: the first 30 rows of each sheet as a styled table image, plus a text summary (sheets, row counts, totals) — the text matters more for small models.
- **Real-app preview (optional)**: if LibreOffice is installed, `doc_preview { real: true }` converts the actual DOCX/PPTX/XLSX to PDF and thumbnails it (spike: 3 files in 1.1 s). This catches renderer bugs where our DOCX/PPTX differs from the HTML layout. Never required.

## 3. After render

`doc_render` returns, per output file: path, size, page/slide/sheet count, and a first-page thumbnail path. The app shows these as file cards in the chat (see 07).
