# Direction finding — choosing an app direction that is not the usual one

> Added 2026-11-14 (web/app design upgrade). Read this before committing to a direction on a new
> app or a new design language. It does not apply when `.tactile.md` already fixes the look, and
> it never overrides `platform-conventions.md`, the AR-T rules or the touch, type and safe-area
> floors. Sources: `wiki/web-dev/open-source-design-skills.md` (the harvest, with licences).

The seven named languages are a short menu, and a short menu is why apps converge. A blind build
on 2026-11-14 (a practice tracker, brief: "surprise me") chose warm bisque paper, a serif display
face, an ember accent and uppercase mono labels. That is the cream, serif and terracotta look that
model output crowds into across web and app alike. It was well made and it was the default.

## 1. Four questions, answered in a comment at the top of the first screen

1. **The one question this screen answers.** That answer is the hero. Everything else is below it.
2. **The design language the subject's real world already owns.** A metronome, a logbook, a
   scoreboard, a boarding pass. Borrow from there, not from other apps.
3. **One temperature:** clinical, warm, urgent, playful or calm. Mixing two is the commonest tell.
4. **The stage.** If the subject has a place (a kitchen, a trail, a studio), the app is that place
   with surfaces floating on it. If it has none, say so and stay flat.

## 2. The divergence pass

1. **Name the default app for the category and ban it.** A habit tracker: a streak number, a ring,
   a list of cards. Write it down. It is off the table.
2. **List the subject's world:** five objects, five colours that really occur there, the sounds
   and the feel of its tools. Sound and haptics are part of an app's language; a web page has
   neither.
3. **Check the first idea against the reflexes:** warm cream or bisque ground; a serif display
   face; an orange, ember or terracotta accent; uppercase mono labels; a dark ground with one
   neon accent; a ring or arc as the hero; rounded cards in a single column. Two more, measured
   on 2026-11-14 across four blind app builds: a condensed all-caps grotesque as the display face
   (Big Shoulders Display, Bebas Neue, Anton, Oswald: the web door's reflex, it crosses over), and
   the screen dressed as a paper or hardware object (a log, a ticket, a departures board, a
   gauge), which three of the four builds chose. Any of these needs a reason that comes from this
   brief and would not fit a neighbouring app.
4. **Write three directions that differ in structure:** borrow a model from another domain, invert
   the job, shift a constraint (one screen; no cards; one colour), swap the structure (a timeline
   where a list would go; a single object you manipulate), push one facet to its extreme. Draw on
   `wiki/app-dev/design-directions.md`: 14 directions from shipping apps (tray continuity,
   dimensional texture, game-engine utility, dot-matrix hardware, cinematic data canvas,
   neutral-with-meaning, signage-glance, bottom-first, character rig, widget-first, elevated
   familiarity, spring-token motion, and two for desktop) with fit, failure and a build note.
5. **Pick the simplest one the brief earns, by the strength of its idea and not by its distance
   from the reflexes.** Record the pick, the two turned down, and the nearest of the seven
   library languages in `.tactile.md`. Then the floor: every number on the screen reads without
   a caption (a metaphor the user has to decode loses to a plain number beside it), every screen
   and state the brief names is built, and small text on a coloured ground passes contrast.

## 3. One signature pattern, and where the budget goes

An app is remembered for one moment in the hand: a transition, a gesture, a number that moves.
Pick **one or two** from the 18 patterns in `wiki/app-dev/design-directions.md` (tray chain,
shared-letter label morph, chart scrub with haptic ticks, shape-morph button, completion trio,
tilt-to-press, and others) and spend the motion, haptic and sound budget there. Everything else
uses the platform's own behaviour.

**Hero-element ladder.** Reach for the cheapest rung that carries the idea: typography and layout,
then symbol composition, then charts, then drawn shapes (Skia, Canvas), then bundled illustration,
and animation files (Lottie, Rive) last.

## 4. Tests before the build is called a direction

- **Swap test.** Could the app be rebranded by changing only the labels and the accent? Then it has
  no direction yet.
- **Screenshot test.** With the name hidden, can a stranger say what the app is for?
- **Settings test.** Does the language survive a settings screen and an empty state? A language
  that only works on the hero screen is a marketing style.
- **Quality ladder.** Functional, correct, coherent, specific, exceptional. Most builds stop at
  coherent. *Specific* means a detail only a real user of this product would recognise.

## 5. QA by forcing states

Add a development-only switch that seeds the store with named fixtures at the data boundary, not in
the view: **empty, one item, large collection, long names, missing assets, error**. Shoot each.
Under the largest text size the layout should recompose, not shrink; atomic data (prices, times)
stays whole. What VoiceOver or TalkBack reads must agree with what the pixels show.

## 6. From an HTML mock-up to native: the failures that do not raise an error

- Every flex container needs an explicit direction. React Native defaults to column.
- Every string sits inside a text element.
- Each screen edge is inset exactly once (safe area or padding, not both).
- Hover variants become pressed styles.
- Check keyboard avoidance with the keyboard open, on a device.
- Search each screen for display literals to prove it reads real state.
- Judge against a full-height shot, not a cropped one, and record which platforms actually ran.

`rn-translation-traps.md` owns the rest of this list.

## 7. When not to diverge

Utilities, settings-heavy tools and anything that replaces a default app: start system-honest and
familiar, and raise the craft only where it beats expectation. A brief that names a look: the brief
wins.
