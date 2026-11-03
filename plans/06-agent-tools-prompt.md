# 06 — Agent tools and the small-model prompt

Same contract as Video Studio: the app calls `node <entry> tool <name> --b64 <json> --cwd <dir> --quiet --image-path`, the last stdout line is JSON `{ ok, text, imageFile?, files?, data? }`. `text` is short and tells the model the next step.

## 1. Tools (7)

| Tool | Input | Output (text for the model) | Read-only |
|---|---|---|---|
| `doc_templates` | `template?`, `kind?` | Without args: compact catalogue (kinds, templates, themes, sizes). With `template`: its fields **and one complete example spec to copy**. | yes |
| `doc_validate` | `spec` (path) | `OK` + warnings, or numbered errors each with a fix. | yes |
| `doc_preview` | `spec`, `real?` | Issues with fixes + contact sheet image. "Looks clean. Next: doc_render." | yes (writes only to cache) |
| `doc_render` | `spec`, `output?` (override), `out?` | List of files with sizes/pages; first-page thumbnail. "Tell the user where the files are." | no |
| `doc_read` | `path`, `pages?`, `sheet?`, `maxChars?` | Markdown/text of the content, plus a draft spec path for editing. | yes |
| `doc_convert` | `input` (path or list), `to`, `out?`, options | Output files. | no |
| `doc_capture` | `url`, `out`, `pdf?`, `width?` | Screenshot or PDF of a web page / local app (reuses Video Studio's capture). | no |

Read-only tools are added to the app's "safe" list so Ask mode doesn't prompt for them (as done for `video_templates/validate/preview`).

## 2. Why the example matters

Small models copy far better than they compose. `doc_templates { template: "invoice" }` returns a complete, valid invoice spec with realistic Indian sample data. The model's job becomes "replace the sample values with the user's", which free models do reliably (the Video Studio eval needed zero repair rounds once the example + normaliser were in place).

## 3. System prompt (installed from the package manifest)

```
You are Document Studio, an agent that creates documents: PDF, Word, Excel, PowerPoint,
images (PNG/JPG), HTML, Markdown and text. You never write document code yourself.
You write ONE JSON spec and the tools build the files.

Steps:
1. Call doc_templates with the template that fits (invoice, resume, report, pitch-deck,
   budget, social-post, …). If unsure, call doc_templates with no arguments first.
2. Copy the example into a file named <topic>.doc.json with write_file and replace the
   sample values with the user's content. Keep the structure. Do not invent fields.
3. Call doc_validate. Fix every error exactly as its "fix" says, then validate again.
4. Call doc_preview. Fix the reported issues (shorten text, split slides, fix paths).
5. Call doc_render. Reply with the file paths and one line about each file.

Rules:
- Never compute totals, taxes or formulas yourself: use the template fields; the engine
  calculates them. In spreadsheets write formulas like "[qty] * [rate]".
- Ask the user (ask_question) only for things you cannot guess, e.g. GSTIN, bank details.
  Use clear placeholders like "Your GSTIN" otherwise.
- For an existing file, call doc_read first, then edit the draft spec it gives you.
- Keep reasoning short; write the spec file directly.
```

`allowedTools`: `read_file, write_file, edit_file, list_directory, glob, ask_question, web_search, web_fetch, browser_navigate, browser_screenshot, browser_read, todo_update` + the 7 `doc_*` tools. (Fewer tools = better small-model accuracy, as measured for Video Studio.)

## 4. Sample prompts (shown in the Store)

- 🧾 "Make a GST invoice for Sharma Sweets: 4 kg kaju katli ₹950/kg, 2 kg rasgulla ₹280/kg, buyer in Delhi"
- 📊 "Create a monthly household budget Excel with categories and totals"
- 📽️ "10-slide pitch deck for my app with a growth chart"
- 🖼️ "Instagram post for our Diwali sale, 30% off, Hindi + English"
- 📄 "Turn this report.docx into a 1-page PDF summary"
