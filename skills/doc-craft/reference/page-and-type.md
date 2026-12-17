# Page and type rules

Sizes are for print on Letter or A4. For a screen-only PDF the same sizes work; do not go smaller.

## Page

- Margins: the 1 in default is a typewriter habit. For a single column at 11 to 12 pt on Letter, use 1.25 to 2 in left and right (A4: 32 to 50 mm). Make the bottom margin about 0.25 in larger than the top so the text block does not look as if it sags.
- Measure (line length): about 60 to 80 characters for body text. A 6.5 in column (Letter with 1 in margins) at 11 pt holds about 90 to 100 characters, which is too long. Fix it with 1.25 to 1.5 in side margins, a 12 pt body, a side-margin layout, or two columns. Count the characters on a rendered line to check.
- A side margin of 1.8 to 2.5 in for notes, figures or numbered side headings is a strong, quiet signature for reports and guides.
- Running header or footer: page number on every document of two pages or more; title or section in the header only for long documents. Never "Confidential" or a date on a class assignment unless asked.
- Cover pages only for documents over about 8 pages, or when a template requires one. A one-page memo starts with its content.

## Type scale (points)

Two ways to build heading hierarchy; pick one per document by genre:

- **Understated** (letters, memos, essays, papers, most short documents): headings barely larger than the body (12 pt body, 12.5 to 13 pt heading), bold, set apart mainly by space. This is what typographers do and what generated documents rarely do.
- **Display** (guides, reports with a cover, handbooks): a clear scale.

| Role | Understated | Display | Notes |
|---|---|---|---|
| Title | 16 to 20 | 24 to 36 | First page or cover only |
| Heading 1 | 12.5 to 14 bold | 16 to 20 | |
| Heading 2 | body size, bold | 13 to 15 | Different from the level above by size, weight or space, never only by colour |
| Heading 3 | avoid | 11 to 12 bold | Three levels at most; two is better |
| Body | 10.5 to 12 | 10.5 to 12 | |
| Caption, footnote, table text | 8.5 to 10 | 8.5 to 10 | Never below 8; running text never below 9.5 |

- **Line spacing** 120 to 145% of the type size. In Word: "Multiple" 1.03 to 1.24 or "Exactly" in points (13.5 to 16 pt for 11 pt text). Word's "Single" is about 117%, "1.5 lines" about 175% (too loose), "Double" about 233%. Never "At least". In CSS, `line-height` 1.25 to 1.45.
- **Space around headings:** space above a heading is larger than space below it, and both are larger than the space between paragraphs.
- **Headings in sentence case.** Not Title Case, not all caps, not underlined, not centred (a title on a cover may be centred). Hyphenation off in headings.
- **Numbered headings** only when the text refers to sections: 1, 1.1, 1.1.1; never mixed with letters or roman numerals.
- Space between paragraphs **or** first-line indents, not both. Space: 4 to 10 pt after each paragraph. Indent: 1 to 4 times the type size (a 0.5 in indent is too deep), and no indent on the first paragraph after a heading.
- At most two levels of indentation in the whole document.
- Headings keep with the next paragraph, so a heading never ends a page.
- Left-aligned (ragged right) body text unless the genre demands justified (book, some papers); justify only with hyphenation turned on, or it shows rivers.
- Emphasis: italic for emphasis in running text, bold only for terms being defined or for warnings, never both on the same words. Underline only for links. All caps only for labels under one line, with 5 to 12% extra letter spacing. Never fake small caps (shrunken capitals).
- Real characters, not typewriter habits: curly quotes and apostrophes (straight marks only for feet and inches), an en dash for ranges (2024–2026) and an em dash or spaced en dash for breaks, never `--`; the ellipsis character, not `...`; one space after a full stop, never two; real ©, ™ and × symbols; tables, not tab stops, for columns.
- Numbers: right-align numeric columns. Many serifs (Constantia, Georgia, Sitka) use old-style figures that bob up and down; set tables in a face with lining figures (most sans faces, Cambria) so columns line up.
- Fonts sold as named weights (Franklin Gothic Book / Demi / Medium, Segoe UI Semibold, Bahnschrift SemiBold): pick the heavier face by name and turn bold off, or Word and LibreOffice draw a fake bold.

## Lists

- A list is for items that really are parallel. Three to seven items. If every item needs a bold lead-in and a full sentence, it is prose: write paragraphs.
- No nested lists deeper than one level.
- Numbered lists only when order or reference matters (steps, requirements).

## Tables

- A table is for comparing across rows. Not for layout.
- Light horizontal rules only: one above the header, one below it, one at the bottom. No vertical lines, no full grid, no zebra stripes unless the table is very wide.
- Header row marked as a header (repeats on every page) and set apart by weight, not by a saturated fill.
- Amounts right-aligned with the same decimals (decimal tabs where the decimals vary), a leading zero on values below 1 (0.25), the currency symbol on every amount or only in the header, consistently. Identifiers (codes, phone numbers) are text: align them left. Text left-aligned; units in the header, not in every cell. Generous cell padding.
- Figures in tables are tabular (equal width) and lining; in CSS `font-variant-numeric: tabular-nums lining-nums`.
- Simple rectangular tables: no merged or split cells and no nested tables in anything that must be accessible.
- A short table (under about 15 rows) stays on one page: set keep-with-next on every row but the last.
- A caption or a title that states what the table shows. Number tables and figures when the text refers to them.

## Figures and images

- Every image is the size its content needs, with its aspect ratio kept.
- Captions explain what to see, not just what it is ("Waste peaks on Mondays", not "Figure 2: Waste by day").
- Alt text on every meaningful image in a .docx.
- Charts: one message each, direct labels, no 3D, no gridline clutter, the key series in the accent colour and the rest neutral.

## Colour

- Most good documents are black text on white with at most one accent.
- The accent marks headings, rules or the single most important item. Body text is never coloured.
- Body text a very dark near-black (for example #1F1F1F) rather than pure black is fine; grey body text below about 4.5:1 contrast is not.
- Callout boxes: at most one per two or three pages, and each must hold something the reader would otherwise miss (a warning, a deadline, the decision needed).

## Writing that reads as human

- Bottom line up front: the first sentence of the document and of each section says the point or the request.
- Concrete nouns and numbers beat adjectives. Cut "comprehensive", "robust", "seamless", "leverage", "delve", "in today's fast-paced world", "it is important to note".
- One term for one thing throughout; do not vary words for variety.
- For instructions and policies, headings phrased as the reader's questions ("Who can apply?") and if-then tables for conditional rules work best (US Federal Plain Language Guidelines).
- Read the headings alone: they should tell the story.

**Measured tells of generated text.** Counts per 10,000 words, human writing against model output (Pangram's comparison of chat-style text; treat them as budgets, not hard limits):

| Pattern | Human | Model | Budget for a document |
|---|---|---|---|
| Bold phrases in body text | about 2 | about 65 | a handful in the whole document |
| Bulleted lists | about 3 | about 28 | lists only for parallel items; three short items go inline as a series |
| Em dashes | about 5 | 32 to 45 | about 5; prefer commas, colons, brackets |
| Groups of three ("fast, simple, and reliable") | about 5 | about 19 | vary the count |

Also cut "not just X, but Y", "it's not X, it's Y", rhetorical questions answered at once, and closing summaries that restate the introduction.

**Characters and markup that should never reach a deliverable:** emoji at the start of a heading or list item, ⚠, ✅, → used as a bullet, box-drawing lines (─ │), ≈ in prose, and leftover Markdown (`**`, a line starting with `#`, `---`, triple backticks) or chat citation markers.

## Bans (generated-document tells)

- Fake headings: bold body-sized lines instead of heading styles.
- Empty paragraphs or repeated line breaks used for spacing; manual page breaks used to push a heading to the next page (use keep-with-next).
- Blue default heading colour kept by accident; a different colour for every heading level.
- Gradient or stock-photo cover bands; icons or emoji before headings.
- A table with every border on and a saturated header fill.
- Bullet lists where every item is a full paragraph with a bold lead-in.
- More than two font families; text in more than three sizes on one page outside headings.
- Placeholder text, "[Insert ...]", "Lorem ipsum", "TBD", an empty table of contents.
- An unrequested "Executive Summary" on a one-page document; a "Conclusion" that repeats the introduction.
