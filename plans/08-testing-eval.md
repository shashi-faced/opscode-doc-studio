# 08 — Testing and small-model evaluation

## 1. Automated tests (`node --test`)

- **Schema**: normaliser cases (aliases, comma lists, ₹ strings, dates, nulls); every validation error has `path/problem/fix`.
- **Locale**: Indian grouping (`1250000 → 12,50,000`), amount in words (incl. paise, crore), GST split (intra vs inter-state), round-off.
- **Formulas**: `[qty] * [rate]` → `B2*C2` for each row; totals ranges; cross-sheet refs; unknown column → error with suggestions; computed values equal Excel's (verified through LibreOffice headless recalculation where available).
- **Golden files**: each `examples/*.json` renders without error to every supported format; structural checks (zip valid, expected XML parts, page/slide/sheet counts, fonts embedded in PDF via `pdffonts`).
- **Visual regression** (local, optional): contact sheets compared to stored PNGs with a pixel-diff threshold.
- **Cross-app open check**: when LibreOffice is present, every DOCX/PPTX/XLSX converts to PDF without errors (proves the files are valid outside our engine).

## 2. Free-model evaluation (as done for Video Studio)

Run through the universal gateway with free/cheap models (e.g. `openrouter/free`, DeepSeek Flash, MiniMax Flash) using the real tool loop.

Prompts (Indian everyday + business):
1. GST invoice, intra-state, 5 items with mixed GST rates
2. Resume for a fresher software engineer (DOCX + PDF)
3. 8-slide pitch deck with a chart (PPTX + PDF)
4. Monthly household budget (XLSX) with categories and totals
5. Diwali offer Instagram post, Hindi + English (PNG + JPG)
6. Attendance sheet for a class of 30 for November
7. Certificate of participation (PDF + PNG)
8. "Summarise this PDF into 5 slides" (doc_read → presentation)

Scored per run:
| Metric | Target |
|---|---|
| Valid spec after ≤ 2 repair rounds | ≥ 90% |
| Files rendered | 100% of valid specs |
| No QA errors in final preview | ≥ 85% |
| Correct maths (invoice/budget totals) | 100% (engine-computed) |
| Tool calls per task | ≤ 8 |
| Cost per task on paid flash model | < ₹1 |

Every failure is logged in `09-roadmap-status.md` with the fix (normaliser rule, better example, clearer error), the same loop that took Video Studio's free-model runs to zero repair rounds.
