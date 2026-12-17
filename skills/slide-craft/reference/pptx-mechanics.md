# PPTX mechanics: building, editing, rendering

The design rules only help if the file behaves. These are the file-level traps that break good designs, whichever library writes the deck.

## Building a new deck

- **Set the slide size first:** 13.333 × 7.5 in (16:9). python-pptx defaults to 10 × 7.5 in (4:3); change `prs.slide_width` and `prs.slide_height` before adding slides.
- **Keep the system in one place:** colours, fonts, sizes and margins as named constants at the top of the build script. Every value on a slide comes from that list; a colour that is not in the palette is a defect.
- **Plan layouts before building:** write the layout family next to each outline line. A 10-slide deck uses at least four families, and no three in a row match.
- **Fit text by measuring, not by autofit.** Shrink-on-overflow is only a flag in the file; PowerPoint does the shrinking when it opens the deck, and LibreOffice may not, so the result differs by app. python-pptx's `fit_text()` needs the font file, sets one size for every run and turns autofit off. Instead, estimate before placing:
  - width of a line ≈ characters × font size × width factor, with the factor about 0.5 for condensed faces, 0.55 to 0.6 for normal sans and serif, 0.62 or more for wide or bold slab faces; add about 10% safety;
  - lines = ceil(text width / box width), height ≈ lines × size × 1.2;
  - if a single long word is wider than the box ("Infrastructure" at 60 pt), the box is too narrow, whatever the line count says;
  - when a text box grows, anything below it and any panel behind it must move or grow too. This is the most missed overlap.
- **Turn off shrink-on-overflow** on text you have sized (`MSO_AUTO_SIZE.NONE`), so the deck looks the same in every app.
- **Bullets come from the paragraph format, never typed.** A typed "•" plus the layout's own bullet gives two. One item per paragraph; never one paragraph joined with line breaks.
- **Pictures:** `add_picture(left, top, width, height)` stretches the image to the box. Compute the crop yourself: compare the image ratio with the frame ratio and set `crop_left/right` or `crop_top/bottom` so the image covers the frame without distortion.
- **Charts:** prefer native charts (python-pptx `add_chart`, pptxgenjs `addChart`) so the data stays editable. Set colours per point to mark the key bar in the accent; delete the legend when you label directly.
- **Shapes pick up the theme's style.** python-pptx autoshapes carry a `p:style` element that points at the theme's line, fill and effect; LibreOffice then draws a theme shadow even when you emptied the effect list. For flat shapes, remove it: `sp = shape._element; style = sp.find(qn('p:style')); sp.remove(style) if style is not None else None` (`from pptx.oxml.ns import qn`), then set fill and line explicitly (`shape.line.fill.background()` for no outline).
- **Speaker notes:** `slide.notes_slide.notes_text_frame.text = ...`. Presented decks keep their detail here.
- **Titles in the title placeholder.** Screen readers and the outline view read the title placeholder. Use a layout with a title (style it as you like), or, on a blank layout, still give each slide a title placeholder and move it off the visible area if the design shows no title. Titles must be unique across the deck.
- **Alt text:** set it on pictures and on the group for a diagram built from many shapes (python-pptx: `shape._element` → `p:nvPicPr/p:cNvPr` or `p:nvGrpSpPr/p:cNvPr`, attribute `descr`).
- **Never leave empty placeholders.** A layout's unused placeholder shows "Click to add text" in edit mode and looks broken. Use a blank layout and add your own boxes, or delete unused placeholders.
- **Fonts:** set the font name on every run you style, or set the theme fonts. Text with no font set falls back to the theme (often Calibri or Aptos), which silently undoes a chosen direction.

## Editing an existing deck (step 0 for redesigns and small edits)

1. **Write down what must survive** before changing anything: slide order, every number, logos, legal or required wording, the brand's colours and fonts, the presenter's notes.
2. **Extract first:** pull every slide's text and notes into an outline. A redesign keeps the words and facts and rebuilds the look; it does not rewrite the argument unless asked.
3. **Use the least invasive tool that works:** replace text inside existing runs, then edit with python-pptx, and only then edit the XML. Change the structure (slide count, order, which slides exist) before editing text.
4. **Never save over the input file.** Write a new file and keep the original.
5. **A replace that matches nothing is an error, not a success.** Text replace works per run: a phrase split across two differently styled runs will not match, so check counts.
6. **Know the blind spots:** text inside charts, SmartArt, and on masters or layouts (footers, slide numbers) is not reached by walking slide shapes.
7. **Removing an item from a template slot means removing its whole group** (the text box, its icon, its background shape), not only the text, then re-spacing what is left.
8. **Deleting a slide** in python-pptx means removing its entry from the slide list; the slide part can stay in the package as an orphan. Prefer building a fresh deck from the outline for big redesigns.
9. **Re-check after every edit.** Changing text is the most common way an edit breaks a slide (a longer word, a new line, a collision).

## Render for QA

Looking at the slides is the step generated decks skip. Do it every time a renderer exists.

```bash
soffice --headless --convert-to pdf --outdir out deck.pptx
pdftoppm -png -r 80 out/deck.pdf out/slide
```

`soffice` may be called `libreoffice`, or need its full path on Windows. No `pdftoppm`: `pdf2image` or PyMuPDF (`fitz`) can rasterise the PDF.

- Look at all slides together first, on a contact sheet, to judge rhythm, repetition and pacing; a dense slide should be followed by a lighter one. With Pillow:

```python
import glob, math
from PIL import Image
files = sorted(glob.glob("out/slide-*.png"), key=lambda f: int(f.rsplit("-", 1)[1][:-4]))
ims = [Image.open(f) for f in files]
w, h, cols = ims[0].width, ims[0].height, 3
sheet = Image.new("RGB", (cols * w, math.ceil(len(ims) / cols) * h), "white")
for i, im in enumerate(ims):
    sheet.paste(im, ((i % cols) * w, (i // cols) * h))
sheet.save("out/contact.png")
```
- Then open each slide that looks off at full size and go through the visual review list in SKILL.md, citing slide numbers.
- LibreOffice is a quick check, not the final word: fonts it lacks are replaced, and line breaks can differ from PowerPoint. Missing fonts in the render are expected when a non-installed face was chosen; say so instead of "fixing" the design to match the substitute.
- Fix in a loop: snapshot, fix, re-run lint and render. If a fix raises the number of errors, roll it back; one fix often breaks a neighbouring slide.
- Keep a short list of the critical values (numbers, units, dates, names) and check each against the rendered slides at the end. A clean lint does not prove the numbers are right.

## Lint

`python scripts/lint_deck.py deck.pptx [--mode presented|sent] [--json]` checks what is measurable in the file: text below the floors, placeholder text and empty placeholders, shapes off the slide or hugging the edge, probable overflow, shrink-on-overflow, stretched pictures, too many fonts and non-Office fonts, words per slide, topic titles, three same-structure slides in a row, emoji, a "thank you" ending, and missing speaker notes. It reads explicit sizes only (inherited sizes are not checked) and its overflow figure is an estimate: the render is the judge. Exit 1 means errors to fix.
