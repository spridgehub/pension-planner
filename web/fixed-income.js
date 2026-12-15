/* Global G10 Fixed Income view controller:
   Policy rates, upcoming meeting projections + pricing risks,
   sovereign bond curves (2Y/5Y/10Y/30Y), 2s5s/2s10s/2s30s spreads & bull/bear regimes. */
(function () {
  const E = window.RE;
  if (!E?.getFixedIncome) return;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const dmy = (d) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(d.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
  const fmtRate = (v) => (v == null || !isFinite(v) ? 'n/a' : `${v.toFixed(2)}%`);
  const fmtBp = (v) => (v == null || !isFinite(v) ? 'n/a' : `${v > 0 ? '+' : ''}${Math.round(v)}bp`);
  const bpClass = (v) => (v == null || Math.abs(v) < 1 ? 'dim' : v > 0 ? 'up-yield' : 'down-yield');
  const slopeClass = (v) => (v == null ? 'dim' : v < 0 ? 'down' : 'up');
  const toneClass = (t) => (t === 'good' ? 'good' : t === 'bad' ? 'bad' : t === 'caution' ? 'caution' : t === 'accent' ? 'accent' : '');

  const KEY = 'pension-planner-fi-v1';
  const state = { period: 'd1m', selected: 'us', curveMode: 'shift' };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) {
      if (['d1w', 'd1m', 'd3m'].includes(saved.period)) state.period = saved.period;
      if (typeof saved.selected === 'string') state.selected = saved.selected;
      if (['shift', 'g4'].includes(saved.curveMode)) state.curveMode = saved.curveMode;
    }
  } catch (e) { /* storage unavailable */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } };

  const charts = {};
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const baseFont = () => ({ family: css('--font-num') || 'monospace', size: 11 });

  function makeChart(key, canvasId, cfg) {
    if (charts[key]) charts[key].destroy();
    const ctx = $(canvasId)?.getContext('2d');
    if (!ctx || !window.Chart) return;
    charts[key] = new window.Chart(ctx, cfg);
  }

  function renderPathChart(m) {
    const cur = m.policy.rate;
    const mtgs = m.policy.meetings || [];
    const labels = ['Now', ...mtgs.map((x) => dmy(x.date))];
    const values = [cur, ...mtgs.map((x) => x.impliedRate)];
    const baseline = labels.map(() => cur);
    const accent = css('--accent-ink') || '#6f9de0';
    const rule = css('--rule') || 'rgba(255,255,255,.1)';
    const ink3 = css('--ink-3') || '#8f8f99';
    const vals = [...values, cur];
    const lo = Math.floor((Math.min(...vals) - 0.25) * 4) / 4;
    const hi = Math.ceil((Math.max(...vals) + 0.25) * 4) / 4;

    makeChart('path', 'ch-fi-path', {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: `${m.cbShort} market-implied rate`,
            data: values,
            borderColor: accent,
            backgroundColor: accent + '22',
            borderWidth: 2.5,
            stepped: 'before',
            fill: true,
            pointRadius: 4,
            pointHoverRadius: 6,
            pointBackgroundColor: accent,
          },
          {
            label: 'Current rate',
            data: baseline,
            borderColor: ink3,
            borderWidth: 1.25,
            borderDash: [4, 4],
            pointRadius: 0,
            fill: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y.toFixed(2)}%`,
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: ink3, font: baseFont() } },
          y: {
            min: Math.max(-0.25, lo),
            max: hi,
            grid: { color: rule },
            ticks: { color: ink3, font: baseFont(), callback: (v) => `${Number(v).toFixed(2)}%` },
          },
        },
      },
    });
  }

  function renderCurveChart(m, fi) {
    const tenors = ['2Y', '5Y', '10Y', m.yields.longTenor === 20 ? '20Y' : '30Y'];
    const rule = css('--rule') || 'rgba(255,255,255,.1)';
    const ink3 = css('--ink-3') || '#8f8f99';
    const accent = css('--accent-ink') || '#6f9de0';
    let datasets = [];

    if (state.curveMode === 'g4') {
      const colors = { us: css('--s1') || '#3987e5', uk: css('--s2') || '#d95926', de: css('--s3') || '#199e70', jp: css('--s4') || '#c98500' };
      const g4 = ['us', 'uk', 'de', 'jp'].map((id) => fi.markets.find((x) => x.id === id)).filter(Boolean);
      datasets = g4.map((x) => ({
        label: `${x.country.split(' ')[0]} (${x.ccy})`,
        data: [x.yields.now.y2, x.yields.now.y5, x.yields.now.y10, x.yields.now.y30],
        borderColor: colors[x.id],
        backgroundColor: colors[x.id],
        borderWidth: x.id === m.id ? 3 : 2,
        tension: 0.25,
        pointRadius: 3.5,
      }));
      $('fi-curve-note').textContent = 'Current sovereign curves across US, UK, Germany (ECB AAA) and Japan. Hover any maturity to compare levels.';
    } else {
      const nowPts = [m.yields.now.y2, m.yields.now.y5, m.yields.now.y10, m.yields.now.y30];
      const priorPts = [m.prior.y2, m.prior.y5, m.prior.y10, m.prior.y30];
      datasets = [
        {
          label: `Now (${dmy(m.yields.asOf)})`,
          data: nowPts,
          borderColor: accent,
          backgroundColor: accent + '1c',
          borderWidth: 2.5,
          tension: 0.25,
          fill: false,
          pointRadius: 4.5,
          pointBackgroundColor: accent,
        },
        {
          label: `${fi.periodLabel} ago`,
          data: priorPts,
          borderColor: ink3,
          borderWidth: 1.75,
          borderDash: [5, 4],
          tension: 0.25,
          fill: false,
          pointRadius: 3,
        },
      ];
      $('fi-curve-note').textContent = `${m.bondName} (${m.yields.source}${m.yields.live ? ' · live daily' : ' · snapshot'}). Solid line is current curve; dashed line is ${fi.periodLabel} ago.`;
    }

    makeChart('curve', 'ch-fi-curve', {
      type: 'line',
      data: { labels: state.curveMode === 'g4' ? ['2Y', '5Y', '10Y', 'Long'] : tenors, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: true, position: 'top', align: 'start', labels: { color: ink3, boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { family: css('--font-ui'), size: 11.5 } } },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y != null ? ctx.parsed.y.toFixed(2) + '%' : 'n/a'}`,
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: ink3, font: baseFont() } },
          y: { grid: { color: rule }, ticks: { color: ink3, font: baseFont(), callback: (v) => `${Number(v).toFixed(2)}%` } },
        },
      },
    });
  }

  function renderFI(selectId) {
    if (selectId && typeof selectId === 'string') { state.selected = selectId; save(); }
    const fi = E.getFixedIncome(state.period);
    const sel = fi.markets.find((x) => x.id === state.selected) || fi.markets[0];
    state.selected = sel.id;

    // Header & period switcher
    $('fi-stamp').textContent = `curves ${dmy(sel.yields.asOf)} · policy ${dmy(fi.researchAsOf)}`;
    $('fi-h').textContent = fi.headline;
    $('fi-per').querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.v === state.period));
      b.onclick = () => { state.period = b.dataset.v; save(); renderFI(); };
    });

    // Top 4 KPI strip
    const s = fi.summary;
    const topRegCount = s.regimeCounts[s.topRegimeCode] || 0;
    $('fi-kpis').innerHTML = `
      <div class="cell">
        <span class="lbl">Hikes priced (12m)</span>
        <span class="val">${s.hikingCount} / ${fi.markets.length}</span>
        <span class="sub">${s.cuttingCount} cutting · ${s.holdingCount} on hold</span>
      </div>
      <div class="cell">
        <span class="lbl">Lead curve move (${esc(fi.periodLabel)})</span>
        <span class="val">${esc(s.topRegime.short)}</span>
        <span class="sub">${topRegCount} of ${fi.markets.length} G10 curves</span>
      </div>
      <div class="cell">
        <span class="lbl">Steepest 2s10s</span>
        <span class="val">${esc(s.steepest.ccy)} ${fmtBp(s.steepest.spreads.s2s10)}</span>
        <span class="sub">2Y ${fmtRate(s.steepest.yields.now.y2)} · 10Y ${fmtRate(s.steepest.yields.now.y10)}</span>
      </div>
      <div class="cell">
        <span class="lbl">Flattest 2s10s</span>
        <span class="val">${esc(s.flattest.ccy)} ${fmtBp(s.flattest.spreads.s2s10)}</span>
        <span class="sub">2Y ${fmtRate(s.flattest.yields.now.y2)} · 10Y ${fmtRate(s.flattest.yields.now.y10)}</span>
      </div>
    `;

    // Section 1: G10 policy rate headline tiles
    $('fi-rate-tiles').innerHTML = fi.markets.map((m) => {
      const isSel = m.id === sel.id;
      const p12 = m.policy.priced12mBps;
      const p12Cls = p12 >= 15 ? 'bad' : p12 <= -15 ? 'good' : '';
      const nextStep = m.nextMtg ? (m.nextMtg.moveBps === 0 ? 'Hold' : fmtBp(m.nextMtg.moveBps)) : 'n/a';
      return `<button type="button" class="fi-tile${isSel ? ' is-selected' : ''}" data-fi-id="${esc(m.id)}" aria-pressed="${isSel}">
        <div class="fi-tile-top">
          <span class="fi-ccy">${esc(m.ccy)} · ${esc(m.cbShort)}</span>
          <span class="fi-next-dt">${esc(dmy(m.policy.nextMeeting))}</span>
        </div>
        <div class="fi-tile-rate num">${esc(m.policy.rate.toFixed(2))}%</div>
        <div class="fi-tile-foot">
          <span class="fi-mini-tag">Next ${esc(nextStep)}</span>
          <span class="fi-mini-tag ${p12Cls}">12m ${esc(fmtBp(p12))}</span>
        </div>
      </button>`;
    }).join('');
    $('fi-rate-tiles').querySelectorAll('[data-fi-id]').forEach((btn) => {
      btn.onclick = () => { state.selected = btn.dataset.fiId; save(); renderFI(); };
    });

    // Section 2: Selected central bank projected path + risks
    $('fi-path-cb').textContent = `${sel.cb} (${sel.ccy})`;
    const dirWord = sel.policy.priced12mBps >= 15 ? `${fmtBp(sel.policy.priced12mBps)} of tightening priced` : sel.policy.priced12mBps <= -15 ? `${fmtBp(sel.policy.priced12mBps)} of cuts priced` : 'Broadly on hold over the next year';
    $('fi-path-h').textContent = `${sel.country}: ${sel.policy.display} now, ${dirWord}`;
    $('fi-path-badges').innerHTML = `
      <span class="tok">Last: ${esc(sel.policy.lastMove)} (${esc(dmy(sel.policy.lastDate))})</span>
      <span class="tok">CPI ${sel.policy.cpi.toFixed(1)}%</span>
      <span class="tok ${sel.policy.priced12mBps >= 15 ? 'bad' : sel.policy.priced12mBps <= -15 ? 'good' : ''}">Peak / 12m ${sel.policy.terminalRate.toFixed(2)}%</span>
    `;
    renderPathChart(sel);

    $('fi-mtgs').innerHTML = (sel.policy.meetings || []).map((x) => `
      <div class="fi-mtg">
        <div class="fi-mtg-dt">${esc(dmy(x.date))}</div>
        <div class="fi-mtg-rate num">${x.impliedRate.toFixed(2)}%</div>
        <div class="fi-mtg-step num ${x.moveBps > 0 ? 'bad-txt' : x.moveBps < 0 ? 'good-txt' : 'dim'}">${x.moveBps === 0 ? '0bp' : fmtBp(x.moveBps)}</div>
        <div class="fi-mtg-prob">${esc(x.prob)}</div>
      </div>`).join('');

    $('fi-risk-stack').innerHTML = `
      <div class="fi-risk-card is-hawk">
        <span class="lbl">Hawkish risk (higher for longer)</span>
        <p>${esc(sel.policy.hawkishRisk)}</p>
      </div>
      <div class="fi-risk-card is-dove">
        <span class="lbl">Dovish risk (earlier pause or cuts)</span>
        <p>${esc(sel.policy.dovishRisk)}</p>
      </div>
    `;

    // Section 3: Yield curve + 2s5s / 2s10s / 2s30s + active curve moves
    $('fi-curve-sub').textContent = `${sel.bondName} · ${fi.periodLabel} window`;
    $('fi-curves-h').textContent = `${sel.bondName}: ${sel.regime.label} (${fmtBp(sel.spreadChanges.d2s10)} on 2s10s over ${fi.periodLabel})`;
    $('fi-curve-mode').querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.v === state.curveMode));
      b.onclick = () => { state.curveMode = b.dataset.v; save(); renderCurveChart(sel, fi); };
    });
    renderCurveChart(sel, fi);

    const longLbl = sel.yields.longTenor === 20 ? '2s20s' : '2s30s';
    $('fi-spreads').innerHTML = [
      { lbl: '2s5s', val: sel.spreads.s2s5, chg: sel.spreadChanges.d2s5 },
      { lbl: '2s10s', val: sel.spreads.s2s10, chg: sel.spreadChanges.d2s10 },
      { lbl: longLbl, val: sel.spreads.s2s30, chg: sel.spreadChanges.d2s30 },
    ].map((x) => `
      <div class="fi-sp-cell">
        <span class="lbl">${x.lbl}</span>
        <span class="val num ${slopeClass(x.val)}">${fmtBp(x.val)}</span>
        <span class="sub num">${fmtBp(x.chg)} (${esc(fi.periodLabel)})</span>
      </div>`).join('');

    $('fi-regime-box').innerHTML = `
      <div class="fi-reg-hd">
        <span class="tok ${toneClass(sel.regime.tone)}">${esc(sel.regime.label)}</span>
        <span class="sub num">2Y ${fmtBp(sel.chg.y2)} · 10Y ${fmtBp(sel.chg.y10)}</span>
      </div>
      <p>${esc(sel.regime.summary)}</p>
    `;

    // G10 Curve Regime Radar (quick jump pills across all 10 markets)
    $('fi-radar').innerHTML = `<span class="lbl">Active G10 curve moves (${esc(fi.periodLabel)})</span>
      <div class="fi-radar-pills">${fi.markets.map((m) => `
        <button type="button" class="fi-rpill${m.id === sel.id ? ' is-selected' : ''}" data-fi-id="${esc(m.id)}">
          <strong>${esc(m.ccy)}</strong>
          <span class="tok ${toneClass(m.regime.tone)}">${esc(m.regime.short)}</span>
          <span class="num">${fmtBp(m.spreadChanges.d2s10)}</span>
        </button>`).join('')}</div>`;
    $('fi-radar').querySelectorAll('[data-fi-id]').forEach((btn) => {
      btn.onclick = () => { state.selected = btn.dataset.fiId; save(); renderFI(); };
    });

    // Section 4: Full G10 Sovereign Matrix
    $('fi-table-note').textContent = `Changes in bps over ${fi.periodLabel} · tap any row to inspect`;
    const yCell = (lvl, d) => `<td class="cell2"><b>${fmtRate(lvl)}</b><span class="${bpClass(d)}">${fmtBp(d)}</span></td>`;
    const sCell = (lvl, d) => `<td class="cell2"><b class="${slopeClass(lvl)}">${fmtBp(lvl)}</b><span>${fmtBp(d)}</span></td>`;
    $('tbl-fi').innerHTML = `
      <thead>
        <tr>
          <th>Market</th><th>Policy</th><th>2Y</th><th>5Y</th><th>10Y</th><th>30Y / Long</th><th>2s5s</th><th>2s10s</th><th>2s30s</th><th>Curve move</th>
        </tr>
      </thead>
      <tbody>
        ${fi.markets.map((m) => `
          <tr class="pick" data-fi-id="${esc(m.id)}" aria-selected="${m.id === sel.id}">
            <td><span class="name">${esc(m.country)}</span><span class="gloss">${esc(m.cbShort)} · ${esc(m.bondName)}${m.yields.live ? '' : ' (snapshot)'}</span></td>
            <td class="cell2"><b>${m.policy.rate.toFixed(2)}%</b><span>12m ${fmtBp(m.policy.priced12mBps)}</span></td>
            ${yCell(m.yields.now.y2, m.chg.y2)}
            ${yCell(m.yields.now.y5, m.chg.y5)}
            ${yCell(m.yields.now.y10, m.chg.y10)}
            ${yCell(m.yields.now.y30, m.chg.y30)}
            ${sCell(m.spreads.s2s5, m.spreadChanges.d2s5)}
            ${sCell(m.spreads.s2s10, m.spreadChanges.d2s10)}
            ${sCell(m.spreads.s2s30, m.spreadChanges.d2s30)}
            <td><span class="tok ${toneClass(m.regime.tone)}">${esc(m.regime.label)}</span></td>
          </tr>`).join('')}
      </tbody>`;
    $('tbl-fi').querySelectorAll('tr[data-fi-id]').forEach((tr) => {
      tr.onclick = () => {
        state.selected = tr.dataset.fiId;
        save();
        renderFI();
        $('fi-path')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
    });
  }

  window.FIView = { render: renderFI };
})();
