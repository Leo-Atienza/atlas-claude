---
name: doc-craft
description: Design layer for Word (.docx) and PDF documents that look typeset by a person, not generated. Use whenever the user asks for a report, proposal, memo, letter, handout, guide, essay, lab report, one-pager, white paper or any document delivered as .docx or .pdf, or wants an existing document reformatted, restyled or reviewed for design. Works on top of whatever document tooling is available (python-docx, docx-js, HTML-to-PDF, reportlab, an existing docx or pdf skill), adding structure, a chosen typographic direction, page and type rules, anti-slop bans and a render-and-look QA loop.
license: MIT
---

# Doc craft

Generated documents fail the same way: Calibri 11 on a default page, bold lines pretending to be headings, a blue heading colour, a wall of bullets, a table with every border on, empty lines used as spacing, and nobody looked at the pages. This skill fixes that with a fixed order of work. It does not replace the tool that writes the file; use whatever is available and apply these rules to its output.

Read before building:
- [reference/direction.md](reference/direction.md): choose a look for this document instead of the default one.
- [reference/page-and-type.md](reference/page-and-type.md): page, measure, type scale, headings, tables, colour, bans.
- [reference/mechanics.md](reference/mechanics.md): .docx and PDF gotchas, templates, editing, rendering for QA.

## Scope

| Ask | Do |
|---|---|
| New document as .docx or .pdf | Full workflow below |
| A template is supplied (instructor, employer, brand) | The template governs: fill it, do not restyle it. Only steps 2, 3, 6 and 7 apply |
| Reformat or restyle an existing document | Keep every word and fact; rebuild styles, structure and layout. Mechanics § Editing |
| Review a document's design | Render it, run `scripts/lint_docx.py` for .docx, report numbered findings, change nothing |
| Slides | Out of scope: use a presentation skill |

**Which format.** Word when the reader will edit it, it is a submission that asks for .docx, or it needs tracked changes. PDF when it will be read, printed or sent as final. If unsure, ask once; if the user says "just make it", pick and say which in one line. Both asked for: build the .docx and convert it to PDF, so the two match.

## Workflow

**0. Tools.** Check what exists: `python -c "import docx"` (python-docx), a PDF route (an HTML-to-PDF engine such as WeasyPrint or headless Chromium, or `reportlab`), and a renderer for QA: `soffice`/`libreoffice` (on Windows usually `C:\Program Files\LibreOffice\program\soffice.exe`) plus `pdftoppm` or PyMuPDF. Prove the renderer by converting the first build. No renderer means the hand-off says the pages were not looked at.

**1. Intake.** Ask only what cannot be inferred, in one message: reader, purpose (inform, persuade, request, record), length, format, required sections or a template, and the source material. Names, dates or addresses you do not have: write around them where the text allows ("the Facilities Office", not "[Manager name]"); where a field cannot be written around (a signature block), leave a blank rule (`______`) and list each one under "Needs your input" in the hand-off. Never invent them.

**2. Facts.** Read the material first. Every number, date, name and quote needs a source you can name. Derived numbers are fine when the inputs are sourced and the arithmetic is shown or checkable. Never invent statistics, references, citations or quotes. A citation you cannot verify is removed, not guessed.

**3. Structure.** Write the outline before any styling: every heading as it will appear, and one line on what each section must establish. Headings say what the section shows ("Costs fall after year two"), except where a genre fixes them (lab report: Method, Results). Put the conclusion or the request first for anything a busy reader skims (memo, proposal, report summary).

**4. Direction.** A template, brand or stated style wins. Otherwise run the pass in direction.md and commit, in a comment at the top of the build script and in one line to the user, to: the genre the document borrows from, the type pair, the page setup, the colour plan (often one ink plus one accent, or none), and the one signature element.

**5. Build.** Define styles first (Normal, Heading 1 to 3, Title, caption, and custom styles such as table text or quote where the template lacks them) with the sizes and spacing from page-and-type.md, then write content using those styles only. No direct formatting for structure, no empty paragraphs for spacing, real heading styles for every heading (they drive the navigation pane, the table of contents, PDF bookmarks and screen readers).

**6. Check loop.** For .docx run `python scripts/lint_docx.py file.docx` and fix every ERROR. Render to PDF and then to page images (mechanics.md, "Render for QA"), look at every page, fix, re-render. Stop after three rounds and report what is left.

**7. Visual review**, page by page:
1. Can a skimmer get the point from the headings and the first lines alone?
2. Is the hierarchy obvious: title, headings, body, captions, with no two levels looking alike?
3. Are there widows, orphans, a heading stranded at the bottom of a page, or a table split badly?
4. Is the text column comfortable (about 60 to 80 characters per line)?
5. Are tables readable: header row repeated, numbers right-aligned, light rules, no full grid?
6. Is any image stretched, blurry, or missing a caption it needs?
7. Do the first page and every following page look like one designed system?

**8. Hand-off.** The file, then **Checked:** lint result, pages rendered and looked at, fonts. **Not checked:** for example the fonts on the reader's machine for a .docx, print colour, anything you could not render. **Needs your input:** any blank field left in step 1.

## Hard rules

- Real styles for headings and body; no faked headings, no empty-line spacing.
- Body text 10.5 to 12 pt for print; running text never below 9.5 pt; captions and footnotes never below 8 pt.
- No placeholder text ("Lorem ipsum", "[Insert]", "TBD", "Your Name") left in the file.
- No invented facts, citations or quotes.
- A supplied template is followed exactly.
- Look at the rendered pages before saying the document is done. If you could not render, say so.
