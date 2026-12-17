# Divergence — choosing a direction that is not the one you always choose

> Added 2026-11-14 (web/app design upgrade). Read this **before** the Design Read line in craft
> Step 1, on every greenfield page or site. It does not apply to a contract-managed project
> (`design.md` / `tokens.css`), where pages must share the system. Sources and licences:
> ../NOTICE.md; the wider write-up is `wiki/web-dev/open-source-design-skills.md`.

The bans and the audit rules remove bad output. They do not stop good output from being the same
good output every time. That needs a step of its own, and this is it.

## 1. The evidence: what this skill produces when nothing pushes back

On 2026-11-14 three blind builds ran through the full web door on three unrelated briefs: a coffee
subscription, analytics software for climbing gyms, a ceramic artist's portfolio. Each passed the
bans. Each was built by a separate run that never saw the others. They agreed on:

| Decision | Result |
|---|---|
| Display face | **Big Shoulders Display**, 3 of 3 |
| Ground | pale and nearly colourless (lightness 0.935 to 0.955, chroma 0.012), 3 of 3 |
| Accent | one orange-to-rust hue (OKLCH hue 38 to 50), 3 of 3 |
| Governing idea | the page as a measuring instrument of the subject's world (a tide table, a route-setter's tape, a height chart), 3 of 3 |
| Device | a spine down the left edge that every section hangs from (a rope, a ruler), 2 of 3 |
| Genre and dials | editorial, ENERGY 3 / RHYTHM 3 / MOTION 2, in the two that stated them |
| Second face | a quiet grotesque or text serif; no script, slab, rounded, wide or mono-led face in any |

A fourth run on an app brief (a practice tracker) landed on warm bisque paper, a serif display, an
ember accent and uppercase mono labels, which is the cream-serif-terracotta cluster in § 3.

A fourth web run on a held-out brief (a lakeside campground) repeated all four: the same face, a
pale sage ground, an orange accent, the lake drawn as a depth chart. A blind grader asked to sort
eight pages by "same designer's hand" put exactly these four in one group.

**What the first version of this pass did, measured the same day.** It removed the sameness (the
four pages built with it each sorted into a group of their own) and it made the pages worse: two
blind graders scored them 210 of 320 against 246 of 320 for the old builds, on distinctiveness,
coherence, craft and fit. The old builds won on idea ("turns the size of the vessels into the
design"); the new ones changed colour and type and lost the idea, and they dropped basics (a hero
with no readable name, pale text on a yellow ground, an empty band, sections that looked like
three designs). Steps 5 and 6 below exist because of that result.

**What this version did.** Four fresh builds on the same four briefs scored 244 of 320 against the
old builds' 246: level overall, craft up (59 against 48 of 80), distinctiveness of a single page
down (58 against 65 of 80), because the graders still liked the old chart ideas one page at a
time. In the sameness sort the old four grouped together again (mean pair similarity 8.0 of 10);
the new four averaged 4.2, with one pair grouped (see the last bullet of § 3). So this pass buys
variety across a portfolio and cleaner pages, not a better single page. Sample: four briefs, one
build each, two graders of the same model family.

None of these choices is wrong. Together they are a house style nobody chose. The ledger
(`rotation-ledger.mjs`) only sees builds that were recorded on this machine, so it cannot catch a
reflex that shows up on the first build of every new project. The list below can.

## 2. The divergence pass (six steps, written down, before any token)

1. **Name the default and ban it.** Write one line: *"The page this category gets by default is
   …"* (for a coffee subscription: a warm cream page, a serif headline, three plan cards). That
   page is now off the table.
2. **Look at the subject's world before you look at design.** List at least five things from its
   world (objects, places, rituals, sounds, documents), five colours that really occur there, and
   the three obvious interface choices for this kind of page. Tokens get named after the world
   (`--ink`, `--kiln-brick`), not after a grey scale.
3. **Check your first idea against § 3 and § 4.** If it sits in a house reflex or a current
   cluster, it stays only with a reason that comes from this brief and would not fit a neighbouring
   brief. "It suits the tone" is not a reason. At most **one** house reflex per build.
4. **Write three directions that differ in structure, not in palette.** Use the levers:
   - *borrow a model from another domain* (a shop as a stage set, a portfolio as a walk through
     rooms); the examples in this list show the lever, they are not directions to reuse, and a
     borrowed board, chart, ticket or log is the chart form that § 3 says to vary
   - *invert the job* (the page shows the process, not the product; the footer is the hero)
   - *shift a constraint* (no images at all; one colour only; one screen, no scroll; text at one size)
   - *swap the structure* (a table where cards would go; a map, a timeline, a single long sentence)
   - *push one facet to its extreme* (type at 40% of the viewport; density of a timetable; total quiet)

   Then move on **at least three of the five axes in § 5** between the directions. For more
   starting points, read `wiki/web-dev/design-directions.md` (18 directions from live sites, each
   with fit and failure) and `wiki/web-dev/design-language-library.md` (13 rendered languages).
5. **Pick the direction with the strongest idea, not the one furthest from the reflexes, and say
   what you turned down.** The idea is strong when it is built from one specific fact of this
   brief (the size of the vessels, the roast day, the depth of the lake) and that fact shapes the
   layout of every section, not only the hero. Distance from the house style is worth nothing if
   the idea is weaker than the default would have been. If the direction that sits in a reflex
   has the strongest idea, **keep the idea and move its surface**: change the face, the ground
   and the accent (three of the five axes in § 5), and give the idea a different form than a
   chart. One line each in the build's top comment or the menu: the pick, the two rejected
   directions, and why. If the user is reachable and the choice is close, this is where an option
   board earns its place ([option-boards.md](option-boards.md)).
6. **Floor check, before any token and again on the screenshot.** A direction that fails one of
   these is not finished, however unusual it looks:
   - The first screen shows the name as readable text, says what this is in one sentence, and
     has one action. A drawn scene, a shape or a visually hidden heading is not the name.
   - Every item the brief lists (plans, counts, dates, sections) is on the page and easy to find.
   - The idea carries a fact from the brief through every section. New colours and a new face on
     the usual hero, cards and footer is a reskin, not a direction.
   - On a saturated, mid-tone or dark ground, run `check-contrast.mjs` on body, helper and link
     text. Coloured grounds are where small text fails; tinted text on a tinted ground nearly
     always does.
   - No empty band taller than about a third of the first screen unless the emptiness is the
     signature and something on the screen says so.
   - One system down the page. A section that changes ground colour needs a role for the change;
     three unrelated grounds read as three designs.

Then write the Design Read line and the dials as usual. The dials are a decision too: if the last
builds were all 3/3/2, a 1/2/1 page is a direction.

## 3. House reflexes (measured here; each needs a reason from the brief)

**Surface reflexes. This is where the sameness is; move these.**

- A condensed heavy grotesque in capitals for display (Big Shoulders Display above all; also its
  neighbours in the same genre). It joins the reflex list in SKILL.md.
- A pale, almost grey-white ground with a hint of warmth or cool.
- A single orange, rust, ember or terracotta accent.
- A left-edge spine (rule, rope, ruler, timeline) that sections attach to.
- Editorial genre with high energy and medium motion.
- Uppercase mono labels for metadata.
- **The escape route is a reflex too.** Told to leave the list above, three of four builds went
  to the same place: a dark saturated field between teal and purple (cobalt most often), a wide
  extended grotesque (Unbounded, Anybody, Archivo at wide width) and cream as the only other
  colour. One of these per build at most; a mid-tone, a warm colour field, a light page with a
  strong colour plan, or a different type genre are all still open.

**The habit to keep, in a new form.** Building the page from a fact of the subject's world is
what two blind graders rewarded most in the old builds ("the idea comes from the subject and
runs through the whole page"). Keep that. What repeats is its form: always a chart, table, log
or gauge, drawn in SVG, on pale paper. Carry the fact another way: by scale (one thing at its
real size), by sequence (the page ordered as the week, the route, the firing), by material (the
surface the subject is made of), by count (twelve of something, shown as twelve), by voice, or
by a photograph-sized image. A chart is allowed when the content is data the visitor came to read.

## 4. Current clusters (where model output crowds now, including the old escapes)

Read from Anthropic's own `frontend-design` skill, Hallmark, and practitioner write-ups on
2026-11-14. Avoiding purple gradients only moved output to the next crowded look.

- **Cream, serif, terracotta.** Warm cream paper, a high-contrast serif display, an accent near
  `#D97757`. The second wave after purple.
- **Dark signal.** Tinted near-black (`#0B0B0B`, `#111`) with one acid green, cyan or vermilion accent.
- **Broadsheet cosplay.** Hairline rules, zero radius and dense columns on content that is not editorial.
- **The SaaS card kit.** One radius, one grey shadow, gradient washes, three identical cards.
- **Template chrome.** A caps eyebrow over the heading; `A · B · C` meta strings; `WORD — fragment`
  labels; an arrow glyph on every link; `//` prefixes; mono type on labels where nothing is code.
- **One accented word** in the headline, by italic, weight or colour.
- **The automatic "distinctive" faces** after the ban on the usual ones: the list moves, so the rule
  is a stated reason for the face, not a longer ban list.

A brief can ask for any of these by name, and then the brief wins.

## 5. The five axes to move on purpose

| Axis | Some of the range (not a menu to pick from blindly) |
|---|---|
| **Ground** | pale neutral · dark · a saturated colour field · mid-tone (kraft, slate, clay) · photographic · two grounds split by a hard seam |
| **Type genre** | condensed grotesque · high-contrast serif · low-contrast old-style serif · slab · rounded · wide extended · mono-led · humanist sans · script or hand · blackletter or display · one face at one size |
| **Colour plan** | one accent · two inks, no neutral · colour only for state · a full family at one lightness · no colour at all · colour from photographs only |
| **Structure** | section stack · one screen · table or index · map or plan · timeline · mosaic · a single column of prose · horizontal travel · layers you move between |
| **Imagery mode** | none · photographs · drawn diagrams · illustration · type as image · pattern and texture · 3D or shader · found documents and scans |

Two directions that share four of five rows are the same direction.

## 6. One signature, and three tests

- **One signature.** The thing a visitor will remember, shown on the first screen and named in one
  sentence. If removing it leaves the concept unchanged, it was ornament.
- **80/20.** About 80% proven patterns, 20% distinctive, and the 20% is spent in four places: one
  bold visual move, voice in the microcopy, one micro-interaction, one detail only a real user of
  this product would know.
- **Mirror test.** Imagine the same request for the neighbouring subject (a tea subscription, a
  yoga studio's software, a glassblower). Would it get this same combination of shape, hero, type
  and colour? If yes, change one decision and say which.
- **Soul test.** Could a stranger name the kind of product from a screenshot with the logo hidden?
- **Swap test.** Could the page be rebranded by changing only the labels? Then it has no direction yet.
- **The kind of business sets the toolbox.** A cafe, shop, clinic or maker gets photographs or real
  material, flat colour and type. Shaders, scenes and gradient atmospheres are for products that
  are themselves digital, and then only one.

## 7. Measured checks (cheap, and they catch what the eye forgives)

1. **Accent test.** Convert the primary and the accent to OKLCH. Under about 20° of hue apart, they
   are one colour. Name a job the accent does that the primary does not, or delete it.
2. **Density register.** Look at the page at 25% zoom. If every band has the same weight it is a
   stack, not a composition. One band must be clearly louder and one clearly quieter.
3. **Funded claims.** For each claim in the design notes ("the card reads as raised", "a warm
   ground"), compute the real difference. A lightness gap under about 0.03 between a card and its
   ground is invisible; it is not there.
4. **The face is shipped.** The first family in the display and body stacks is a real font with a
   file or a link in the build, not a system keyword. Declared is not shipped.
5. **Dose caps.** Backdrop blur on at most one or two elements. Glow, shadow, radius and badge never
   all on one element. Accent area about 5% of a screen; over 8% it is no longer an accent.
6. **Radius by role, concentric.** An inner radius is the outer radius minus the inset. A new radius
   value means a new role (page card, floating layer, row, tag); otherwise reuse one.

These add to the audit rules; they do not replace `audit-rules.md` or `check-contrast.mjs`.

## 8. When not to diverge

Dashboards, admin tools, settings and forms: legibility and familiarity beat idiosyncrasy. Run § 7
and skip § 2. A contract-managed project: the contract wins. A brief that names a look: the brief wins.
