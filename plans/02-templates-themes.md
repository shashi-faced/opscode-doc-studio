# 02 — Templates, themes, fonts, Indian locale

Templates are what make a small model's output look professional. A template is: a **schema of fields** (what the model fills), a **layout** per output format, and **business logic** where needed (invoice maths, resume ordering).

## 1. Template catalogue (v1)

### Documents (PDF + DOCX)
| Template | Model fills | Engine adds |
|---|---|---|
| `invoice` (GST tax invoice) | seller, buyer, items (name, hsn, qty, rate, gst%), invoice no/date, payment (UPI/bank) | line totals, taxable value, CGST/SGST or IGST (by state codes), round-off, grand total, **amount in words** (Indian numbering), UPI QR, terms |
| `quotation` / `estimate` | same as invoice | validity date, "not a tax invoice" note |
| `receipt` | payer, amount, mode, for | receipt number format, words, signature line |
| `resume` | name, title, contact, summary, experience[], education[], skills[], projects[] | one/two-column layout, ATS-safe DOCX, consistent dates |
| `cover-letter` / `letter` | to, from, date, subject, body paragraphs | letterhead from brand, sign-off |
| `report` | title, author, summary, sections | cover page, TOC, page numbers, headers/footers, chart styling |
| `proposal` | client, problem, solution, scope, timeline, pricing table | cover, pricing totals, acceptance block |
| `certificate` | recipient, achievement, date, issuer, signatures | landscape border design, seal (also as image) |
| `meeting-notes` | date, attendees, agenda, decisions, actions | action table with owner/due |
| `custom` | free `sections`/`blocks` | theme styling only |

### Presentations (PPTX + PDF)
`pitch-deck`, `product-launch`, `training`, `lesson` (for teachers), `project-status`, `custom`. Each is a recommended slide order with layouts already chosen. The model can follow it or write its own `slides`.

### Spreadsheets (XLSX + CSV)
`budget` (income/expense by category, monthly), `sales-log`, `inventory`, `attendance` (month grid with P/A counts), `price-list`, `expense-claim`, `gst-summary`, `timesheet`, `custom`. Each template pre-defines columns, formulas, totals and conditional formats; the model supplies rows.

### Images (PNG/JPEG/WebP)
`social-post`, `story`, `poster`, `banner`, `youtube-thumbnail`, `quote-card`, `announcement`, `offer` (sale/discount), `event`, `infographic` (3-6 stats or steps), `chart-image`, `certificate`, `business-card`, `menu`, `custom`.

## 2. Themes

7 themes × light/dark where it makes sense: `corporate`, `modern`, `minimal`, `elegant`, `bold`, `festive` (Diwali/Holi/Eid palettes with patterns), `dark`. A theme defines palette, font pairing, heading scale, table style, chart palette and slide master. `brand.color`/`accent` override the palette, so a shop's colour flows into every format.

The same theme tokens drive all renderers (HTML CSS variables, DOCX styles, PPTX master, XLSX header fills), so a PDF and DOCX made from one spec look like the same document.

## 3. Fonts

Reuse Video Studio's bundled OFL fonts (≈1 MB): Poppins (headings), Hind (body, Latin + Devanagari), Rozha One (display, Devanagari), JetBrains Mono (code). Add Noto Sans for wider glyph coverage (Tamil, Bengali, Gujarati, Telugu) as an optional download in a later phase.

- HTML/PDF/images: `@font-face` from the package `fonts/` folder, with the page opened from a build folder on disk (the spike showed `setContent` pages can't load `file://` fonts).
- DOCX/PPTX: reference font names (Poppins/Hind) with safe fallbacks (Calibri/Arial). Embedding fonts in DOCX/PPTX is not reliable across Office versions, so themes choose fonts that degrade well.

## 4. Indian locale features (en-IN / hi-IN)

- Money: `₹12,50,000.00` (lakh/crore grouping) in HTML/DOCX/PPTX text; Excel format `[$₹-4009] #,##,##0.00` (verified in the spike).
- Amount in words: "Rupees Twelve Lakh Fifty Thousand Only" (and Hindi option).
- Dates: `12 Nov 2026` / `12/11/2026`; financial year `FY 2026-27`.
- GST: state-code table, intra-state (CGST+SGST) vs inter-state (IGST), HSN/SAC column, rate slabs 0/5/12/18/28%.
- UPI: `upi://pay?pa=…&am=…` QR in invoices/receipts.
- Hindi/Devanagari text renders correctly in Chrome (verified), DOCX and PPTX (font fallback).
