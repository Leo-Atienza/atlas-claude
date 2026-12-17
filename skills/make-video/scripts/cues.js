// cues.js — word-level animation cues for make-video study compositions.
// Adapted from DixitRam/codebase-explainer-video styles/cues.js (MIT, see NOTICE.md).
//
// Load after GSAP and after voice.mjs's study-data.js (which defines STUDY_WORDS / STUDY_TIMING):
//   <script src="voice/study-data.js"></script><script src="cues.js"></script>
//   const tl = gsap.timeline({ paused: true });
//   const { cue, line, captions } = StudyCues(tl);
//   tl.from('#box', { opacity: 0, duration: 0.4 }, cue(2, 'incident'));  // lands ON line 2's word "incident"
//   captions(document.querySelector('#cap'));
//   window.__timelines['main'] = tl;                                      // register after the build
//
// cue(line, word, nth = 1) → that word's start minus a 0.2 s lead, so a move settles on the word.
// cue(line, k) with a number → the k-th word of the line. line(i) → the line's start.
(function () {
  const LEAD = 0.2;
  const strip = (s) => s.replace(/[.,!?;:"'“”‘’()]/g, '');
  window.StudyCues = function (tl, words = window.STUDY_WORDS || [], timing = window.STUDY_TIMING || {}) {
    function cue(li, key, nth = 1) {
      const ws = words.filter((w) => w.line === li);
      if (!ws.length) throw new Error(`StudyCues: no words for line ${li} (was voice.mjs run without --no-words?)`);
      if (typeof key === 'number') {
        if (!ws[key]) throw new Error(`StudyCues: line ${li} has ${ws.length} words, no index ${key}`);
        return Math.max(0, ws[key].start - LEAD);
      }
      for (const exact of [true, false]) {
        let n = 0;
        for (const w of ws) {
          const hit = exact ? strip(w.text) === key : strip(w.text).toLowerCase() === key.toLowerCase();
          if (hit && ++n === nth) return Math.max(0, w.start - LEAD);
        }
      }
      throw new Error(`StudyCues: no word "${key}" #${nth} in line ${li}`);
    }

    function line(i) {
      if (!timing.starts || timing.starts[i] == null) throw new Error(`StudyCues: no start for line ${i}`);
      return timing.starts[i];
    }

    // Word-highlight captions: groups of ~7 words that never cross a line.
    // Style .cap-group and .cap-word; each word animates the CSS variable --on from 0 to 1.
    function captions(el, per = 7) {
      const lines = [...new Set(words.map((w) => w.line))];
      for (const li of lines) {
        const ws = words.filter((w) => w.line === li);
        for (let a = 0; a < ws.length; a += per) {
          const grp = ws.slice(a, a + per);
          const g = document.createElement('div');
          g.className = 'cap-group';
          grp.forEach((w) => {
            const s = document.createElement('span');
            s.className = 'cap-word';
            s.textContent = w.text;
            g.append(s, ' ');
            tl.fromTo(s, { '--on': 0 }, { '--on': 1, duration: 0.08, ease: 'none' }, w.start);
          });
          el.appendChild(g);
          const next = ws[a + per] ?? words.find((w) => w.line > li);
          tl.fromTo(g, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.12 }, grp[0].start);
          const out = next ? next.start - 0.05 : grp.at(-1).end + 0.4;
          tl.to(g, { autoAlpha: 0, duration: 0.1 }, Math.min(out, (timing.end ?? 1e9) - 0.1));
        }
      }
    }

    return { cue, line, captions, LEAD };
  };
})();
