# edit — clean up a raw recording

For a screen recording or talking take that already exists and needs cutting: retakes removed, pauses tightened, sound cleaned, private items hidden. It works when the viewer cannot tell it was edited.

Tooling is ffmpeg, faster-whisper and numpy, all installed. OBS Studio is a recorder and cannot edit. Nothing else needs installing.

`scripts/edit/` holds the scripts from the first job (a long raw screen recording). They are a worked example, not a general tool: copy the folder to the scratchpad, set `SRC` in `build.py` and `V` in `strip.sh`, and rewrite `CLIPS`. Run them from that folder.

## 1. Listen first

The speaker marks edits by voice ("cut", "repeat", "restart", "go back"). The cut list comes from the transcript, never from the picture alone.

1. Extract `audio16k.wav` (mono, for analysis) and `audio48k.wav` (stereo, for the mix).
2. `transcribe.py` gives word timings (`words.json`); `vad.py` gives speech intervals (`vad.json`).
3. Read the whole transcript against the script. For each scripted part, pick the last complete take. A cue word usually ends a take; the next speech starts the retake.
4. Whisper word starts drift into the silence before a word, and VAD starts late on soft word onsets. Use VAD for where speech is, a sound-level check for where it really starts, and whisper only for what was said.
5. Whisper with a disfluency prompt invents "uh" in quiet pauses, and a long-file run can drop a rare name. Settle any doubtful spot with `win_words.py <media> <t0> <t1>` on a 3-6 s window alone; cut only fillers that stand free of a word.
6. A doubtful word (usually a name): run `win_words.py` once per candidate in the prompt and compare the word's probability (0.98 for one name against 0.00 for the other on the same 6 s). That shows how it sounds, not what the speaker meant. Flag it at the top of the report and ship a backup cut that drops the clause; never pick for the speaker.

## 2. Build the cut list

`build.py` clip kinds, all in source seconds:

- `live(a, b, join)` plays the source. `v=` takes the picture from another source time while the sound stays on `a..b`.
- `hold(frame_t, a, b)` freezes one frame under live sound.
- `fast(a, b, k)` speeds up silent on-screen action.

Joins: `0` is continuous. `auto` and `gap` measure the picture change and pick a 12-frame dissolve (same page), 6 frames (still screen) or a 3-frame cut (page changed). Sound always gets an equal-power crossfade.

A missing shot works better as a picture swap under existing narration (`v=`) than as a silent insert.

## 3. Tighten every pause on the first pass

The user's rule: no awkward pauses, continuous flow. The first delivery kept 1.5 to 4 s silences and came back.

- Shorten every silence over 0.9 s. Keep 0.30 s after a word and 0.35 s before the next.
- Still screen during the silence: cut it. Motion up to 4 s: speed it up without a badge. Longer motion: cut it.
- Before each cut point, walk to a quiet moment (under about -49 dB on a quiet mic) so a soft word edge is not clipped.
- Run `audit.py` before rendering. It lists every removed stretch that holds sound or words. It only sees holes inside one clip, so check the gaps between hand-made clips with `build.level(a, b).max()`.

## 4. Clean the sound

A laptop mic can record very quiet (about -42 LUFS, noise only 15 dB under speech). Raising the level alone raises the hiss.

The chain in `finish.py`, in this order: gain, 80 Hz high-pass, noise reduction with a profile learned from 3 s of room noise (`asendcmd` driving `afftdn sn start/stop`), soft gate, gentle compressor, trim to -14 LUFS, limiter at -2 dB.

`afftdn` without a sampled profile removed under 3 dB of hiss. A compressor set before the gain never engages.

## 5. Hide what should not be seen

Cover with a held frame, keeping the live sound:

- the browser address-bar history dropdown,
- the Windows file picker,
- any other window that shows personal files or accounts.

Tell the user what stays visible (an email, an account id) and offer a blur. Do not decide for them.

Slide talks (deck in a browser, webcam in a corner) need more:

- **Mouse pointer and hover boxes.** Deck viewers draw a box round whatever the pointer is over. Do not chase the pointer frame by frame: hold each static slide on one clean frame and keep the webcam live, or copy the whole frame from a clean frame except the live regions. A narrow pointer search box missed the pointer's exit path off the slide.
- **Finding the clean frame.** The per-pixel median over the slide's frames is the bare slide only when the pointer moves. A pointer parked for most of the take stays in the median, so look at the chosen frame. To tell a hover box from the design's border, track that border's colour over time on one row.
- **Viewer badges.** After a slide change the viewer can overlay UI for about a second ("Page 7 of 10"). The clean-frame copy removes it.
- **Raw frames piped into ffmpeg** carry no colour tags. Add `setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709` before tagging the output, or the whole frame shifts (orange luma 125 became 120).
- Scan every speaker's footage for pointers, not only the one where you first saw it.

## 6. Review the export, not the plan

Tightening makes new problems: a tab flick or page reload that took two seconds in the source becomes a sub-second flash.

1. Scene scan: `select='gt(scene,0.08)'` on the browser area; list any two changes under 1.6 s apart. Each one is narrated and kept, or covered with a held frame of the settled page.
2. Look at every join with `outstrip.py` (exact frames from the export). `fps=N` after an input `-ss` skips the first frames, so contact sheets made that way sit about half a second off.
3. `verify.py` on the final sound: pauses over 1.0 s, cue words left in, each retaken line counted once.
4. `raea check`. On a screen recording, "frozen" means a still screen under narration and is a false positive when no pause is over about 1.2 s. For a "sound stops" finding, map the time back through `out/edl.json` and confirm it is a word ending inside one clip.
5. Repeat 1 to 4 after every re-render. Three passes is normal.
6. Slide talks: `motion_scan.py <export> 10` lists every change on the slide area (half size, webcam masked; set `CAM` per job). Only slide changes, joins and planned effects should show. It cannot see a parked pointer, so pair it with full-size stills, and word the report to what the checks covered ("scanned every 0.1 s, every slide looked at in stills"), never "every frame is clean".
7. Contact sheets: limit the input with `trim=end_frame=N` inside the filter and write with `-frames:v 1 -update 1`. `-frames:v N` on a tile errors with "Cannot write more than one file".

## 7. Deliver

One final encode from lossless pieces (crf 17, preset slow, source size and frame rate, AAC 192k, `+faststart`), short fade in and out. Then SKILL.md § 4 from "Deliver".

The report lists: length, every held frame and why, every swapped or sped-up picture, lines dropped, what stays visible, and that nobody has listened to it. Claude cannot hear the result, so the user watches it once with sound before uploading.

On an overnight run in safe mode, `git add` is denied (approval prompts become denials). Write any repo log rows in a worktree, point to it in the report, and commit when the user is back.

## 8. Several speakers in one video

These rules are for a video with several speakers recorded apart.

- **One look for everyone.** Crop each speaker's slide and webcam, then place them the same way on one plate: the slide in a card, the webcam box the same height in the same corner. The viewer should see one talk, not three recordings.
- **Sound per speaker, then one master.** Each speaker gets their own chain (rooms and mics differ: one needed noise reduction, one a quiet room-tone bed under a digital gate). Level each block to -14 LUFS, then one gain and one limiter on the joined mix.
- **Joins.** 4-frame dissolves inside a speaker's cut list, 12-frame dissolves with about 0.5 s of quiet between speakers, equal-power sound crossfades of the same length so sound and picture stay in step.
- **Keep the frame rate of the fastest source** (60 fps here); lower-rate speakers are converted once, at the block step.
- **Export each speaker's part on its own too**, join-ready, so the group can re-assemble without re-editing.
- **Group decisions stay the group's.** Playback speed, dropped lines and a teammate's wording are flagged in the report, not settled by the editor. Check the length against the limit for each option.
- **Teammates' clips** may live on share-only branches: read them with `git archive <ref> video/ | tar -x -C <dir>`, never merge or check out.
- **Check every block against its source transcript** and explain every diff (planned cut, speech-to-text spelling, overlap at a join) before calling the words right.
