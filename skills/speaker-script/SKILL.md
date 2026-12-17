---
name: speaker-script
description: "Write a speaker script page: one light, step-by-step HTML sheet that tells a speaker what to say, what to do and show, where each thing is and how to get there, how to prepare, and what to do after. Use when the user wants a script, their lines, a run sheet or cue sheet for recording a video, a screen-recorded demo, a presentation, a talk or a call, including \"only my lines\" pulled from a group script. Spoken lines and guidance go through ghost so they sound natural. Slide design goes to deck or slide-craft; making the video itself goes to make-video or demo-reel."
metadata:
  author: ATLAS
  version: "1.0"
---

# speaker-script

A speaker script is the one page a speaker keeps open on a phone or second screen while they record or present. It works when they never have to think about what comes next: each step says what to say or do, where that thing is, and what they'll see when it works. The user's ten asks are the bar: step by step, good spacing, easy to read, easy to follow, light colours, full detail (say, show, where, how to get there, prep), ghost, plain words, smooth natural language, and lines that sound like a person talking.

`template.html` in this folder is the only home for the look. Copy it and fill it in; its `<style>` block holds the colours, sizes and spacing that meet the bar.

## Steps

1. **Gather.** Find the script or outline, the slides or app, the commands and files, the date, the place (Teams, OBS, Snipping Tool), the time limit, and whose lines the page covers. Settle how it's recorded: **live** (everyone together on a call or in a room) or **alone** (each speaker records their own parts and someone edits them together), and who edits. Ask when the request doesn't say: it changes the cues, the clocks and the After steps, and a wrong guess means a rewrite. Done when you can name every screen the speaker shows, every line they say, and how it's recorded. A screen or app you can't open still gets its steps: describe what to look for, and list it as unverified when you deliver.

2. **Settle the spoken lines.**
   - **Borrowed lines** (a group script, a deck's notes, text the user already approved) are copied word for word, because teammates and the slides share that text. The page says where the source lives, so a change goes there too.
   - **New lines** follow Spoken lines below.
   - **Graded work** that must be in the speaker's own words (course work counts, unless the user says otherwise): the page says the lines are a draft to read aloud and rewrite.

3. **Run what you quote.** Run every command that goes in a Type block once; its real output becomes the "You should see" block. A command you can't run here (the project isn't on this machine) gets a Do step saying what the speaker should see, with no "You should see" block, and goes on the unverified list. Every number comes from a source file or that run. A demo that calls a live service gets a replay or a fallback, so nothing can fail on camera. A small helper script the speaker runs (a demo replay, say) lives next to the project's other prep files, never inside the repo unless the user asks.

4. **Lay out the page,** in this order:
   - Title and a one-line subtitle: who, when, where, how long, and the hard limit.
   - Legend, then jump links when there are more than 5 sections, counting Before and After.
   - **Before** (`id="before"`): a checkbox list for prep. Lines read aloud once with a timer, secrets closed, notifications off, each window open and where it is, the demo run once, and, when it's recorded, the recording and its settings.
   - **Keep the edit clean** (alone only), right after Before: all their parts in one take and in order; change the slide, wait a second, then talk; about 2 seconds of quiet at the end of each slide, so the editor has a clean cut; after a stumble, wait 2 seconds and restart that slide from its first line, and the editor keeps the last good take; the same volume and pace all the way through.
   - **Order** table when there's more than one speaker or more than one clock: start time, part, who, and the cue that starts the speaker (alone: start times in the finished video).
   - One section per slide or part, each with an `h2` and a time pill (length, start time, and which clock).
   - **After** (`id="after..."`): stop, save, check the length and that no secret shows, upload settings, the check while signed out, hand-in. Alone: play back a few seconds, then hand the file to the editor with its path; the upload steps go to whoever does the final edit.

5. **Write the steps.** One block per step, with its label above it:

   | Label | Class | Holds |
   | --- | --- | --- |
   | Say | `say` | the exact words |
   | Do | `do` | one action: which window, tab, file, slide, button or key, and where it is |
   | Type | `cmd` | one command, absolute paths, ready to paste |
   | You should see | `cmd out` | the real output from step 3 |
   | Your cue | `cue` | live: the words someone else says right before the speaker starts |
   | In the video, just before you | `cue` | alone: the line the edit puts right before this part, so the speaker picks up from it |
   | Watch out | `warn` | a risk, and what to do if it happens |

   - Split a long spoken part with a Do step at the moment the speaker points, clicks or switches windows (Say, Do, Say). Joined back together, the Say blocks equal the source.
   - A menu path, shortcut or button label goes on the page only once you've confirmed it (official docs, or seen on screen); a label in an app you can't open isn't confirmed. Otherwise say what to look for ("the record option in the meeting controls"). Name what you couldn't confirm when you deliver.
   - Times come from the current plan. Live with material cut in later (a teammate's clip, a pre-recorded part): show both clocks, the raw recording and the finished video, and the limit the raw recording has to stay under. Alone: one clock, the finished video, with each speaker's length.
   - Each handover gets a Your cue block (live) or an In the video, just before you block (alone), and a pause wherever an edit will cut something in.

6. **Ghost pass.** Load ghost and write every Do, Watch out, prep line and the subtitle through it. New spoken lines get ghost too. Borrowed lines stay as they are.

7. **Check.**
   - `python ~/.claude/skills/speaker-script/scripts/check_page.py page.html --source script.md --guide-out guide.md` (drop `--source` when every line is new), then `bash ~/.claude/skills/ghost/verify.sh --strict guide.md` (ghost's edit source, the same checker the user uploads to claude.ai). Both pass. When there are new spoken lines, add `--say-out say.md` and run `verify.sh --strict` on it too.
   - Look at it in the browser pane. A `file://` page can't be screenshotted there, so copy it to a scratch folder, serve that on `127.0.0.1` with `python -m http.server <port> --bind 127.0.0.1` in the background, and open the localhost URL. Check desktop and 375 px width (no sideways page scroll). Run `document.documentElement.style.scrollBehavior='auto'` before `scrollIntoView`, so screenshots land where you aimed. Stop the server after.

8. **Deliver.** Save where the user says; otherwise `~/Downloads/<TOPIC>-SCRIPT.html` in capitals like `VIDEO-SCRIPT.html`. Pick a new name when that file exists, so an earlier script is never overwritten. Send it with SendUserFile, and name in the reply what you couldn't verify (a UI path, a deck you couldn't open, a teammate's plan).

## Spoken lines

New lines are written for the ear, so they sound like the speaker talking to one person:

- Contractions, one idea per sentence, mostly 8 to 20 words (shorter than written prose, so this beats any longer default in ghost's voice notes), joined with and, so, but, because.
- Numbers the way people say them ("about a third of a cent"), with the exact figure on screen.
- Point at what's on screen as it's named ("this row", "on the left"). The slide shows the words, so the speaker never reads it out.
- Handover lines name the next speaker.
- Time them at about 150 words a minute, plus a few seconds for each window switch or handover.
- Read each one out loud in your head at speaking pace. Rewrite any line you'd stumble on.

## Done when

1. Every section is a run of single-action steps (a prep checklist counts as one step), and Before and After both exist.
2. The template's `<style>` block is unchanged, so spacing, sizes and colours hold (`check_page.py` checks it).
3. `check_page.py` passes.
4. The page matches how it's recorded (live or alone), every section has a time pill, every handover has its cue block, and long pages have jump links.
5. The page uses the template's light palette only.
6. Every Do names where and how to get there, every command you could run has its real output, and every risk has a fallback.
7. `verify.sh --strict` passes on the guidance text.
8. Every new spoken line passed the read-aloud test.
