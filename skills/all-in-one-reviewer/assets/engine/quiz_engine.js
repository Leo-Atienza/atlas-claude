/* Quiz engine. Runs inside each topic tab. One quiz runs at a time (state S); each topic panel shows either its
   start screen, the running quiz, or the results.

   Reads DATA (set by build.py):
     DATA.meta.key          storage prefix; scores live in `${key}-scores-v1`
     DATA.meta.strip        prefixes dropped when grading fill-ins (e.g. ["cv2.", "np."])
     DATA.meta.mock         {shape: [[type, n], ...], matchTopic: id|null, note: string}
     DATA.topics[]          {id, title, parts, qs, fnrows?, fnq?, fnwhy?, fnref?, mock?}
   Question shapes are documented in references/question-formats.md. Grading is all-or-nothing for mcq/tf/multi,
   normalized match for fill, per-pair for match, per-item regex for list2, and a self-ticked checklist for explain. */
const KEY = DATA.meta.key + '-scores-v1';
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const TYPE = {mcq: 'Multiple choice', tf: 'True or false', multi: 'Select all that apply', fill: 'Fill in the blank',
  match: 'Matching', list2: 'List two', explain: 'Essay (explain)'};
const STRIP = (DATA.meta.strip || []).map(s => new RegExp('^' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
let S = {view: 'home', tid: null, list: [], i: 0, pts: [], given: [], saved: false, last: {}};

function range(n) { return Array.from({length: n}, (_, i) => i); }
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
function store(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }
function topic(id) { return DATA.topics.find(t => t.id === id); }
function isMock(t) { return !!(t && t.mock); }
function mockN() { return (DATA.meta.mock.shape || []).reduce((s, x) => s + x[1], 0); }
function count(t) { return isMock(t) ? mockN() : t.qs.length + (t.fnrows ? Math.floor(t.fnrows.length / 5) : 0); }
function fmt(x) { return (Math.round(x * 100) / 100).toString(); }
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c])); }
function qbox(tid) { return document.getElementById('quiz-' + tid); }

function norm(s) {
  s = String(s).toLowerCase().replace(/×/g, 'x');
  s = s.replace(/[()\[\]{}'"`]/g, '');
  s = s.replace(/[\s,]+/g, ',').replace(/^,+|,+$/g, '');
  s = s.replace(/\.$/, '');
  STRIP.forEach(rx => { s = s.replace(rx, ''); });
  return s;
}
function fillOK(v, acc) {
  const a = norm(v), num = /^-?\d+(\.\d+)?$/;
  return acc.some(x => { const b = norm(x); return a === b || (num.test(a) && num.test(b) && parseFloat(a) === parseFloat(b)); });
}
function l2item(v, items) {
  if (!v.trim()) return -1;
  for (let k = 0; k < items.length; k++) if (new RegExp(items[k][1], 'i').test(v)) return k;
  return -1;
}

/* ---- building the question list for a topic ---- */
function fnRounds(t, nRounds) {
  const rows = shuffle(t.fnrows), out = [];
  for (let k = 0; k + 5 <= rows.length && out.length < nRounds; k += 5) {
    const ch = rows.slice(k, k + 5);
    out.push({id: t.id + '-r' + (k / 5 + 1), t: 'match', q: t.fnq || 'Match each item on the left with its description.', fig: '',
      why: t.fnwhy || 'Learn the description column of the table.', ref: t.fnref || (t.parts[0] + ', ' + t.title), L: ch.map(r => r[0]), R: ch.map(r => r[1])});
  }
  return out;
}
function questionsFor(t) {
  if (isMock(t)) return mockPaper();
  const qs = t.qs.slice();
  if (t.fnrows) qs.push(...fnRounds(t, Math.floor(t.fnrows.length / 5)));
  return qs;
}
/* The mock paper: the real exam's shape (DATA.meta.mock.shape), drawn from every primary topic (derived tabs such as
   Essays or Cram reuse questions and are skipped so nothing is drawn twice), spread across topics, in a fixed order. */
function mockPaper() {
  const pool = {};
  DATA.topics.filter(t => t.qs.length && !isMock(t) && !t.derived).forEach(t => t.qs.forEach(q => { (pool[q.t] = pool[q.t] || []).push(q); }));
  const pick = (type, n) => {
    const by = {};
    (pool[type] || []).forEach(q => { const p = q.id.split('-')[0]; (by[p] = by[p] || []).push(q); });
    const parts = shuffle(Object.keys(by)), out = [], used = new Set();
    let guard = 0;
    while (out.length < n && guard++ < 500) {
      let any = false;
      for (const p of parts) {
        if (out.length >= n) break;
        const cands = by[p].filter(q => !used.has(q.id));
        if (!cands.length) continue;
        const q = cands[Math.floor(Math.random() * cands.length)];
        used.add(q.id); out.push(q); any = true;
      }
      if (!any) break;
    }
    return out;
  };
  const mt = DATA.meta.mock.matchTopic ? topic(DATA.meta.mock.matchTopic) : null;
  const paper = [];
  (DATA.meta.mock.shape || []).forEach(([type, n]) => {
    if (type === 'match' && mt && mt.fnrows) paper.push(...fnRounds(mt, n));
    else paper.push(...pick(type, n));
  });
  return paper;
}
function prepare(q) {
  const r = {q};
  if (q.t === 'mcq' || q.t === 'multi') { const n = q.o.length, lock = q.lock || 0; r.perm = shuffle(range(n - lock)).concat(range(n).slice(n - lock)); }
  if (q.t === 'tf') r.perm = [0, 1];
  if (q.t === 'match') { r.lperm = shuffle(range(q.L.length)); r.rperm = shuffle(range(q.R.length)); }
  return r;
}
function start(tid) {
  const t = topic(tid);
  const qs = questionsFor(t);
  if (!qs.length) return;
  const prev = S.last[tid];
  let order, tries = 0;
  if (isMock(t)) order = qs;           // the mock keeps its section order
  else do { order = shuffle(qs); tries++; } while (qs.length > 1 && prev && order.map(q => q.id).join() === prev && tries < 20);
  S.last[tid] = order.map(q => q.id).join();
  Object.assign(S, {view: 'quiz', tid, list: order.map(prepare), i: 0, pts: order.map(() => null), given: order.map(() => null), saved: false});
  renderTopic(tid);
  const box = qbox(tid); if (box) box.scrollIntoView({block: 'start'});
}

/* ---- per-topic render ---- */
function renderTopic(tid) {
  const box = qbox(tid);
  if (!box) return;
  if (S.tid === tid && S.view === 'quiz') renderQuiz(box);
  else if (S.tid === tid && S.view === 'done') renderDone(box);
  else renderStart(box, tid);
}
function renderAllStarts() { DATA.topics.forEach(t => { if (!(S.tid === t.id && S.view !== 'home')) renderTopic(t.id); }); }

function formatsLine(t) {
  if (isMock(t)) {
    if (DATA.meta.mock.note) return DATA.meta.mock.note;
    return `${mockN()} questions in the real exam order: ` + (DATA.meta.mock.shape || []).map(([k, n]) => `${n} ${TYPE[k].toLowerCase()}`).join(', ') + '. A new paper every time.';
  }
  const c = {};
  questionsFor(t).forEach(q => { c[q.t] = (c[q.t] || 0) + 1; });
  return Object.keys(TYPE).filter(k => c[k]).map(k => `${c[k]} ${TYPE[k].toLowerCase()}`).join(' · ');
}
function renderStart(box, tid) {
  const t = topic(tid), b = load()[tid];
  const n = count(t);
  const sc = b ? `<p class="qscore">Last: <b>${b.last}%</b> · best ${b.best}%</p>` : '<p class="qscore">Not started yet.</p>';
  const busy = S.view !== 'home' && S.tid && S.tid !== tid ? `<p class="hint">A quiz is running in <b>${esc(topic(S.tid).title)}</b>. Starting here ends it.</p>` : '';
  box.innerHTML = `<div class="qstart">
    <p class="chip">Quiz · ${n} questions</p>
    <p class="qformats">${formatsLine(t)}</p>
    ${sc}${busy}
    <div class="actions"><button class="btn primary" data-start="${tid}">${b ? 'Retake in a new order' : 'Start the quiz'}</button></div>
    <p class="dim">Each retake shuffles the questions and the answer order. Answer first, then check: guessing before you look is what makes it stick.</p>
  </div>`;
  box.querySelector('[data-start]').addEventListener('click', () => start(tid));
}

function answerUI(r) {
  const q = r.q;
  if (q.t === 'mcq' || q.t === 'tf' || q.t === 'multi') {
    const type = q.t === 'multi' ? 'checkbox' : 'radio';
    return `<div class="opts" role="${type === 'radio' ? 'radiogroup' : 'group'}">${r.perm.map(k =>
      `<label class="opt" data-k="${k}"><input type="${type}" name="opt" value="${k}"><span>${q.o[k]}</span></label>`).join('')}</div>`;
  }
  if (q.t === 'fill') return `<input class="txt" id="fill" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Your answer" placeholder="Type your answer">`;
  if (q.t === 'list2') return `<div class="l2">${[0, 1].map(j =>
    `<div><div class="l2row"><b>${j + 1}.</b><input class="txt" id="l2-${j}" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Answer ${j + 1}"></div><div class="l2res" id="l2r-${j}"></div></div>`).join('')}</div>`;
  if (q.t === 'match') {
    const bank = r.rperm.map((ri, p) => `<p><b>${ROMAN[p]}.</b> ${q.R[ri]}</p>`).join('');
    const rows = r.lperm.map((li, p) => `<div class="mrow" id="mrow-${p}"><span class="ml"><b>${LETTERS[p]}.</b> ${q.L[li]}</span>` +
      `<select id="m-${p}" aria-label="Match for ${LETTERS[p]}"><option value="">Pick</option>${r.rperm.map((ri, p2) => `<option value="${ri}">${ROMAN[p2]}</option>`).join('')}</select>` +
      `<span class="mnote" id="mn-${p}" hidden></span></div>`).join('');
    return `<div class="mbank">${bank}</div><div class="mrows">${rows}</div>`;
  }
  if (q.t === 'explain') return `<textarea class="txt" id="exp" aria-label="Your answer" placeholder="Write your answer here first (the exam wants a detailed explanation), then compare it with the model answer."></textarea><div id="model"></div>`;
  return '';
}

function renderQuiz(box) {
  const t = topic(S.tid), r = S.list[S.i], q = r.q, n = S.list.length;
  const score = S.pts.reduce((s, p) => s + (p || 0), 0);
  box.innerHTML = `
    <div class="bar"><button class="link" id="quit">Quit</button><span class="bt">${esc(t.title)}</span>
      <span class="bs">Question ${S.i + 1} of ${n} · ${fmt(score)} pts</span></div>
    <div class="prog" aria-hidden="true"><span style="width:${(100 * S.i / n).toFixed(1)}%"></span></div>
    <article class="card" id="card">
      <p class="chip">${TYPE[q.t]}</p>
      <div class="qtext">${q.q}</div>
      ${q.fig || ''}
      <div id="ans">${answerUI(r)}</div>
      <p class="hint" id="hint" hidden></p>
      <div class="fb" id="fb" hidden></div>
      <div class="actions" id="actions">
        <button class="btn primary" id="check">${q.t === 'explain' ? 'Show model answer' : 'Check'}</button>
      </div>
    </article>`;
  box.querySelector('#quit').addEventListener('click', () => { S.view = 'home'; S.tid = null; renderTopic(t.id); });
  box.querySelector('#check').addEventListener('click', () => check(false));
  box.querySelectorAll('#ans input.txt').forEach(el => el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); check(false); } }));
}

function need(msg) {
  const box = qbox(S.tid), h = box.querySelector('#hint');
  h.hidden = false;
  h.innerHTML = esc(msg || 'Pick an answer first, or show the answer.') + ' <button class="mini" id="giveup">Show answer</button>';
  box.querySelector('#giveup').addEventListener('click', () => check(true));
}

function markOpts(r, picked) {
  const q = r.q, right = q.t === 'multi' ? q.a : [q.a], box = qbox(S.tid);
  box.querySelectorAll('.opt').forEach(el => {
    const k = +el.dataset.k, isR = right.includes(k), isP = picked.includes(k);
    let tag = '';
    if (isR && isP) { el.classList.add('right'); tag = q.t === 'multi' ? 'Right pick' : 'Your answer: right'; }
    else if (isR) { el.classList.add(q.t === 'multi' ? 'missed' : 'right'); tag = q.t === 'multi' ? 'Missed: this one is true' : 'Answer'; }
    else if (isP) { el.classList.add('wrong'); tag = 'Your pick'; }
    if (tag) el.querySelector('span').insertAdjacentHTML('beforeend', `<span class="tag">${tag}</span>`);
  });
}

function check(giveUp) {
  const r = S.list[S.i], q = r.q, box = qbox(S.tid);
  if (S.pts[S.i] !== null) return;
  let pts = 0, given = '', ans = '';
  if (q.t === 'mcq' || q.t === 'tf') {
    const sel = box.querySelector('input[name=opt]:checked');
    if (!sel && !giveUp) return need();
    const k = sel ? +sel.value : -1;
    pts = k === q.a ? 1 : 0;
    given = k >= 0 ? q.o[k] : '(no answer)';
    markOpts(r, [k]);
  } else if (q.t === 'multi') {
    const ks = [...box.querySelectorAll('input[name=opt]:checked')].map(e => +e.value);
    if (!ks.length && !giveUp) return need();
    pts = ks.length === q.a.length && ks.every(k => q.a.includes(k)) ? 1 : 0;
    given = ks.length ? ks.map(k => q.o[k]).join('; ') : '(no answer)';
    markOpts(r, ks);
  } else if (q.t === 'fill') {
    const v = box.querySelector('#fill').value;
    if (!v.trim() && !giveUp) return need('Type an answer first, or show the answer.');
    pts = fillOK(v, q.acc) ? 1 : 0;
    given = v.trim() ? esc(v) : '(no answer)';
    ans = `Answer: <strong>${q.show}</strong>`;
  } else if (q.t === 'match') {
    const vals = r.lperm.map((li, p) => box.querySelector('#m-' + p).value);
    if (vals.every(v => v === '') && !giveUp) return need('Pick a match for each row first, or show the answer.');
    let good = 0;
    r.lperm.forEach((li, p) => {
      const ok = vals[p] !== '' && +vals[p] === li;
      if (ok) good++;
      const note = box.querySelector('#mn-' + p);
      note.hidden = false;
      const rp = r.rperm.indexOf(li);
      note.className = 'mnote ' + (ok ? 'ok' : 'bad');
      note.innerHTML = ok ? 'Right' : `Answer: ${ROMAN[rp]}. ${q.R[li]}`;
    });
    pts = good / q.L.length;
    given = `${good} of ${q.L.length} pairs right`;
  } else if (q.t === 'list2') {
    const vs = [0, 1].map(j => box.querySelector('#l2-' + j).value);
    if (vs.every(v => !v.trim()) && !giveUp) return need('Type two answers first, or show the answer.');
    const hit = vs.map(v => l2item(v, q.items));
    const seen = new Set();
    hit.forEach((k, j) => {
      const res = box.querySelector('#l2r-' + j);
      if (k >= 0 && !seen.has(k)) { seen.add(k); res.className = 'l2res ok'; res.innerHTML = 'Counts: ' + q.items[k][0]; }
      else if (k >= 0) { res.className = 'l2res bad'; res.innerHTML = 'Same point as answer 1'; }
      else if (vs[j].trim()) {
        res.className = 'l2res bad';
        res.innerHTML = 'Not recognized <button class="mini" data-j="' + j + '">Count it</button>';
      } else { res.className = 'l2res bad'; res.textContent = 'Blank'; }
    });
    pts = Math.min(seen.size, 2) / 2;
    given = vs.map(v => v.trim() ? esc(v) : '(blank)').join('; ');
    ans = 'Accepted answers (any two): ' + q.items.map(it => it[0]).join(', ');
  } else if (q.t === 'explain') {
    return showModel(r);
  }
  finishQ(pts, given, ans);
}

function showModel(r) {
  const q = r.q, box = qbox(S.tid);
  box.querySelector('#exp').readOnly = true;
  box.querySelector('#model').innerHTML = `<h3>Model answer</h3><div class="model">${q.model.map(p => `<p>${p}</p>`).join('')}</div>` +
    `<p><strong>Points to hit.</strong> Tick the ones your answer covers:</p><ul class="pts">${q.pts.map((p, k) =>
      `<li><label><input type="checkbox" id="pt-${k}"><span>${p}</span></label></li>`).join('')}</ul>`;
  const act = box.querySelector('#actions');
  act.innerHTML = '<button class="btn primary" id="scoreit">Score it</button>';
  box.querySelector('#scoreit').addEventListener('click', () => {
    const got = q.pts.filter((p, k) => box.querySelector('#pt-' + k).checked).length;
    box.querySelectorAll('.pts input').forEach(el => el.disabled = true);
    finishQ(got / q.pts.length, `${got} of ${q.pts.length} points`, '');
  });
  box.querySelector('#hint').hidden = true;
}

function refLink(q) {
  if (!q.ref) return '';
  return `<p class="ref">In the reviewer: <button class="link reflink" data-ref="${esc(q.ref)}">${esc(q.ref)}</button></p>`;
}
function wireRefs(box) {
  box.querySelectorAll('.reflink').forEach(b => b.addEventListener('click', () => window.APP.goRef(b.dataset.ref)));
}

function finishQ(pts, given, ans) {
  const r = S.list[S.i], q = r.q, box = qbox(S.tid);
  S.pts[S.i] = pts;
  S.given[S.i] = given;
  box.querySelectorAll('#ans input, #ans select').forEach(el => { if (!el.classList.contains('mini')) el.disabled = true; });
  box.querySelector('#card').classList.add('done-q');
  box.querySelector('#hint').hidden = true;
  const fb = box.querySelector('#fb');
  fb.hidden = false;
  fb.innerHTML = verdict(pts, q) + (ans ? `<p class="ans">${ans}</p>` : '') + (q.why ? `<p class="why">${q.why}</p>` : '') + refLink(q);
  wireRefs(fb);
  box.querySelectorAll('.l2res .mini').forEach(b => b.addEventListener('click', () => {
    S.pts[S.i] = Math.min(1, S.pts[S.i] + 0.5);
    b.parentElement.className = 'l2res ok';
    b.parentElement.textContent = 'Counted as right';
    box.querySelector('#fb .verdict').outerHTML = verdict(S.pts[S.i], q);
    updateBar();
  }));
  const last = S.i === S.list.length - 1;
  const act = box.querySelector('#actions');
  act.innerHTML = `<button class="btn primary" id="next">${last ? 'See results' : 'Next question'}</button>`;
  const nx = box.querySelector('#next');
  nx.addEventListener('click', next);
  nx.focus({preventScroll: true});
  updateBar();
}

function verdict(pts, q) {
  if (q.t === 'explain') {
    const cls = pts === 1 ? 'ok' : pts > 0 ? 'part' : 'bad';
    return `<p class="verdict ${cls}">You covered ${fmt(pts * q.pts.length)} of ${q.pts.length} points.</p>`;
  }
  if (pts === 1) return '<p class="verdict ok">Right.</p>';
  if (pts > 0) return `<p class="verdict part">Partly right: ${fmt(pts)} of 1.</p>`;
  return '<p class="verdict bad">Not quite.</p>';
}

function updateBar() {
  const bs = qbox(S.tid).querySelector('.bs');
  if (!bs) return;
  const score = S.pts.reduce((s, p) => s + (p || 0), 0);
  bs.textContent = `Question ${S.i + 1} of ${S.list.length} · ${fmt(score)} pts`;
}

function next() {
  const tid = S.tid;
  if (S.i < S.list.length - 1) { S.i++; renderTopic(tid); }
  else { S.view = 'done'; renderTopic(tid); }
  const box = qbox(tid); if (box) box.scrollIntoView({block: 'start'});
}

function answerText(q) {
  if (q.t === 'mcq' || q.t === 'tf') return q.o[q.a];
  if (q.t === 'multi') return q.a.map(k => q.o[k]).join('; ');
  if (q.t === 'fill') return q.show;
  if (q.t === 'match') return q.L.map((l, i) => `${l} → ${q.R[i]}`).join('<br>');
  if (q.t === 'list2') return 'Any two of: ' + q.items.map(it => it[0]).join(', ');
  if (q.t === 'explain') return 'Points to hit: ' + q.pts.join('; ');
  return '';
}

function renderDone(box) {
  const t = topic(S.tid), n = S.list.length;
  const score = S.pts.reduce((s, p) => s + (p || 0), 0);
  const pct = Math.round(100 * score / n);
  const b = load();
  if (!S.saved) {
    const prev = b[t.id] || {};
    b[t.id] = {last: pct, best: Math.max(pct, prev.best || 0), tries: (prev.tries || 0) + 1};
    store(b);
    S.saved = true;
    if (window.APP) window.APP.progressChanged();
  }
  const best = (load()[t.id] || {best: pct}).best;
  const miss = S.list.map((r, k) => ({r, k})).filter(x => (S.pts[x.k] || 0) < 1);
  box.innerHTML = `<div class="qdone">
    <p class="chip">Results</p>
    <p class="score">${fmt(score)} / ${n}</p>
    <p>${pct}%${best > pct ? ` · your best is ${best}%` : ''}. ${miss.length ? `Review the ${miss.length} question${miss.length > 1 ? 's' : ''} below, then retake.` : 'Every question right.'}</p>
    <div class="actions"><button class="btn primary" id="again">Retake in a new order</button><button class="btn" id="home">Close</button></div>
    ${miss.length ? `<h3>Review</h3><ol class="review">${miss.map(({r, k}) => `<li><div class="rq">${r.q.q}</div>` +
      `<div class="ry">You: ${S.given[k] ?? '(no answer)'}</div><div class="ra">Answer: ${answerText(r.q)}</div>` +
      (r.q.why ? `<p class="why">${r.q.why}</p>` : '') + refLink(r.q) + `</li>`).join('')}</ol>` : ''}</div>`;
  wireRefs(box);
  box.querySelector('#again').addEventListener('click', () => start(t.id));
  box.querySelector('#home').addEventListener('click', () => { S.view = 'home'; S.tid = null; renderTopic(t.id); });
}
