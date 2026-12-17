# Option boards: show a few built designs and let the user combine them

Most of impeccable says: pick one bold direction and build it. Use a board only while the direction is
still open, or when the user asks to see options. It is a local HTML file and never ships.

## When to build a board

| Situation | What to make |
|---|---|
| The direction is settled and one thing needs refining | No board. Change the real page ([craft.md](craft.md)) |
| The direction is open, or "show me some options" | A board with at least three options |
| One idea that has to be felt at full size, such as a landing hero | One full-size page, no board |
| Motion, or a nav or hover that only makes sense in the real page | The in-page picker: [variant-picker.md](variant-picker.md) |

## Before you build

1. **Pitch in words.** One line per direction: layout, type, colour, imagery. A wrong direction costs
   nothing to drop at this point. Skip this when nobody is there to answer.
2. **Build one option and look at it.** Render it with `node scripts/shot.mjs`. Check that the tokens load,
   the copy is the real copy, and the page is the one that was asked for. If it is wrong, fix the brief
   before building the others.

## What goes on it

- At least three options. Two options in the first round may share at most one of layout, type, colour and
  imagery. Shrink them to thumbnails: they should still look like different designs.
- Go from the safe reading of the brief to one you are unsure about.
- Change one axis at a time where you can, so the user can take the type from one and the layout from another.
- The floors still hold: contrast, focus styles, reduced motion, real copy, no reflex fonts.
- No icon or image yet? Use a labelled placeholder, not a poor drawing.
- Redesigning a live page? Put a screenshot of it first, with the id `1-now`.

## Ids the user can talk about

"Like 2a, but with the type from 1c" only works when ids never change.

1. A round is a `<section class="dv-turn">` with the id `t1`, `t2` and so on. The newest round goes on top.
2. An option's id is the round and a letter: `1a`, `1b`, `2a`. It sits on the option's outer element.
3. An id is never reused, renamed or removed, even when the option is rejected.
4. In the file, every mention of an id links to it.
5. A round ends with one `.dv-next` line: two or three replies the user could send back.

## Starting file

```html
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Options: project name</title>
<style>
  /* Keep the board plain: the options are what people should look at. */
  body { margin: 0; padding: 2rem; background: #ececec; color: #222; font: 14px/1.5 system-ui, sans-serif; }
  .dv-turn + .dv-turn { margin-top: 3rem; padding-top: 2rem; border-top: 1px solid #bbb; }
  .dv-opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), max-content)); gap: 2rem; }
  .dv-opt, .dv-turn { scroll-margin-top: 1rem; }
  .dv-card { background: #fff; overflow: hidden; }
  .dv-opt:target .dv-card { outline: 3px solid #1a5fb4; }
  a { color: #1a5fb4; }
</style>

<section class="dv-turn" id="t1">
  <h2>Round 1: three directions</h2>
  <div class="dv-opts">
    <article class="dv-opt" id="1a">
      <p><a href="#1a">1a</a> Short name</p>
      <div class="dv-card">the design</div>
    </article>
    <article class="dv-opt" id="1b">…</article>
    <article class="dv-opt" id="1c">…</article>
  </div>
  <p class="dv-next">Try: "<a href="#1a">1a</a> with the type from <a href="#1c">1c</a>", or "new directions".</p>
</section>
</html>
```

## When to stop

Once the user picks an option or a mix, write the choice in `.impeccable.md` under *Costume & Theme*, close the
board and build the real page through [craft.md](craft.md).
