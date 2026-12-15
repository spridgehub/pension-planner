/* Always-visible top Market Brief & Dynamic Portfolio Risks controller.
   Clean headline-tile grid with drill-in reader sheet powered by window.RE.getBrief(). */
(function () {
  const E = window.RE;
  if (!E?.getBrief) return;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const dmy = (d) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(d.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
  const fmtMove = (m, p) => {
    const v = m?.[p];
    if (v == null || !isFinite(v)) return 'n/a';
    return m.unit === 'bps' ? `${v > 0 ? '+' : ''}${Math.round(v * 10000)}bp` : `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;
  };
  const PERIOD_SHORT = { r1w: '1w', r1m: '1m', r3m: '3m' };
  const PERIOD_LONG = { r1w: '1 week', r1m: '1 month', r3m: '3 months' };
  const REGIME_LABEL = {
    broadening: 'Broadening sell-off',
    reversal: 'Short-term reversal',
    acceleration: 'Trend accelerating',
    rotation: 'Cross-asset rotation',
    calm: 'Steady markets',
    mixed: 'Mixed cross-currents',
  };
  const LEVEL_CLASS = { high: 'bad', elevated: 'caution', watch: '' };
  const LEVEL_LABEL = { high: 'High', elevated: 'Elevated', watch: 'Watch' };

  // Compact exposure pill for tiles (full explanation stays in drill-in view).
  function shortExposure(exp) {
    if (!exp || !exp.label) return '';
    return exp.label
      .replace(/\s*\([^)]*\)/g, '')
      .replace(/\s+of your mix is\s+/i, ' ')
      .replace(/\s+direct AI names in your mix/i, ' AI in your mix')
      .trim();
  }

  const KEY = 'pension-planner-brief-v1';
  const state = { period: null, compact: false };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) {
      if (['r1w', 'r1m', 'r3m'].includes(saved.period)) state.period = saved.period;
      if (typeof saved.compact === 'boolean') state.compact = saved.compact;
    }
  } catch (e) { /* storage unavailable */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } };

  function readUserMix() {
    try {
      const m = JSON.parse(localStorage.getItem('pension-planner-markets-v1') || 'null');
      return m?.eq?.mix ?? { spx: 35, ftse: 20, nikkei: 15, kospi: 10, hsi: 10, gold: 10 };
    } catch (e) {
      return { spx: 35, ftse: 20, nikkei: 15, kospi: 10, hsi: 10, gold: 10 };
    }
  }

  let currentData = null;
  let sheetKind = null; // 'move' | 'risk' | 'all'
  let sheetIdx = 0;

  function openSheet(kind, idx = 0) {
    const dlg = $('brief-dlg');
    if (!dlg || !currentData) return;
    sheetKind = kind;
    sheetIdx = idx;
    renderSheet();
    if (!dlg.open) {
      if (typeof dlg.showModal === 'function') dlg.showModal();
      else dlg.setAttribute('open', '');
    }
  }

  function closeSheet() {
    const dlg = $('brief-dlg');
    if (!dlg) return;
    if (typeof dlg.close === 'function' && dlg.open) dlg.close();
    else dlg.removeAttribute('open');
  }

  function renderSheet() {
    if (!currentData) return;
    const active = currentData.period;
    const pLong = PERIOD_LONG[active] || active;
    const prevBtn = $('brief-dlg-prev');
    const nextBtn = $('brief-dlg-next');
    const metaEl = $('brief-dlg-meta');
    const bodyEl = $('brief-dlg-body');

    if (sheetKind === 'move') {
      const list = currentData.drivers || [];
      const d = list[sheetIdx];
      if (!d) return;
      const mover = (currentData.allMovers || []).find((m) => m.id === d.id);
      const dir = d.direction === 'up' ? 'up' : 'down';
      const arrow = dir === 'up' ? '▲' : '▼';

      prevBtn.hidden = list.length <= 1;
      nextBtn.hidden = list.length <= 1;
      prevBtn.disabled = sheetIdx <= 0;
      nextBtn.disabled = sheetIdx >= list.length - 1;

      metaEl.innerHTML = `<span class="brief-cat">${esc(d.category)}</span><span class="brief-dlg-sub">${esc(pLong)} · ${sheetIdx + 1} of ${list.length}</span>`;

      const zLine = d.z != null && Math.abs(d.z) >= 1.2
        ? `<span class="brief-z">${Math.abs(d.z).toFixed(1)}σ move vs normal swings</span>`
        : '';

      const stripHtml = mover
        ? `<div class="brief-dlg-strip">${['r1w', 'r1m', 'r3m'].map((p) => {
            const v = mover[p];
            const cls = v == null ? 'dim' : v < 0 ? 'down' : 'up';
            return `<div class="brief-dlg-cell${p === active ? ' is-active' : ''}"><span class="lbl">${PERIOD_LONG[p]}</span><span class="val ${cls}">${esc(fmtMove(mover, p))}</span></div>`;
          }).join('')}</div>`
        : '';

      const srcHtml = d.src
        ? `<a href="${esc(d.src)}" target="_blank" rel="noopener">${esc(d.srcLabel || 'Source')} ↗</a>`
        : d.srcLabel ? `<span>${esc(d.srcLabel)}</span>` : '';
      const dtHtml = d.date ? `<span>${esc(dmy(d.date))}</span>` : '';
      const srcLine = [srcHtml, dtHtml].filter(Boolean).join(' · ');

      bodyEl.innerHTML = `
        <div class="brief-dlg-top">
          <h3 id="brief-dlg-title">${esc(d.name)}</h3>
          <div class="brief-dlg-stat"><span class="chg ${dir}">${arrow} ${esc(d.moveText)}</span>${zLine}</div>
        </div>
        ${stripHtml}
        <div class="brief-dlg-sec">
          <span class="lbl">Why it moved</span>
          <p>${esc(d.why)}</p>
        </div>
        <div class="brief-dlg-foot">
          <div class="brief-dlg-src">${srcLine}</div>
          ${d.linkHash ? `<a class="brief-go" href="${esc(d.linkHash)}">Open in desk ›</a>` : ''}
        </div>
      `;
    } else if (sheetKind === 'risk') {
      const list = currentData.risks || [];
      const r = list[sheetIdx];
      if (!r) return;
      const cls = LEVEL_CLASS[r.level] || '';
      const lbl = LEVEL_LABEL[r.level] || 'Watch';

      prevBtn.hidden = list.length <= 1;
      nextBtn.hidden = list.length <= 1;
      prevBtn.disabled = sheetIdx <= 0;
      nextBtn.disabled = sheetIdx >= list.length - 1;

      metaEl.innerHTML = `<span class="tok ${cls}">${lbl} risk</span><span class="brief-dlg-sub">${esc(pLong)} · ${sheetIdx + 1} of ${list.length}</span>`;

      const expHtml = r.exposure
        ? `<div class="brief-dlg-exp"><span class="lbl">Your mix</span><span>${esc(r.exposure.label)}</span></div>`
        : '';

      bodyEl.innerHTML = `
        <div class="brief-dlg-top">
          <h3 id="brief-dlg-title">${esc(r.title)}</h3>
        </div>
        ${expHtml}
        <div class="brief-dlg-sec">
          <span class="lbl">What is happening</span>
          <p>${esc(r.signal)}</p>
        </div>
        <div class="brief-dlg-sec is-check">
          <span class="lbl">Dynamic check</span>
          <p>${esc(r.dynamicCheck)}</p>
        </div>
        <div class="brief-dlg-sec is-trap">
          <span class="lbl">Trap to avoid</span>
          <p>${esc(r.trap)}</p>
        </div>
        <div class="brief-dlg-foot">
          <span class="brief-dlg-src">Information, not advice</span>
          ${r.linkHash ? `<a class="brief-go" href="${esc(r.linkHash)}">${esc(r.linkLabel || 'Explore in desk')} ›</a>` : ''}
        </div>
      `;
    } else if (sheetKind === 'all') {
      prevBtn.hidden = true;
      nextBtn.hidden = true;
      metaEl.innerHTML = `<span class="brief-cat">All tracked assets</span><span class="brief-dlg-sub">Sorted by ${esc(pLong)} swing</span>`;

      const sorted = [...(currentData.allMovers || [])]
        .filter((m) => m[active] != null)
        .sort((a, b) => Math.abs(b['z' + active.slice(1)] ?? 0) - Math.abs(a['z' + active.slice(1)] ?? 0))
        .slice(0, 30);

      const cell = (m, p) => {
        const v = m[p];
        if (v == null || !isFinite(v)) return '<td class="dim">n/a</td>';
        return `<td class="${v < 0 ? 'down' : 'up'}">${esc(fmtMove(m, p))}</td>`;
      };

      bodyEl.innerHTML = `
        <div class="brief-dlg-top">
          <h3 id="brief-dlg-title">Cross-asset moves (${esc(pLong)})</h3>
        </div>
        <div class="tbl brief-dlg-tbl">
          <table>
            <thead><tr><th>Asset</th><th>Type</th><th>1w</th><th>1m</th><th>3m</th><th>σ</th></tr></thead>
            <tbody>
              ${sorted.map((m) => {
                const z = m['z' + active.slice(1)];
                return `<tr><td><a class="brief-tbl-link" href="${esc(m.linkHash)}">${esc(m.name)}</a></td><td class="brief-tbl-cat">${esc(m.category)}</td>${cell(m, 'r1w')}${cell(m, 'r1m')}${cell(m, 'r3m')}<td>${z != null && isFinite(z) ? Math.abs(z).toFixed(1) + 'σ' : 'n/a'}</td></tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    // Close the sheet smoothly when jumping to a desk section.
    bodyEl.querySelectorAll('a[href^="#"]').forEach((a) => {
      a.addEventListener('click', () => {
        const targetHash = a.getAttribute('href');
        closeSheet();
        if (window.location.hash === targetHash) {
          const el = document.querySelector(targetHash);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  }

  function wireDialog() {
    const dlg = $('brief-dlg');
    if (!dlg || dlg.dataset.wired) return;
    dlg.dataset.wired = '1';
    $('brief-dlg-close').onclick = () => closeSheet();
    $('brief-dlg-prev').onclick = () => { if (sheetIdx > 0) { sheetIdx--; renderSheet(); } };
    $('brief-dlg-next').onclick = () => {
      const max = (sheetKind === 'move' ? currentData?.drivers?.length : currentData?.risks?.length) || 0;
      if (sheetIdx < max - 1) { sheetIdx++; renderSheet(); }
    };
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) closeSheet();
    });
  }

  function renderBrief() {
    wireDialog();
    const data = E.getBrief(state.period, { userMix: readUserMix() });
    currentData = data;
    const active = data.period;
    const dom = data.dominant.period;

    // Minimal header metadata
    const pStamp = dmy(data.meta.pricesAsOf);
    $('brief-stamp').textContent = pStamp ? `${pStamp}` : '';
    $('brief-regime').textContent = REGIME_LABEL[data.regime] || 'Market regime';
    $('brief-stale').hidden = !data.meta.newsStale;

    // Compact 1w / 1m / 3m switcher with subtle dot on the auto-detected dominant period
    $('brief-per').querySelectorAll('button').forEach((b) => {
      const p = b.dataset.v;
      const isDom = p === dom;
      b.innerHTML = PERIOD_SHORT[p] + (isDom ? '<i class="brief-dom-dot" title="Most active timeframe"></i>' : '');
      b.setAttribute('aria-pressed', String(p === active));
      b.setAttribute('aria-label', PERIOD_LONG[p] + (isDom ? ' (key timeframe)' : ''));
      b.onclick = () => { state.period = p; save(); renderBrief(); };
    });

    // Compact / expand toggle
    const toggle = $('brief-toggle');
    toggle.setAttribute('aria-expanded', String(!state.compact));
    toggle.textContent = state.compact ? 'Expand' : 'Compact';
    toggle.onclick = () => { state.compact = !state.compact; save(); renderBrief(); };

    // Lead headline
    $('brief-h').textContent = data.headline;

    // Compact strip (clickable pills that open directly into the risk drill-in)
    $('brief-mini').hidden = !state.compact;
    $('brief-body').hidden = state.compact;
    if (state.compact) {
      $('brief-mini').innerHTML = data.risks.map((r, i) => `
        <button type="button" class="brief-mini-pill" data-risk-idx="${i}">
          <span class="tok ${LEVEL_CLASS[r.level] || ''}">${LEVEL_LABEL[r.level] || 'Watch'}</span>
          <span>${esc(r.title)}</span>
          <span class="brief-chev" aria-hidden="true">›</span>
        </button>`).join('');
      $('brief-mini').querySelectorAll('[data-risk-idx]').forEach((btn) => {
        btn.onclick = () => openSheet('risk', Number(btn.dataset.riskIdx));
      });
      return;
    }

    // Band 1: Clean headline tiles for top moves
    const movesEl = $('brief-drivers');
    movesEl.innerHTML = data.drivers.map((d, i) => {
      const dir = d.direction === 'up' ? 'up' : 'down';
      const arrow = dir === 'up' ? '▲' : '▼';
      return `<button type="button" class="btile btile-move" data-move-idx="${i}">
        <div class="btile-top">
          <span class="btile-cat">${esc(d.category)}</span>
          <span class="btile-num ${dir}">${arrow} ${esc(d.moveText)}</span>
        </div>
        <div class="btile-title">${esc(d.name)}</div>
        <div class="btile-foot">
          <span class="btile-tease">${esc(d.why)}</span>
          <span class="brief-chev" aria-hidden="true">›</span>
        </div>
      </button>`;
    }).join('');
    movesEl.querySelectorAll('[data-move-idx]').forEach((btn) => {
      btn.onclick = () => openSheet('move', Number(btn.dataset.moveIdx));
    });

    const totalMoves = (data.allMovers || []).filter((m) => m[active] != null).length;
    const allBtn = $('brief-all-btn');
    allBtn.textContent = `All ${totalMoves} moves ›`;
    allBtn.onclick = () => openSheet('all', 0);

    // Band 2: Clean headline tiles for dynamic portfolio risks
    const risksEl = $('brief-risks');
    risksEl.innerHTML = data.risks.map((r, i) => {
      const cls = LEVEL_CLASS[r.level] || '';
      const lbl = LEVEL_LABEL[r.level] || 'Watch';
      const exp = shortExposure(r.exposure);
      return `<button type="button" class="btile btile-risk is-${esc(r.level || 'watch')}" data-risk-idx="${i}">
        <div class="btile-top">
          <span class="tok ${cls}">${lbl}</span>
          <span class="brief-chev" aria-hidden="true">›</span>
        </div>
        <div class="btile-title">${esc(r.title)}</div>
        ${exp ? `<div class="btile-exp">${esc(exp)}</div>` : ''}
      </button>`;
    }).join('');
    risksEl.querySelectorAll('[data-risk-idx]').forEach((btn) => {
      btn.onclick = () => openSheet('risk', Number(btn.dataset.riskIdx));
    });

    // If dialog is currently open (e.g. user changed mix in background), keep it fresh.
    if ($('brief-dlg')?.open) renderSheet();
  }

  renderBrief();
  window.addEventListener('hashchange', () => renderBrief());
  window.addEventListener('storage', (e) => { if (e.key === 'pension-planner-markets-v1') renderBrief(); });
  window.BriefView = { render: renderBrief };
})();
