/* App shell: topic tabs, Review / Quiz sub-tabs, flashcards, progress, countdown, deep links.
   Reads DATA.meta.key (storage prefix) and DATA.meta.exam ({when: ISO string|null, label: string}). */
(function () {
  const PKEY = DATA.meta.key + '-progress-v1';
  const FKEY = DATA.meta.key + '-cards-v1';
  const SKEY = DATA.meta.key + '-scores-v1';
  const tabs = [...document.querySelectorAll('.tab[data-tab]')];
  const panels = [...document.querySelectorAll('.panel[data-panel]')];
  const tabbar = document.querySelector('.tabs');
  // The sticky quiz bar and anchor jumps sit under the top bar, whose height changes with width (wrapping brand, phone padding).
  const topbar = document.querySelector('.topbar');
  const setTopbarH = () => document.documentElement.style.setProperty('--topbar-h', Math.round(topbar.getBoundingClientRect().height) + 'px');
  setTopbarH();
  if ('ResizeObserver' in window) new ResizeObserver(setTopbarH).observe(topbar);
  const prog = () => { try { return JSON.parse(localStorage.getItem(PKEY)) || {}; } catch (e) { return {}; } };
  const saveProg = o => { try { localStorage.setItem(PKEY, JSON.stringify(o)); } catch (e) {} };
  const cards = () => { try { return JSON.parse(localStorage.getItem(FKEY)) || {}; } catch (e) { return {}; } };
  const saveCards = o => { try { localStorage.setItem(FKEY, JSON.stringify(o)); } catch (e) {} };

  function showTab(id, sub, push) {
    tabs.forEach(t => t.setAttribute('aria-selected', t.dataset.tab === id ? 'true' : 'false'));
    panels.forEach(p => { p.hidden = p.dataset.panel !== id; });
    const panel = panels.find(p => p.dataset.panel === id);
    if (!panel) return;
    const t = tabs.find(t => t.dataset.tab === id);
    if (t && tabbar) { const r = t.getBoundingClientRect(), b = tabbar.getBoundingClientRect(); if (r.left < b.left || r.right > b.right) t.scrollIntoView({inline: 'center', block: 'nearest'}); }
    if (sub) showSub(panel, sub);
    if (push !== false) { try { history.replaceState(null, '', '#' + id + (sub && sub !== 'review' ? '_' + sub : '')); } catch (e) {} }
    panel.querySelectorAll('.vis[data-vis]:not(.vis-ready)').forEach(el => { if (window.VIS) window.VIS.mount(el); });
    const p = prog(); p.lastTab = id; saveProg(p);
    window.scrollTo(0, 0);
  }
  function showSub(panel, sub) {
    panel.querySelectorAll('.subtab').forEach(b => b.setAttribute('aria-selected', b.dataset.sub === sub ? 'true' : 'false'));
    panel.querySelectorAll('.subpanel').forEach(sp => { sp.hidden = sp.dataset.sub !== sub; });
    if (sub === 'quiz' && window.renderTopic) renderTopic(panel.dataset.panel);
  }
  tabs.forEach(t => t.addEventListener('click', () => showTab(t.dataset.tab, 'review')));
  document.querySelectorAll('.subtab').forEach(b => b.addEventListener('click', () => {
    const panel = b.closest('.panel');
    showSub(panel, b.dataset.sub);
    try { history.replaceState(null, '', '#' + panel.dataset.panel + (b.dataset.sub !== 'review' ? '_' + b.dataset.sub : '')); } catch (e) {}
  }));
  document.querySelectorAll('[data-goto]').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    const [id, sub] = a.dataset.goto.split('/');
    showTab(id, sub || 'review');
  }));

  /* "In the reviewer: Part 6, Rotating" -> open that tab's Review sub-tab and scroll to the heading.
     The prefix list comes from each topic's `parts`, longest first so "Part 1" never swallows "Part 10". */
  const PART2TAB = {};
  DATA.topics.forEach(t => { (t.parts || []).forEach(p => { PART2TAB[p] = t.id; }); });
  const rxEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const REF_RX = new RegExp('^(' + Object.keys(PART2TAB).sort((a, b) => b.length - a.length).map(rxEsc).join('|') + ')[,.]\\s*(.*)$');
  function goRef(ref) {
    const m = REF_RX.exec(ref) || [null, ref, ''];
    const tab = PART2TAB[m[1]] || PART2TAB[ref] || 'home';
    const want = (m[2] || '').trim().toLowerCase();
    showTab(tab, 'review');
    const panel = panels.find(p => p.dataset.panel === tab);
    if (!panel) return;
    const heads = [...panel.querySelectorAll('.subpanel[data-sub="review"] h2, .subpanel[data-sub="review"] h3')];
    let target = null;
    if (want) {
      target = heads.find(h => h.textContent.trim().toLowerCase().startsWith(want)) ||
               heads.find(h => h.textContent.trim().toLowerCase().includes(want.split(' (')[0]));
    }
    (target || panel).scrollIntoView({block: 'start', behavior: 'smooth'});
    if (target) { target.classList.add('flash'); setTimeout(() => target.classList.remove('flash'), 1600); }
  }

  /* ---- flashcards: every "Quiz-ready answers" row becomes a card ---- */
  function buildDecks() {
    document.querySelectorAll('.qa-deck').forEach(deck => {
      const id = deck.dataset.deck;
      const rows = JSON.parse(deck.querySelector('script[type="application/json"]').textContent);
      const state = cards();
      let i = 0, flipped = false, order = rows.map((_, k) => k);
      const box = deck.querySelector('.fc-box');
      const known = () => order.filter(k => (state[id + ':' + k] || 0) >= 1).length;
      function render() {
        if (!order.length) { box.innerHTML = '<p class="dim">No cards.</p>'; return; }
        const k = order[i % order.length];
        const st = state[id + ':' + k] || 0;
        box.innerHTML = `
          <div class="fc ${flipped ? 'flipped' : ''}" tabindex="0" role="button" aria-label="Flashcard. Click to flip.">
            <div class="fc-side fc-front"><p class="fc-label">If the exam asks</p><div class="fc-q">${rows[k][0]}</div><p class="fc-tip">Say the answer out loud, then flip.</p></div>
            <div class="fc-side fc-back"><p class="fc-label">Write</p><div class="fc-a">${rows[k][1]}</div></div>
          </div>
          <div class="fc-ctl">
            <span class="fc-n">Card ${i % order.length + 1} of ${order.length} · ${known()} known${st >= 1 ? ' · you know this one' : ''}</span>
            <div class="actions">
              <button class="btn" data-fc="again">Again</button>
              <button class="btn primary" data-fc="got">Got it</button>
              <button class="btn" data-fc="skip">Skip</button>
            </div>
          </div>`;
        const card = box.querySelector('.fc');
        const flip = () => { flipped = !flipped; card.classList.toggle('flipped', flipped); };
        card.addEventListener('click', flip);
        card.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } });
        box.querySelectorAll('[data-fc]').forEach(b => b.addEventListener('click', () => {
          const key = id + ':' + k;
          if (b.dataset.fc === 'got') state[key] = (state[key] || 0) + 1;
          if (b.dataset.fc === 'again') { state[key] = 0; order.push(k); }   // comes back later in this round
          saveCards(state); flipped = false; i++; render(); window.APP.progressChanged();
        }));
      }
      deck.querySelector('[data-fc-mode="cards"]').addEventListener('click', () => { deck.classList.remove('as-table'); });
      deck.querySelector('[data-fc-mode="table"]').addEventListener('click', () => { deck.classList.add('as-table'); });
      deck.querySelector('[data-fc-mode="reset"]').addEventListener('click', () => { order.forEach(k => { delete state[id + ':' + k]; }); saveCards(state); order = rows.map((_, k) => k); i = 0; flipped = false; render(); window.APP.progressChanged(); });
      deck.querySelector('[data-fc-mode="shuffle"]').addEventListener('click', () => { order = order.slice().sort(() => Math.random() - 0.5); i = 0; flipped = false; render(); });
      render();
    });
  }

  /* ---- progress on the Home tab ---- */
  function progressChanged() {
    const scores = (function () { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { return {}; } })();
    const st = cards(), p = prog();
    document.querySelectorAll('[data-progress]').forEach(row => {
      const id = row.dataset.progress;
      const sc = scores[id];
      const q = row.querySelector('.pg-quiz');
      if (q) q.innerHTML = sc ? `<b>${sc.best}%</b> best<span class="dim"> · ${sc.tries || 1} ${sc.tries === 1 ? 'try' : 'tries'}</span>` : '<span class="dim">not taken</span>';
      const deck = document.querySelector(`.qa-deck[data-deck="${id}"]`);
      const f = row.querySelector('.pg-cards');
      if (deck && f) {
        const n = JSON.parse(deck.querySelector('script[type="application/json"]').textContent).length;
        let k = 0; for (let j = 0; j < n; j++) if ((st[id + ':' + j] || 0) >= 1) k++;
        f.innerHTML = `${k} / ${n} <span class="dim">cards known</span>`;
      }
      const cb = row.querySelector('input[type=checkbox]');
      if (cb) { cb.checked = !!(p.read || {})[id]; }
    });
    document.querySelectorAll('[data-plan]').forEach(cb => { cb.checked = !!(p.plan || {})[cb.dataset.plan]; });
  }
  document.querySelectorAll('[data-progress] input[type=checkbox]').forEach(cb => cb.addEventListener('change', () => {
    const p = prog(); p.read = p.read || {}; p.read[cb.closest('[data-progress]').dataset.progress] = cb.checked; saveProg(p);
  }));
  document.querySelectorAll('[data-plan]').forEach(cb => cb.addEventListener('change', () => {
    const p = prog(); p.plan = p.plan || {}; p.plan[cb.dataset.plan] = cb.checked; saveProg(p);
  }));
  /* Two-click reset: confirm() is inert inside the artifact viewer, so the button arms itself for 4 seconds instead. */
  const resetAll = document.getElementById('reset-all');
  if (resetAll) {
    let armed = null;
    resetAll.addEventListener('click', () => {
      if (!armed) { armed = setTimeout(() => { armed = null; resetAll.textContent = 'Clear all progress on this device'; }, 4000); resetAll.textContent = 'Click again to clear everything'; return; }
      clearTimeout(armed); armed = null;
      try { localStorage.removeItem(PKEY); localStorage.removeItem(FKEY); localStorage.removeItem(SKEY); } catch (e) {}
      location.reload();
    });
  }

  /* ---- countdown to the exam ---- */
  function countdown() {
    const el = document.getElementById('countdown');
    const ex = DATA.meta.exam || {};
    if (!el || !ex.when) { if (el) el.textContent = ''; return; }
    const exam = new Date(ex.when);
    const ms = exam - new Date();
    const lab = ex.label ? ` (${ex.label})` : '';
    if (ms <= 0) { el.textContent = ex.startedText || 'The exam has started. Good luck.'; return; }
    const h = Math.floor(ms / 36e5), d = Math.floor(h / 24), pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    el.textContent = d >= 1 ? `${pl(d, 'day')} and ${pl(h - 24 * d, 'hour')} until the exam${lab}` : `${pl(h, 'hour')} and ${pl(Math.floor(ms / 6e4) % 60, 'minute')} until the exam${lab}`;
  }

  window.APP = {showTab, goRef, progressChanged};
  buildDecks();
  progressChanged();
  countdown(); setInterval(countdown, 60000);

  /* boot, restoring a quiz in progress after a republish (window.claude.hot is the viewer's update hook) */
  function boot(data) {
    let tab = null, sub = null;
    try {
      if (data && data.v === 1 && data.S && data.S.view && data.S.view !== 'home') {
        const byId = {};
        DATA.topics.forEach(t => t.qs.forEach(q => { byId[q.id] = q; }));
        data.S.list = (data.S.list || []).map(r => {
          const fresh = byId[r.q.id];
          if (!fresh) return r;
          return (fresh.o || []).length === (r.q.o || []).length && (fresh.L || []).length === (r.q.L || []).length ? Object.assign(r, {q: fresh}) : prepare(fresh);
        });
        if (data.S.view === 'quiz') { data.S.pts[data.S.i] = null; data.S.given[data.S.i] = null; }
        S = data.S; tab = data.tab || S.tid; sub = 'quiz';
      }
    } catch (e) { S.view = 'home'; }
    if (window.renderAllStarts) renderAllStarts();
    const h = (location.hash || '').slice(1);
    const m = /^([a-z0-9]+?)(?:_(quiz|review))?$/.exec(h) || [];
    const hid = m[1], hsub = m[2];
    const first = tab && panels.some(p => p.dataset.panel === tab) ? tab : panels.some(p => p.dataset.panel === hid) ? hid : (prog().lastTab && panels.some(p => p.dataset.panel === prog().lastTab) ? prog().lastTab : 'home');
    showTab(first, sub || hsub || 'review', false);
  }
  try { window.claude?.hot?.snapshot?.(() => ({v: 1, S, tab: (document.querySelector('.tab[aria-selected="true"]') || {dataset: {}}).dataset.tab})); } catch (e) {}
  if (window.claude?.hot?.ready) window.claude.hot.ready(boot); else boot(window.claude?.hot?.data ?? {});
})();
