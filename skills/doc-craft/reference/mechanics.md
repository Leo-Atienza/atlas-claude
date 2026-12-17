# Mechanics: .docx, PDF, templates, rendering

## .docx with python-docx

- **Start from styles.** Set `doc.styles["Normal"]` (font, size, line spacing, space after) and the heading styles before writing any content. Content then uses `style="Heading 1"` etc. and carries almost no direct formatting.
- **Theme fonts override font names.** The default template's styles point at theme fonts (`w:asciiTheme`, `w:hAnsiTheme` on `w:rFonts`). In Word a theme reference wins over a plain font name, and python-docx's `font.name = ...` does not remove it, so headings silently stay in the theme face. When setting a style's font, also delete the theme attributes:

```python
from docx.oxml.ns import qn
def set_font(style, name):
    style.font.name = name
    rfonts = style.element.get_or_add_rPr().get_or_add_rFonts()
    for attr in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
        rfonts.attrib.pop(qn(attr), None)
    rfonts.set(qn("w:eastAsia"), name)
```

- **Heading colour.** Default heading styles are a theme blue. Set `style.font.color.rgb` on every heading style you use, to your ink or accent.
- **The default Title style** carries a coloured bottom border and expanded letter spacing. Redefine it fully (font, size, colour, spacing; remove `w:pBdr` from its `w:pPr`) or use your own style.
- **Missing styles:** create them with `doc.styles.add_style("Table Text", WD_STYLE_TYPE.PARAGRAPH)` and base them on Normal.
- **Document properties:** python-docx leaves the author as "python-docx". Set `doc.core_properties.title`, `.author` (only if known) and `.subject`.
- **Keep with next** is on for built-in heading styles; keep it on for any custom heading style (`paragraph_format.keep_with_next = True`), and set `keep_together` on short paragraphs that must not split.
- **Spacing** comes from `paragraph_format.space_before/space_after` on styles, never from empty paragraphs.
- **Line spacing:** `paragraph_format.line_spacing = 1.15` is Word's "Multiple" (1.15 × about 117% ≈ 135%); `line_spacing = Pt(15)` with `line_spacing_rule = WD_LINE_SPACING.EXACTLY` sets it exactly. The default template's Normal carries its own spacing; set it explicitly.
- **Images inline, not floating**, unless the design needs a wrap; floating images break reading order for screen readers.
- **Page setup:** the default template is US Letter. For A4 set `section.page_width = Mm(210)`, `section.page_height = Mm(297)`, then the margins.
- **Lists:** use the `List Bullet` / `List Number` styles. Never type "•" or "1." into the text. Restarting numbering needs numbering XML; for a short document a fresh `List Number` sequence is usually fine, so check the render.
- **Tables:**
  - `Table Grid` draws every border; avoid it for reading tables. Use no style and add top, header-bottom and bottom borders through `w:tblBorders` / cell borders, or a light built-in style whose name exists in the template (check `[s.name for s in doc.styles]`).
  - Repeat the header row on each page: add `<w:tblHeader/>` to the first row's `w:trPr`.
  - Word ignores column widths unless every cell in the column has its width set; set `cell.width` for each cell.
  - Right-align numeric cells through the paragraph alignment in each cell.
- **Images:** `add_picture(path, width=...)` with only a width keeps the ratio. Alt text lives on the inline `wp:docPr` element's `descr` attribute: `shape._inline.docPr.set("descr", "...")`.
- **Page numbers** need a `PAGE` field in the footer (a `w:fldSimple w:instr="PAGE"` element inside a footer paragraph).
- **Table of contents:** python-docx cannot compute one. A TOC field stays empty until the user presses Update in Word, and it renders empty in a PDF conversion. For documents under about 15 pages, skip the TOC; otherwise write a manual contents list or tell the user to update fields.
- **Fonts are not embedded** by default. Use Office-shipped faces when others will open the file (direction.md § Fonts).
- **Tracked changes and comments** are not supported by python-docx's API. Editing them needs the document XML directly; keep such edits minimal.

## PDF

Pick the route by the document:

| Route | Use for | Notes |
|---|---|---|
| HTML + CSS to PDF (WeasyPrint, headless Chromium) | Most designed documents | Best typographic control. `@page { size: A4; margin: 25mm }`, `h2 { break-after: avoid }`, `p { orphans: 3; widows: 3 }`, `thead { display: table-header-group }`. Page numbers: WeasyPrint `@page { @bottom-center { content: counter(page) } }`; Chromium via its footer template |
| .docx then convert (`soffice --headless --convert-to pdf`) | When the user also wants the .docx | The PDF is only as good as the .docx; LibreOffice may substitute fonts |
| reportlab | Programmatic or data-heavy output | Low-level; use Platypus flowables (`Paragraph`, `KeepTogether`, `Table` with `repeatRows=1`) |

- Load fonts with `@font-face` from local files so they embed; then confirm with `pdffonts out.pdf` (every font "emb yes") or PyMuPDF. A silent fallback to a default face is the most common PDF defect.
- Avoid absolute positioning and viewport units in print CSS: they ignore page breaks.
- Set PDF metadata (title, author if known, language) so the file reads well in viewers and screen readers. Headings as real `h1`-`h3` give the PDF its bookmarks in Chromium and WeasyPrint.
- Accessible PDF (PDF/UA): tagged output (check the installed engine's option: WeasyPrint has PDF/UA variants, Playwright's `page.pdf` has a `tagged` option in recent versions, LibreOffice's PDF export has a tagged-PDF setting), the document language set (`<html lang="en">`), the title in metadata and shown in the window title, bookmarks from headings, alt text on images. Reading order still needs a human check. Validate with veraPDF or PAC when available.
- Print CSS that pays off: running heads with `string-set: chapter content()` on `h1` and `content: string(chapter)` in a margin box; `counter(page)` and `counter(pages)` for "3 of 12"; `break-inside: avoid` on figures and short tables; `hyphens: auto` (works only when `lang` is set) for justified text.

## Templates and editing existing files

1. A supplied template governs: fill it in place, keep its styles, numbering, cover fields and file naming. Do not "improve" its look.
2. Never save over the input file. Write a new file and keep the original.
3. Write down what must survive before editing: every fact, required wording, section order, tracked changes or comments.
4. Text replace works run by run; a phrase split across differently formatted runs will not match. Count matches; zero matches is an error.
5. Restyle by changing styles, not by formatting each paragraph. If a document is full of direct formatting, clear it paragraph by paragraph and re-apply styles.
6. Re-render after every edit; text changes move page breaks.
7. After building or editing, reopen the saved file and assert the structure: every expected heading exists and is not empty, template tokens (`{{name}}`, `[Insert]`) are gone, and no token was split across runs (a split token survives a text replace unseen).

## Render for QA

```bash
soffice --headless --convert-to pdf --outdir out file.docx
pdftoppm -png -r 100 out/file.pdf out/page
```

`soffice` may be called `libreoffice`, or need its full path on Windows. No `pdftoppm`: PyMuPDF (`fitz`) can rasterise pages. Look at all pages together first to judge rhythm and consistency, then open any page that looks off at full size (100 dpi or more: widows and faux bold are invisible at 60) and go through the visual review in SKILL.md. A contact sheet with Pillow:

```python
import glob, math
from PIL import Image
files = sorted(glob.glob("out/page-*.png"), key=lambda f: int(f.rsplit("-", 1)[1][:-4]))
ims = [Image.open(f) for f in files]
w, h, cols = ims[0].width, ims[0].height, 4
sheet = Image.new("RGB", (cols * w, math.ceil(len(ims) / cols) * h), "white")
for i, im in enumerate(ims):
    sheet.paste(im, ((i % cols) * w, (i // cols) * h))
sheet.save("out/contact.png")
``` LibreOffice's rendering of a .docx is a check, not the final word: Word's line breaks can differ slightly.

## Lint

`python scripts/lint_docx.py file.docx [--json]` checks what is measurable in a .docx: fake headings, empty paragraphs used as spacing, placeholder text, small text, skipped heading levels, heading styles still bound to theme fonts or the default blue, too many font families, typed bullets, manual page breaks, full-grid tables and tables without a repeating header row, images without alt text, and heavy direct formatting. It does not see the rendered page: render and look as well. Exit 1 means errors to fix.
