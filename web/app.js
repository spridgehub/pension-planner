/* Pension Planner desk: UI over the engine bundle (window.RE). User-facing text avoids dashes
   (INLAP rule); ranges are written "x to y". */
(function () {
  const E = window.RE;
  const $ = (id) => document.getElementById(id);
  const gbp = (v) => (v == null || !isFinite(v) ? 'n/a' : '£' + Math.round(v).toLocaleString('en-GB'));
  const gbpk = (v) => (v == null || !isFinite(v) ? 'n/a' : Math.abs(v) >= 1e6 ? '£' + (v / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'm' : '£' + Math.round(v / 1000) + 'k');
  const pc = (v, d = 1) => (v == null || !isFinite(v) ? 'n/a' : (v * 100).toFixed(d) + '%');
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const rgba = (color, a) => {
    const c = document.createElement('canvas').getContext('2d');
    c.fillStyle = color;
    const hex = c.fillStyle;
    if (!hex.startsWith('#')) return color;
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const NOW = E.MARKET_NOW;
  const TODAY = E.todaysRegime(NOW);

  // ---------- state ----------
  const state = { persona: 'couple', regime: TODAY, selected: 'four-percent', tab: 'annuities' };
  let quotes = [];
  const FIELDS = ['p-age', 'p-sex', 'p-health', 'p-sp', 'p-spa', 'couple', 'q-age', 'q-sex', 'q-health', 'q-sp', 'q-spa', 'pot', 'savings', 'tfc', 'db', 'essential', 'fee', 'eqadj', 'sppol', 'toage'];
  for (const id of ['p-health', 'q-health']) $(id).innerHTML = Object.entries(E.HEALTH).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  const setVal = (id, v) => { const el = $(id); if (el.type === 'checkbox') el.checked = !!v; else el.value = v; };
  const num = (id) => parseFloat($(id).value) || 0;

  function loadPersona(id) {
    const h = E.PERSONAS.find((x) => x.id === id).household;
    state.persona = id;
    setVal('p-age', h.person.age); setVal('p-sex', h.person.sex); setVal('p-health', 'average');
    setVal('p-sp', 241.30); setVal('p-spa', h.person.statePensionAge ?? 67);
    setVal('couple', !!h.partner);
    if (h.partner) { setVal('q-age', h.partner.age); setVal('q-sex', h.partner.sex); setVal('q-health', 'average'); setVal('q-sp', 241.30); setVal('q-spa', h.partner.statePensionAge ?? 67); }
    setVal('pot', h.pensionPot); setVal('savings', h.otherSavings ?? 0); setVal('tfc', '0.25'); setVal('db', 0); setVal('essential', h.essentialSpending);
    quotes = [];
  }
  setVal('fee', 0.6); setVal('eqadj', '0'); setVal('sppol', 'tripleLock'); setVal('toage', '95');
  loadPersona('couple');
  try {
    const saved = JSON.parse(localStorage.getItem('pension-planner-v3') || 'null');
    if (saved) {
      Object.assign(state, saved.state || {});
      for (const id of FIELDS) if (saved.f?.[id] != null) setVal(id, saved.f[id]);
    }
  } catch (e) { /* storage unavailable */ }
  const save = () => {
    try { localStorage.setItem('pension-planner-v3', JSON.stringify({ state, f: Object.fromEntries(FIELDS.map((id) => [id, $(id).type === 'checkbox' ? $(id).checked : $(id).value])) })); } catch (e) { /* ignore */ }
  };

  function readHousehold() {
    const couple = $('couple').checked;
    document.querySelectorAll('.partner').forEach((el) => { el.hidden = !couple; });
    const person = { age: Math.round(num('p-age')), sex: $('p-sex').value, health: $('p-health').value, statePension: num('p-sp') * 52, statePensionAge: num('p-spa'), otherIncome: num('db') > 0 ? [{ amount: num('db'), indexed: true, survivorPct: 0.5 }] : [] };
    const partner = couple ? { age: Math.round(num('q-age')), sex: $('q-sex').value, health: $('q-health').value, statePension: num('q-sp') * 52, statePensionAge: num('q-spa'), otherIncome: [] } : null;
    return { person, partner, pensionPot: num('pot'), otherSavings: num('savings'), tfcPct: parseFloat($('tfc').value), essentialSpending: num('essential') };
  }
  const settings = () => ({ fee: num('fee') / 100, equityAdj: parseFloat($('eqadj').value), spPolicy: $('sppol').value, toAge: parseInt($('toage').value, 10) });
  const basis = () => E.anchorBasis(E.liveBasis(), quotes);

  // ---------- charts ----------
  const charts = {};
  const chart = (id, config) => PP.chart(charts, $(id), config);
  function baseOptions({ yMoney = true, xTitle = 'Age', yTitle, legend = false } = {}) {
    const ink3 = css('--ink-3'), rule = css('--rule');
    const numFont = { family: css('--font-num'), size: 11 };
    return {
      responsive: true, maintainAspectRatio: false, animation: PP.anim,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: legend, position: 'top', align: 'start', labels: { color: ink3, boxWidth: 12, boxHeight: 8, font: { family: css('--font-ui'), size: 12 } } },
        tooltip: { backgroundColor: css('--raised'), titleColor: css('--ink-1'), bodyColor: css('--ink-2'), footerColor: ink3, borderColor: css('--rule-strong'), borderWidth: 1, padding: 10, cornerRadius: 6, titleFont: { family: css('--font-ui'), weight: '600' }, bodyFont: numFont, footerFont: numFont },
      },
      scales: {
        x: { ticks: { color: ink3, maxRotation: 0, autoSkipPadding: 14, font: numFont }, grid: { display: false }, border: { color: css('--rule-strong') }, title: { display: !!xTitle, text: xTitle, color: ink3, font: { family: css('--font-ui'), size: 11 } } },
        y: { ticks: { color: ink3, font: numFont, callback: yMoney ? (v) => gbpk(v) : undefined }, grid: { color: rule }, border: { display: false }, title: { display: !!yTitle, text: yTitle, color: ink3, font: { family: css('--font-ui'), size: 11 } }, beginAtZero: true },
      },
    };
  }

  // ---------- desk strip ----------
  function spark(values, color) {
    const vs = values.filter((v) => v != null);
    if (vs.length < 2) return '';
    const W = 160, H = 26, lo = Math.min(...vs), hi = Math.max(...vs), r = hi - lo || 1;
    const pts = values.map((v, i) => (v == null ? null : [(i / (values.length - 1)) * W, H - 3 - ((v - lo) / r) * (H - 6)])).filter(Boolean);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const last = pts[pts.length - 1];
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path d="${d} L${W} ${H} L0 ${H} Z" fill="${rgba(color, 0.16)}"></path><path d="${d}" fill="none" stroke="${color}" stroke-width="1.5" vector-effect="non-scaling-stroke"></path><circle cx="${last[0]}" cy="${last[1]}" r="2.5" fill="${color}"></circle></svg>`;
  }
  function renderMarket() {
    const L = NOW.latest, M = NOW.monthly;
    const B = basis();
    const per100 = E.annuityIncome(100000, { life: 'single', escalation: { kind: 'level' } }, { age: 65 }, B);
    const per100cpi = E.annuityIncome(100000, { life: 'single', guaranteeYears: 5, escalation: { kind: 'cpi' } }, { age: 65 }, B);
    const y2020 = E.ANNUITY_HISTORY.find((a) => a.date === '2020-07').income;
    const minReal = Math.min(...M.map((m) => m.real20).filter((v) => v != null));
    const minRealMonth = M.find((m) => m.real20 === minReal)?.month;
    const mon = (m) => new Date(m + '-01').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
    const c = css('--accent-ink');
    const cells = [
      ['Bank Rate', pc(L.bankRate.value, 2), 'Since 2019', spark(M.map((m) => m.bankRate), c)],
      ['10y gilt', pc(L.gilt10.value, 2), `Above ${pc(E.historyPercentile('longYield', L.gilt10.value), 0)} of years since 1900`, spark(M.map((m) => m.gilt10), c)],
      ['CPI', pc(L.cpi.value, 1), `${mon(L.cpi.date)}, target 2%`, spark(M.map((m) => m.cpi), c)],
      ['Implied inflation', pc(L.implied20.value, 2), '20y, RPI basis', spark(M.map((m) => m.implied20), c)],
      ['Real yield', pc(L.real20.value, 2), `20y. ${pc(minReal, 1)} in ${minRealMonth ? mon(minRealMonth) : 'the trough'}`, spark(M.map((m) => m.real20), c)],
      ['£100k at 65', gbp(per100), `Level a year. CPI linked ${gbp(per100cpi)}. Jul 2020 ${gbp(y2020)}`, ''],
    ];
    $('tickers').innerHTML = cells.map(([l, v, s]) => `<div class="cell"><span class="lbl">${l}</span><span class="val">${v}</span><span class="sub">${s}</span></div>`).join('');
    $('asof').textContent = `BoE ${new Date(L.gilt10.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · ONS ${mon(L.cpi.date)}`;
    const ref = E.safeMaxByStartYear({ person: { age: 65 }, pensionPot: 100000, tfcPct: 0 }, B, { toAge: 95 });
    const grp = (k) => ref.filter((x) => E.REGIMES[k].test(E.conditions(x.startYear)));
    const ok = (g) => g.filter((x) => x.rate >= 0.04).length;
    const like = grp('likeToday'), low = grp('lowRates');
    $('verdict').innerHTML = TODAY === 'likeToday'
      ? `Today is a high-rate, moderate-inflation start. A 65-year-old's 4% plan begun in conditions like this lasted to 95 in ${ok(like)} of ${like.length} cases since 1900; begun with low rates, ${ok(low)} of ${low.length}.<small>Annuities pay ${pc(per100 / y2020 - 1, 0)} more than in July 2020. Small, overlapping samples: a tilt in the odds, not a promise.</small>`
      : `Today's conditions: ${esc(E.REGIMES[TODAY].label.toLowerCase())}.<small>Annuities pay ${pc(per100 / y2020 - 1, 0)} more than in July 2020.</small>`;
  }

  // ---------- pickers ----------
  function renderPickers() {
    $('personas').innerHTML = E.PERSONAS.map((p) => `<button type="button" data-id="${p.id}" aria-pressed="${state.persona === p.id}" title="${esc(p.blurb)}. Essentials ${gbp(p.household.essentialSpending)} a year.">${esc(p.title.replace(/^The /, ''))}</button>`).join('')
      + `<button type="button" data-id="custom" aria-pressed="${state.persona === 'custom'}">Your own</button>`;
    $('personas').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.id === 'custom') { state.persona = 'custom'; $('yours').open = true; renderPickers(); return; }
      loadPersona(b.dataset.id); renderPickers(); run();
    }));
    const pot = num('pot');
    $('pots').innerHTML = E.POT_SIZES.map((p) => `<button type="button" data-pot="${p}" aria-pressed="${pot === p}">${gbpk(p)}</button>`).join('');
    $('pots').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { setVal('pot', b.dataset.pot); renderPickers(); run(); }));
    $('regimes').innerHTML = Object.entries(E.REGIMES).map(([k, r]) => `<button type="button" data-k="${k}" aria-pressed="${state.regime === k}">${r.short}<span class="num">${E.regimeYears(k).length}</span>${k === TODAY ? '<span class="tag">now</span>' : ''}</button>`).join('');
    $('regimes').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setRegime(b.dataset.k)));
    const p = E.PERSONAS.find((x) => x.id === state.persona);
    const n = E.regimeYears(state.regime).length;
    $('regime-note').textContent = (p ? `${p.blurb}. Essentials ${gbp(p.household.essentialSpending)} a year. ` : 'Your own household. ')
      + (state.regime === 'all'
        ? 'Futures stitch together random five-year stretches of UK history since 1900.'
        : `${E.REGIMES[state.regime].label}. Each future opens with a real decade from one of the ${n} matching years, then random history.`);
  }
  function setRegime(k) { state.regime = k; renderPickers(); run(); }

  // ---------- main run ----------
  let last = null, runToken = 0;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const setStatus = (t) => { $('status').textContent = t; };

  async function run() {
    const token = ++runToken;
    save();
    syncHero();
    const h = E.withDefaults(readHousehold());
    const s = settings();
    const B = basis();
    setStatus('Simulating 2,000 futures');
    await tick(); if (token !== runToken) return;
    const horizon = Math.max(30, 112 - Math.min(h.person.age, h.partner?.age ?? 200));
    const scen = E.bootstrapScenarios({ n: 2000, horizon, fromYear: 1900, adj: { equity: s.equityAdj }, startYears: state.regime === 'all' ? null : E.regimeYears(state.regime) });
    const paths = E.buildPaths(h, scen);
    const sim = { statePensionUprating: s.spPolicy };
    const strategies = E.strategySet(h).map((o) => (o.drawdown ? { ...o, drawdown: { ...o.drawdown, fee: s.fee } } : o));
    const results = strategies.map((o) => ({ ...E.simulateOption(o, h, paths, B, sim).summary, short: o.short, tagline: o.tagline, allAnnuity: !!o.annuities?.some((a) => a.share === 1) }));
    last = { h, s, B, scen, paths, strategies, results };
    if (!strategies.some((o) => o.id === state.selected)) state.selected = 'four-percent';
    renderBoard();
    renderFan();
    await tick(); if (token !== runToken) return;

    setStatus('Working out notes');
    renderIdeas(E.insights(h, scen, B, { fee: s.fee, toAge: s.toAge }));
    await tick(); if (token !== runToken) return;

    setStatus('Trying other pot sizes');
    renderMatrix(E.potMatrix(h, scen.slice(0, 500), B, { settings: sim }));
    await tick(); if (token !== runToken) return;

    setStatus('Replaying history since 1900');
    renderBacktestOptions();
    renderBacktest();
    renderSafeMax();
    renderTab();
    setStatus(`${paths.length.toLocaleString('en-GB')} simulated lifetimes · ${state.regime === 'all' ? 'all history' : E.REGIMES[state.regime].short.toLowerCase()}${quotes.length ? ' · anchored to your quote' : ''}`);
  }

  // ---------- board ----------
  const refAge = () => Math.max(85, last.h.person.age + 10);
  const sfClass = (v) => (v < 0.1 ? 'good' : v < 0.3 ? 'caution' : 'bad');
  function fanSpark(r, ymax, ess) {
    const ys = r.byYear.filter((b) => b.age <= 100);
    const W = 150, H = 34, x = (i) => (i / (ys.length - 1)) * W, y = (v) => H - 2 - (Math.min(v, ymax) / ymax) * (H - 4);
    const top = ys.map((b, i) => `${x(i).toFixed(1)} ${y(b.income.upside).toFixed(1)}`);
    const bot = ys.map((b, i) => `${x(i).toFixed(1)} ${y(b.income.prudent).toFixed(1)}`).reverse();
    const mid = ys.map((b, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(b.income.likely).toFixed(1)).join(' ');
    const a = css('--accent-ink');
    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true" style="display:block">
      <path d="M${top.join(' L')} L${bot.join(' L')} Z" fill="${rgba(a, 0.2)}"></path>
      ${ess > 0 ? `<line x1="0" x2="${W}" y1="${y(ess).toFixed(1)}" y2="${y(ess).toFixed(1)}" stroke="${css('--ink-3')}" stroke-dasharray="3 3" stroke-width="1"></line>` : ''}
      <path d="${mid}" fill="none" stroke="${a}" stroke-width="1.5"></path></svg>`;
  }
  function renderBoard() {
    const { h, results } = last;
    const age = refAge();
    document.querySelectorAll('.ref-age').forEach((el) => { el.textContent = age; });
    const at = (r) => r.byYear.find((b) => b.age === age)?.income ?? {};
    const ymax = Math.max(...results.flatMap((r) => r.byYear.filter((y) => y.age <= 100).map((y) => y.income.upside)));
    const ess = h.essentialSpending;
    const bestLikely = [...results].sort((a, b) => (at(b).likely ?? 0) - (at(a).likely ?? 0))[0];
    const bestPrudent = [...results].sort((a, b) => (at(b).prudent ?? 0) - (at(a).prudent ?? 0))[0];
    const safest = [...results].sort((a, b) => a.pShortfallAfterStatePension - b.pShortfallAfterStatePension)[0];
    const people = h.partner ? `${h.person.age} and ${h.partner.age}` : `${h.person.age}`;
    $('board-h').textContent = `${bestLikely.short} gives the most likely income at ${age} (${gbpk(at(bestLikely).likely)}); ${bestPrudent.short.toLowerCase()} the best bad case (${gbpk(at(bestPrudent).prudent)})${ess > 0 ? `; ${safest.short.toLowerCase()} falls short of essentials least (${pc(safest.pShortfallAfterStatePension, 0)})` : ''}.`;
    $('board-sub').textContent = `${gbp(h.pensionPot)} pot at ${people}. Prudent is the 1 in 10 bad outcome, likely the middle, upside the 1 in 10 good outcome. Select a row to chart it and replay it through history.`;
    $('board').innerHTML = `<thead><tr><th>Strategy</th><th>Now to 100</th><th>Year 1</th><th>Prudent</th><th>Likely</th><th>Upside</th>${ess > 0 ? '<th>Below essentials</th>' : ''}<th>Pot runs dry</th><th>Leaves</th></tr></thead><tbody>${results.map((r) => {
      const y = at(r);
      const dry = r.allAnnuity || r.investedAtStart <= 0 ? '<span class="pill">n/a</span>' : `<span class="pill ${r.pDepleted < 0.05 ? 'good' : r.pDepleted < 0.2 ? 'caution' : 'bad'}">${pc(r.pDepleted, 0)}</span>`;
      return `<tr class="pick" data-id="${r.id}" tabindex="0" aria-selected="${state.selected === r.id}"><td><span class="name">${esc(r.short)}</span><span class="gloss">${esc(r.tagline)}</span></td>
        <td>${fanSpark(r, ymax, ess)}</td><td>${gbpk(r.firstYearIncome.likely)}</td><td>${gbpk(y.prudent)}</td><td><b>${gbpk(y.likely)}</b></td><td>${gbpk(y.upside)}</td>
        ${ess > 0 ? `<td><span class="pill ${sfClass(r.pShortfallAfterStatePension)}">${pc(r.pShortfallAfterStatePension, 0)}</span></td>` : ''}<td>${dry}</td><td>${gbpk(r.legacy.likely)}</td></tr>`;
    }).join('')}</tbody>`;
    $('board').querySelectorAll('tr.pick').forEach((tr) => {
      const go = () => selectStrategy(tr.dataset.id);
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
  }

  function renderFan() {
    const { h, results } = last;
    const r = results.find((x) => x.id === state.selected);
    const age = refAge();
    const y85 = r.byYear.find((b) => b.age === age)?.income ?? {};
    const ys = r.byYear.filter((b) => b.age <= 100);
    const a = css('--accent-ink');
    const ess = h.essentialSpending;
    const ds = [
      { label: 'upside', data: ys.map((b) => b.income.upside), borderColor: 'transparent', pointRadius: 0, fill: false },
      { label: 'prudent', data: ys.map((b) => b.income.prudent), borderColor: 'transparent', backgroundColor: rgba(a, 0.2), pointRadius: 0, fill: '-1' },
      { label: 'good', data: ys.map((b) => b.income.good), borderColor: 'transparent', pointRadius: 0, fill: false },
      { label: 'cautious', data: ys.map((b) => b.income.cautious), borderColor: 'transparent', backgroundColor: rgba(a, 0.38), pointRadius: 0, fill: '-1' },
      { label: 'likely', data: ys.map((b) => b.income.likely), borderColor: a, borderWidth: 2, pointRadius: 0, fill: false },
    ];
    if (ess > 0) ds.push({ label: 'essentials', data: ys.map(() => ess), borderColor: css('--ink-3'), borderDash: [5, 4], borderWidth: 1, pointRadius: 0, fill: false });
    const o = baseOptions({ xTitle: 'Your age' });
    o.plugins.tooltip.filter = (c) => ['upside', 'likely', 'prudent', 'essentials'].includes(c.dataset.label);
    o.plugins.tooltip.callbacks = {
      title: (it) => `Age ${it[0].label}`,
      label: (c) => ({ upside: 'Upside', likely: 'Likely', prudent: 'Prudent', essentials: 'Essentials' }[c.dataset.label] + '  ' + gbp(c.parsed.y)),
      footer: (it) => `alive in ${pc(ys[it[0].dataIndex].alive, 0)} of futures`,
    };
    chart('ch-fan', { type: 'line', data: { labels: ys.map((b) => b.age), datasets: ds }, options: o });
    $('fan-h').textContent = `${r.short}: likely ${gbpk(y85.likely)} a year at ${age}, 1 in 10 futures below ${gbpk(y85.prudent)}, 1 in 10 above ${gbpk(y85.upside)}.`;
    $('fan-key').innerHTML = `<span><i style="background:${rgba(a, 0.2)}"></i>8 in 10 futures</span><span><i style="background:${rgba(a, 0.38)}"></i>middle half</span><span><i style="background:${a};height:2px"></i>likely</span>${ess > 0 ? `<span><i style="border-top:1px dashed ${css('--ink-3')};height:0"></i>essentials ${gbpk(ess)}</span>` : ''}`;
    renderHero(r, age, y85);
    updateJourneyStage(r, h, ys);
    const ann = r.annuities.map((x) => `${gbp(x.purchase)} buys ${E.describeSpec(x.spec)} at ${gbp(x.income)} a year`).join('; ');
    $('fan-sub').textContent = `${ann ? ann + '. ' : ''}${gbp(r.investedAtStart)} stays invested. Income steps down where one partner dies and their State Pension stops.`;
  }

  // ---------- hero: the answer first ----------
  // Chances are written as tokens like "9 in 10", the page's one signature detail.
  const odds = (p) => (p >= 0.995 ? 'all but 1 in 200' : p >= 0.95 ? `${Math.round(p * 20)} in 20` : p <= 0.05 ? `${Math.max(0, Math.round(p * 20))} in 20` : `${Math.round(p * 10)} in 10`);
  const tok = (p, good = true) => `<span class="tok ${(good ? p : 1 - p) >= 0.85 ? 'good' : (good ? p : 1 - p) >= 0.65 ? 'caution' : 'bad'}">${odds(p)}</span>`;
  function renderHero(r, age, y) {
    const { h, results } = last;
    PP.tween($('hero-fig'), Math.round((y.likely ?? 0) / 100) * 100, (v) => gbp(Math.round(v / 100) * 100));
    $('hero-unit').textContent = `a year at ${age}`;
    const people = h.partner ? 'for the two of you' : 'for you';
    $('hero-lede').innerHTML = `The likely household income ${people} with <b>${esc(r.short.toLowerCase())}</b>, after tax and in today's money. In a bad run of markets (1 in 10) it is ${gbp(Math.round(y.prudent / 100) * 100)}; in a good one, ${gbp(Math.round(y.upside / 100) * 100)}.`;
    const items = [];
    if (h.essentialSpending > 0) items.push(`${tok(1 - r.pShortfallAfterStatePension)} futures cover your ${gbpk(h.essentialSpending)} essentials every year`);
    if (!r.allAnnuity && r.investedAtStart > 0) items.push(`${tok(1 - r.pDepleted)} keep money invested to the end`);
    items.push(`<span class="tok">${gbpk(r.firstYearIncome.likely)}</span> in the first year`);
    $('hero-odds').innerHTML = items.map((x) => `<span>${x}</span>`).join('');
    $('hero-strats').innerHTML = results.map((x) => `<button type="button" data-id="${x.id}" aria-pressed="${x.id === state.selected}">${esc(x.short)}</button>`).join('');
    $('hero-strats').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => selectStrategy(b.dataset.id)));
  }
  function syncHero() {
    for (const [hid, fid] of [['h-age', 'p-age'], ['h-pot', 'pot'], ['h-ess', 'essential']]) if (document.activeElement !== $(hid)) $(hid).value = $(fid).value;
  }
  for (const [hid, fid] of [['h-age', 'p-age'], ['h-pot', 'pot'], ['h-ess', 'essential']]) {
    $(hid).addEventListener('input', () => {
      const v = parseFloat($(hid).value);
      if (!isFinite(v) || (hid === 'h-age' && (v < 50 || v > 85))) return;
      setVal(fid, v);
      clearTimeout(syncHero.t);
      syncHero.t = setTimeout(() => { state.persona = 'custom'; renderPickers(); run(); }, 450);
    });
  }
  $('hero-yours').addEventListener('click', () => { $('yours').open = true; });

  // ---------- tools: one at a time ----------
  const TOOLS = [
    ['history', 'History', 'Every start year since 1900, and the safe maximum'],
    ['pots', 'Pot size', 'Same people, pots from £100k to £1m'],
    ['gilts', 'Gilts', 'Value, ranges and tax on a gilt you buy'],
    ['park', 'Parking cash', 'Savings, ISA or gilts for 1 to 5 years'],
    ['relief', 'Tax relief', 'How much more you can pay in'],
    ['detail', 'Annuities and more', 'Quotes, inflation, life expectancy, method'],
  ];
  function openTool(id, scroll) {
    if (!TOOLS.some(([k]) => k === id)) id = 'history';
    state.tool = id;
    document.querySelectorAll('section[data-tool]').forEach((el) => { el.hidden = el.dataset.tool !== id; });
    document.querySelectorAll('#toolbar button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === id)));
    if (scroll) $('tools').scrollIntoView({ behavior: PP.reduced ? 'auto' : 'smooth', block: 'start' });
    window.syncRail?.();
  }
  $('toolbar').innerHTML = TOOLS.map(([k, t, d]) => `<button type="button" role="tab" data-t="${k}" aria-selected="false"><b>${t}</b><span>${d}</span></button>`).join('');
  $('toolbar').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { openTool(b.dataset.t); save(); }));
  const TOOL_OF = { 'sec-backtest': 'history', 'sec-safemax': 'history', 'sec-pots': 'pots', 'sec-gilts': 'gilts', 'sec-park': 'park', 'sec-relief': 'relief', 'sec-detail': 'detail' };
  const toolFromHash = () => { const t = TOOL_OF[location.hash.slice(1)]; if (t) openTool(t); };
  window.addEventListener('hashchange', toolFromHash);

  function selectStrategy(id, scroll) {
    state.selected = id;
    save();
    document.querySelectorAll('#board tr.pick').forEach((tr) => tr.setAttribute('aria-selected', String(tr.dataset.id === id)));
    $('bt-option').value = id;
    renderFan();
    renderBacktest();
    document.querySelectorAll('#hero-strats button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === id)));
    if (scroll) document.querySelector(`#board tr[data-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // ---------- notes ----------
  function renderIdeas(list) {
    $('ideas').innerHTML = list.map((i, k) => `<article class="note"><span class="lbl">${esc(i.kicker)}</span><h3>${esc(i.headline)}</h3><p>${esc(i.body)}</p>${i.tryIt ? `<button type="button" data-k="${k}">${esc(i.tryIt.label)}</button>` : ''}</article>`).join('');
    $('ideas').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const t = list[+b.dataset.k].tryIt;
      if (t.regime) setRegime(t.regime);
      else if (t.fee != null) { setVal('fee', (t.fee * 100).toFixed(2)); markCustom(); run(); }
      else if (t.ageDelta) { setVal('p-age', num('p-age') + t.ageDelta); if ($('couple').checked) setVal('q-age', num('q-age') + t.ageDelta); markCustom(); run(); }
      else if (t.strategy) selectStrategy(t.strategy, true);
      else if (t.deepDive === 'gilts') openTool('gilts', true);
      else if (t.deepDive) { openTab(t.deepDive); openTool('detail', true); }
    }));
  }
  function markCustom() { state.persona = 'custom'; renderPickers(); }

  // ---------- pot matrix ----------
  function renderMatrix(m) {
    const { h } = last;
    const age = Math.max(h.person.age + 10, 75);
    const all = m.flatMap((r) => r.cells.map((c) => c.likely ?? 0));
    const max = Math.max(...all), min = Math.min(...all);
    const sp = h.person.statePension + (h.partner?.statePension ?? 0);
    const small = m[0].cells.map((c) => c.likely), big = m[m.length - 1].cells.map((c) => c.likely);
    const spread = (xs) => Math.max(...xs) - Math.min(...xs);
    $('mx-h').textContent = `At ${gbpk(m[0].pot)} the strategies sit within ${gbpk(spread(small))} of each other; at ${gbpk(m[m.length - 1].pot)} the gap is ${gbpk(spread(big))}. The bigger the pot, the more the choice matters.`;
    $('matrix-note').textContent = `Likely net household income at age ${age}, with the 1 in 10 bad outcome underneath. State Pension${h.partner ? 's' : ''} supply ${gbp(sp)} of every figure once paid.`;
    const ids = m[0].cells.map((c) => c.id);
    $('tbl-matrix').innerHTML = `<thead><tr><th>Strategy</th>${m.map((r) => `<th${r.pot === h.pensionPot ? ' style="color:var(--accent-ink)"' : ''}>${gbpk(r.pot)}</th>`).join('')}</tr></thead><tbody>${ids.map((id) => `<tr><td><span class="name">${esc(m[0].cells.find((c) => c.id === id).short)}</span></td>${m.map((r) => {
      const c = r.cells.find((x) => x.id === id);
      const t = max > min ? (c.likely - min) / (max - min) : 0;
      return `<td class="cell2" style="background:color-mix(in srgb, var(--accent) ${(3 + t * 27).toFixed(0)}%, var(--panel))"><b>${gbp(c.likely)}</b><span>prudent ${gbpk(c.prudent)}</span></td>`;
    }).join('')}</tr>`).join('')}</tbody>`;
  }

  // ---------- backtests ----------
  function renderBacktestOptions() {
    $('bt-option').innerHTML = last.strategies.map((o) => `<option value="${o.id}">${esc(o.short)}</option>`).join('');
    $('bt-option').value = state.selected;
  }
  function renderBacktest() {
    const { h, B, s, strategies } = last;
    const opt = strategies.find((o) => o.id === $('bt-option').value) ?? strategies[0];
    const bt = E.historicalBacktest(opt, h, B, { toAge: s.toAge });
    const measure = $('bt-measure').value;
    const n = Math.max(...bt.map((b) => b.income.length));
    const labels = Array.from({ length: n }, (_, t) => h.person.age + t);
    const bad = css('--bad'), a = css('--accent-ink'), grey = css('--grey');
    const inReg = (y) => state.regime === 'all' || E.REGIMES[state.regime].test(E.conditions(y));
    const ds = bt.map((b) => {
      const failed = b.depletedAge !== null, hit = inReg(b.startYear);
      return { label: String(b.startYear), data: measure === 'pot' ? b.pot : b.income, borderColor: failed ? rgba(bad, hit ? 0.85 : 0.3) : hit ? rgba(a, 0.5) : rgba(grey, 0.2), borderWidth: hit ? 1.3 : 1, pointRadius: 0, fill: false, failed, order: hit ? 0 : 1 };
    });
    const o = baseOptions({ xTitle: 'Your age', yTitle: measure === 'pot' ? 'Invested' : 'Net income' });
    o.interaction = { mode: 'nearest', intersect: false, axis: 'xy' };
    o.plugins.tooltip.callbacks = { title: (it) => `Retired in ${it[0].dataset.label}`, label: (c) => `Age ${c.label}  ${gbp(c.parsed.y)}${c.dataset.failed ? '  ran out' : ''}` };
    chart('ch-backtest', { type: 'line', data: { labels, datasets: ds }, options: o });
    const failed = bt.filter((b) => b.depletedAge !== null);
    const reg = bt.filter((b) => inReg(b.startYear)), regFail = reg.filter((b) => b.depletedAge !== null);
    const worst = [...bt].sort((x, y) => x.minIncome - y.minIncome)[0];
    $('bt-h').textContent = `${opt.short} lasted to ${s.toAge} in ${bt.length - failed.length} of ${bt.length} start years${state.regime !== 'all' ? `, and ${reg.length - regFail.length} of ${reg.length} that started ${E.REGIMES[state.regime].short.toLowerCase()}` : ''}.`;
    $('bt-figs').innerHTML = [
      ['Ran out', failed.length ? `${failed.length}` : 'none', failed.length ? `first ${failed.slice(0, 3).map((f) => f.startYear).join(', ')}` : 'every start year lasted'],
      ['Earliest failure', failed.length ? `age ${Math.min(...failed.map((f) => f.depletedAge))}` : 'n/a', 'red lines'],
      ['Lowest income', gbpk(worst.minIncome), `retired ${worst.startYear}`],
    ].map(([l, v, sub]) => `<div class="cell"><span class="lbl">${l}</span><span class="val">${v}</span><span class="sub">${sub}</span></div>`).join('');
  }
  function renderSafeMax() {
    const { h, B, s } = last;
    const sm = E.safeMaxByStartYear(h, B, { toAge: s.toAge, fee: s.fee });
    const rate = num('smax-rate') / 100;
    $('smax-val').textContent = pc(rate);
    const inReg = (y) => state.regime === 'all' || E.REGIMES[state.regime].test(E.conditions(y));
    const sorted = [...sm].sort((x, y) => x.rate - y.rate);
    const reg = sm.filter((x) => inReg(x.startYear)).map((x) => x.rate).sort((x, y) => x - y);
    const med = (xs) => xs[xs.length >> 1];
    $('sm-h').textContent = `Worst start ${sorted[0].startYear} allowed ${pc(sorted[0].rate, 2)}; the middle start year ${pc(med(sorted.map((x) => x.rate)), 1)}${state.regime !== 'all' ? `; ${E.REGIMES[state.regime].short.toLowerCase()} starts ${pc(med(reg), 1)}` : ''}. ${sm.filter((x) => x.rate < rate).length} of ${sm.length} fall below ${pc(rate)}.`;
    const o = baseOptions({ yMoney: false, xTitle: 'Year retirement started', legend: true });
    o.scales.y.ticks.callback = (v) => pc(v, 0);
    o.plugins.tooltip.callbacks = { title: (it) => `Retired in ${it[0].label}`, label: (c) => (c.dataset.type === 'line' ? `Comparing with ${pc(c.parsed.y)}` : `Safe maximum ${pc(c.parsed.y, 2)}`) };
    chart('ch-safemax', {
      type: 'bar',
      data: {
        labels: sm.map((x) => x.startYear),
        datasets: [
          { type: 'line', label: `${pc(rate)} line`, data: sm.map(() => rate), borderColor: css('--ink-2'), borderDash: [5, 4], borderWidth: 1, pointRadius: 0 },
          { label: state.regime === 'all' ? 'Start year' : `Started ${E.REGIMES[state.regime].short.toLowerCase()}`, data: sm.map((x) => (inReg(x.startYear) ? x.rate : null)), backgroundColor: css('--accent'), borderRadius: 2, grouped: false },
          ...(state.regime === 'all' ? [] : [{ label: 'Other years', data: sm.map((x) => (inReg(x.startYear) ? null : x.rate)), backgroundColor: rgba(css('--grey'), 0.4), borderRadius: 2, grouped: false }]),
        ],
      },
      options: o,
    });
  }

  // ---------- tabs ----------
  function openTab(t) {
    state.tab = t;
    document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
    document.querySelectorAll('.tabpanel').forEach((p) => { p.hidden = p.id !== 'tab-' + t; });
    renderTab();
  }
  document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => { openTab(b.dataset.tab); save(); }));
  function renderTab() {
    if (!last) return;
    ({ annuities: renderAnnuities, inflation: renderInflation, longevity: renderLongevity, all: renderAllOptions, method: renderHistorySummary })[state.tab]?.();
  }

  const SPEC_KEYS = Object.keys(E.SPECS);
  $('qt-spec').innerHTML = SPEC_KEYS.map((k) => `<option value="${k}">${esc(E.describeSpec(E.SPECS[k]))}</option>`).join('');
  $('qt-add').addEventListener('click', () => {
    const h = E.withDefaults(readHousehold());
    let income = num('qt-income'), provider = 'Your quote';
    const parsed = E.parseQuoteText($('qt-paste').value);
    if (!income && parsed.length) { const best = parsed.reduce((x, y) => (y.annualIncome > x.annualIncome ? y : x)); income = best.annualIncome; provider = best.provider; }
    if (!income) { $('qt-status').textContent = 'Enter the yearly income from a quote, or paste the results list.'; return; }
    const spec = E.SPECS[$('qt-spec').value];
    if (spec.life === 'joint' && !h.partner) { $('qt-status').textContent = 'That is a joint-life product. Add a partner under "Make it yours" first.'; return; }
    quotes = quotes.filter((q) => q.key !== $('qt-spec').value);
    quotes.push({ key: $('qt-spec').value, spec, purchase: h.pensionPot * (1 - h.tfcPct), lives: { age: h.person.age, spouseAge: h.partner?.age ?? h.person.age - 3 }, annualIncome: income, provider });
    $('qt-status').textContent = `Using ${provider}: ${gbp(income)} a year for ${E.describeSpec(spec)}${parsed.length ? ` (best of ${parsed.length} pasted)` : ''}.`;
    renderMarket(); run();
  });
  $('qt-clear').addEventListener('click', () => { quotes = []; $('qt-status').textContent = 'Back to model rates.'; renderMarket(); run(); });

  function renderAnnuities() {
    const { h, B } = last;
    const P = h.person, Q = h.partner;
    const purchase = h.pensionPot * (1 - h.tfcPct);
    const lives = { age: P.age, spouseAge: Q?.age ?? P.age - 3 };
    const rows = SPEC_KEYS.filter((k) => Q || E.SPECS[k].life !== 'joint').map((k) => ({ k, spec: E.SPECS[k], income: E.annuityIncome(purchase, E.SPECS[k], lives, B) }));
    const level = rows.find((r) => r.k === 'singleLevel').income, max = Math.max(...rows.map((r) => r.income));
    const cpi = rows.find((r) => r.k === 'singleCPI').income;
    const quoted = new Set(quotes.map((q) => q.key));
    $('ann-h').textContent = `${gbp(purchase)} buys ${gbp(level)} a year level, or ${gbp(cpi)} linked to CPI: protection from inflation costs ${pc(1 - cpi / level, 0)} of the starting income.`;
    $('tbl-annuities').innerHTML = `<thead><tr><th>Product, age ${P.age}${Q ? ` and ${Q.age}` : ''}</th><th>A year</th><th>A month</th><th>Per £100k</th><th>vs level single</th><th>Source</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(E.describeSpec(r.spec))}</td>
      <td><svg width="90" height="8" aria-hidden="true" style="vertical-align:middle;margin-right:8px"><rect x="0" y="0" width="${((r.income / max) * 90).toFixed(1)}" height="8" rx="2" fill="${css('--accent')}"></rect></svg>${gbp(r.income)}</td>
      <td>${gbp(r.income / 12)}</td><td>${gbp((r.income / purchase) * 100000)}</td><td>${r.k === 'singleLevel' ? 'base' : pc(r.income / level - 1)}</td>
      <td>${quoted.has(r.k) ? '<span class="pill good">your quote</span>' : quotes.length ? '<span class="pill caution">scaled to quote</span>' : '<span class="pill">live model</span>'}</td></tr>`).join('')}</tbody>`;
  }

  function renderInflation() {
    const { h, B } = last;
    const inf = num('infl') / 100;
    $('infl-val').textContent = pc(inf);
    const ip = E.inflationProtection(h, B, { life: h.partner ? 'joint' : 'single', survivorPct: 0.5, inflationRates: [inf] });
    const P = h.person;
    const labels = Array.from({ length: Math.min(36, 101 - P.age) }, (_, t) => P.age + t);
    const colors = { level: css('--amber'), fixed: css('--grey'), cpi: css('--accent-ink') };
    const ds = ['level', 'fixed', 'cpi'].map((kind) => {
      const p = ip.products.find((x) => x.spec.escalation.kind === kind);
      const g = { level: 0, fixed: 0.03, cpi: inf }[kind];
      return { label: p.name, data: labels.map((_, t) => (p.income * Math.pow(1 + g, t)) / Math.pow(1 + inf, t)), borderColor: colors[kind], backgroundColor: colors[kind], borderWidth: 2, pointRadius: 0 };
    });
    const o = baseOptions({ yTitle: "Today's money", legend: true });
    o.plugins.tooltip.callbacks = { title: (it) => `Age ${it[0].label}`, label: (c) => `${c.dataset.label}  ${gbp(c.parsed.y)}` };
    chart('ch-inflation', { type: 'line', data: { labels, datasets: ds }, options: o });
    const S = E.longevitySummary(P).curve;
    const sc = ip.scenarios[0];
    const cpiRow = sc.rows.find((r) => /CPI/.test(r.name));
    $('inf-h').textContent = `At ${pc(inf)} inflation the CPI-linked version pays more each year from ${cpiRow.crossAge ?? 'never'} and catches up in total by ${cpiRow.breakEvenRealAge ?? 'after 115'}${cpiRow.breakEvenRealAge ? `, an age ${pc(S[cpiRow.breakEvenRealAge - P.age] ?? 0, 0)} of people like you reach` : ''}.`;
    $('tbl-breakeven').innerHTML = `<thead><tr><th>At ${pc(inf)} inflation</th><th>Starts</th><th>vs level</th><th>Pays more from</th><th>Catches up by</th><th>Chance alive then</th><th>Worth at ${P.age + 20}</th></tr></thead><tbody>${sc.rows.map((r, i) => {
      const be = r.breakEvenRealAge, pa = be ? S[be - P.age] : null;
      return `<tr><td>${esc(r.name)}</td><td>${gbp(r.startIncome)}</td><td>${i ? pc(ip.costOfProtection[i].vsLevel) : 'base'}</td><td>${i ? r.crossAge ?? 'never' : ''}</td><td>${i ? be ?? 'after 115' : ''}</td><td>${i ? (pa != null ? `<span class="pill ${pa > 0.5 ? 'good' : pa > 0.25 ? 'caution' : 'bad'}">${pc(pa, 0)}</span>` : '<span class="pill bad">under 1%</span>') : ''}</td><td>${gbp(r.real[P.age + 20])}</td></tr>`;
    }).join('')}</tbody>`;
  }

  function renderLongevity() {
    const { h } = last;
    const P = h.person, Q = h.partner;
    const lp = E.longevitySummary(P), lq = Q ? E.longevitySummary(Q) : null, joint = Q ? E.jointSummary(P, Q) : null;
    $('lon-h').textContent = Q
      ? `On average you live to ${lp.lifeExpectancy.toFixed(0)}, but there is a 1 in 10 chance one of you is still alive when you would be ${(P.age + joint.lastSurvivorOneInTenYears).toFixed(0)}.`
      : `On average you live to ${lp.lifeExpectancy.toFixed(0)}, with a 1 in 10 chance of reaching ${lp.oneInTen.toFixed(0)}.`;
    $('found-figs').innerHTML = [
      ['You, average', lp.lifeExpectancy.toFixed(0), 'ONS 2022-based'],
      ['You, 1 in 10', lp.oneInTen.toFixed(0), 'reach this age'],
      lq && ['Partner, average', lq.lifeExpectancy.toFixed(0), `now ${Q.age}`],
      joint && ['Either of you, 1 in 10', (P.age + joint.lastSurvivorOneInTenYears).toFixed(0), 'in your years'],
    ].filter(Boolean).map(([l, v, sub]) => `<div class="cell"><span class="lbl">${l}</span><span class="val">${v}</span><span class="sub">${sub}</span></div>`).join('');
    const n = Math.min(45, 106 - P.age);
    const labels = Array.from({ length: n + 1 }, (_, t) => P.age + t);
    const ds = [{ label: 'You', data: lp.curve.slice(0, n + 1), borderColor: css('--accent-ink'), backgroundColor: css('--accent-ink'), borderWidth: 2, pointRadius: 0 }];
    if (Q) {
      ds.push({ label: `Partner (now ${Q.age})`, data: lq.curve.slice(0, n + 1), borderColor: css('--amber'), backgroundColor: css('--amber'), borderWidth: 2, pointRadius: 0 });
      ds.push({ label: 'At least one of you', data: joint.curve.slice(0, n + 1), borderColor: css('--grey'), backgroundColor: css('--grey'), borderWidth: 2, pointRadius: 0, borderDash: [5, 4] });
    }
    const o = baseOptions({ yMoney: false, xTitle: 'Your age', legend: true });
    o.scales.y.max = 1; o.scales.y.ticks.callback = (v) => pc(v, 0);
    o.plugins.tooltip.callbacks = { title: (it) => `When you are ${it[0].label}`, label: (c) => `${c.dataset.label}  ${pc(c.parsed.y, 0)} alive` };
    chart('ch-survival', { type: 'line', data: { labels, datasets: ds }, options: o });
  }

  function renderAllOptions() {
    const { h, B, s, paths } = last;
    const sub = paths.filter((_, i) => i % 2 === 0);
    const opts = E.defaultOptions(h).map((o) => (o.drawdown ? { ...o, drawdown: { ...o.drawdown, fee: s.fee } } : o));
    const res = opts.map((o) => ({ ...E.simulateOption(o, h, sub, B, { statePensionUprating: s.spPolicy }).summary, group: o.group }));
    const age = refAge();
    let group = null;
    $('tbl-compare').innerHTML = `<thead><tr><th>Option</th><th>Year 1</th><th>Prudent ${age}</th><th>Likely ${age}</th><th>Upside ${age}</th><th>Below essentials</th><th>Leaves</th></tr></thead><tbody>${res.map((r) => {
      const y = r.byYear.find((b) => b.age === age)?.income ?? {};
      const head = r.group !== group ? `<tr class="group"><td colspan="7">${esc(r.group)}</td></tr>` : '';
      group = r.group;
      return `${head}<tr><td>${esc(r.name)}</td><td>${gbpk(r.firstYearIncome.likely)}</td><td>${gbpk(y.prudent)}</td><td>${gbpk(y.likely)}</td><td>${gbpk(y.upside)}</td><td><span class="pill ${sfClass(r.pShortfallAfterStatePension)}">${pc(r.pShortfallAfterStatePension, 0)}</span></td><td>${gbpk(r.legacy.likely)}</td></tr>`;
    }).join('')}</tbody>`;
  }

  function renderHistorySummary() {
    const x = E.summariseHistory(E.historyFrom(1900));
    $('history-summary').textContent = `${x.years.replace('-', ' to ')}: UK equities returned ${pc(x.equityReal)} a year above inflation, gilts ${pc(x.bondsReal)}, cash ${pc(x.cashReal)}; inflation averaged ${pc(x.inflation)}. Worst equity year ${x.worstEquityYear.year} (${pc(x.worstEquityYear.equity, 0)}), worst gilt year ${x.worstBondYear.year} (${pc(x.worstBondYear.bonds, 0)}), highest inflation ${x.highestInflationYear.year} (${pc(x.highestInflationYear.inflation, 0)}). Market data fetched ${new Date(NOW.fetched).toLocaleString('en-GB')}.`;
  }


  // ---------- gilt calculator ----------
  const G = { mode: 'growth', shift: 0, show: 'total', lookback: 10, infl: 'implied', real: false, measure: 'value', series: 'aim', mat: 'all', sortKey: 'maturity', sortDir: 1, closePer: '1m', closeMode: 'both' };
  const G_AMOUNTS = [10000, 25000, 50000, 100000, 250000];
  const G_SHIFTS = [-200, -150, -100, -50, 0, 50, 100, 150, 200];
  const G_DEFAULT = { growth: 'Treasury 0.375% 2030', income: 'Treasury 4.125% 2029' };
  const bpLabel = (bp) => (bp === 0 ? 'No change' : `${bp > 0 ? '+' : ''}${bp}bp`);
  const fmtDate = (s, long) => new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', long ? { day: 'numeric', month: 'short', year: 'numeric' } : { month: 'short', year: '2-digit' });
  const giltByName = (n) => E.GILTS.find((g) => g.name === n);
  function giltList(includeName) {
    const today = new Date().toISOString().slice(0, 10);
    return E.GILTS.filter((g) => g.maturity > today && (
      G.series === 'all' || g.name === includeName || (G.mode === 'growth' ? g.coupon < E.LOW_COUPON : g.coupon >= E.HIGH_COUPON)
    )).sort((a, b) => a.maturity.localeCompare(b.maturity));
  }
  function setupGilts(keep, pickName) {
    document.querySelectorAll('#g-mode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === G.mode)));
    document.querySelectorAll('.g-growth').forEach((el) => { el.hidden = G.mode !== 'growth'; });
    document.querySelectorAll('.g-income').forEach((el) => { el.hidden = G.mode !== 'income'; });
    const prev = pickName || $('g-gilt').value, list = giltList(pickName || (keep ? prev : null));
    $('g-gilt').innerHTML = list.map((g) => `<option value="${esc(g.name)}">${esc(g.name.replace('Treasury ', ''))} · price ${g.price.toFixed(2)} · yield ${pc(g.quotedYield, 2)}</option>`).join('');
    $('g-gilt').value = (pickName || keep) && list.some((g) => g.name === prev) ? prev : G_DEFAULT[G.mode];
    $('g-asof').textContent = new Date(E.GILT_PRICES_AS_OF).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    fillHorizon();
  }
  let gSeriesCache = { key: '', rows: [] };
  function renderGiltSeries(selectedName, settle, amount, taxRate, other) {
    document.querySelectorAll('#g-series button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === G.series)));
    document.querySelectorAll('#g-mat button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === G.mat)));
    const ck = `${settle.toISOString().slice(0, 10)}|${G.mode}|${G.mode === 'growth' ? taxRate : other}|${G.series}|${G.mat}|${G.mode === 'income' ? amount : 100000}`;
    const rows = gSeriesCache.key === ck ? gSeriesCache.rows : (gSeriesCache = { key: ck, rows: E.giltPricingSeries({ settle, mode: G.mode, taxRate, otherIncome: other, series: G.series, maturity: G.mat, amount: G.mode === 'income' ? amount : 100000 }) }).rows;
    const isLinker = G.series === 'linkers';
    const validKeys = isLinker
      ? ['maturity', 'coupon', 'cleanPrice', 'realYield', 'years']
      : (G.mode === 'growth'
        ? ['maturity', 'coupon', 'cleanPrice', 'dirtyPrice', 'grossYield', 'netYield', 'savingsEquiv', 'duration']
        : ['maturity', 'coupon', 'cleanPrice', 'dirtyPrice', 'grossYield', 'netYield', 'annualCoupon', 'duration']);
    if (!validKeys.includes(G.sortKey)) { G.sortKey = 'maturity'; G.sortDir = 1; }
    const sorted = [...rows].sort((a, b) => {
      const av = a[G.sortKey], bv = b[G.sortKey];
      const cmp = typeof av === 'string' ? av.localeCompare(bv) : (av - bv);
      return cmp !== 0 ? cmp * G.sortDir : a.maturity.localeCompare(b.maturity);
    });
    const modeDesc = isLinker ? 'index-linked gilts' : (G.series === 'all' ? 'conventional gilts' : (G.mode === 'growth' ? 'low-coupon gilts' : 'high-coupon gilts'));
    $('g-series-meta').textContent = `${sorted.length} ${modeDesc} · ${isLinker ? 'real yields above RPI' : 'tap any row to inspect below'}`;
    const th = (key, label) => {
      const on = G.sortKey === key;
      return `<th class="sort${on ? ' on' : ''}" data-sort="${key}">${label}${on ? (G.sortDir > 0 ? ' ↑' : ' ↓') : ''}</th>`;
    };
    const cols = isLinker
      ? [th('maturity', 'Gilt'), th('coupon', 'Coupon'), th('cleanPrice', 'Clean'), th('realYield', 'Real yield'), th('years', 'Term')]
      : (G.mode === 'growth'
        ? [th('maturity', 'Gilt'), th('coupon', 'Coupon'), th('cleanPrice', 'Clean'), th('dirtyPrice', 'Dirty'), th('grossYield', 'Gross yield'), th('netYield', 'After tax'), th('savingsEquiv', 'Savings equiv.'), th('duration', 'Duration')]
        : [th('maturity', 'Gilt'), th('coupon', 'Coupon'), th('cleanPrice', 'Clean'), th('dirtyPrice', 'Dirty'), th('grossYield', 'Gross yield'), th('netYield', 'After tax'), th('annualCoupon', 'Annual coupon'), th('duration', 'Duration')]);
    const body = !sorted.length
      ? `<tr><td colspan="${cols.length}" style="text-align:center;color:var(--ink-3);padding:16px">No gilts in this maturity range.</td></tr>`
      : sorted.map((r) => {
        if (isLinker) {
          const ry = `${r.realYield >= 0 ? '+' : ''}${pc(r.realYield, 2)}`;
          return `<tr><td><span class="name">${esc(r.shortName)}</span><span class="gloss">${fmtDate(r.maturity, true)}</span></td><td>${pc(r.coupon, 3)}</td><td class="g-px">${r.cleanPrice.toFixed(2)}</td><td class="g-eq">${ry}<span class="gloss">above RPI</span></td><td>${r.years.toFixed(1)}y</td></tr>`;
        }
        const sel = r.name === selectedName;
        const parStr = `${r.pullToPar >= 0 ? '+' : '−'}${Math.abs(r.pullToPar).toFixed(2)} to 100`;
        const parCls = r.pullToPar > 0.5 ? 'g-up' : (r.pullToPar < -0.5 ? 'g-dn' : '');
        const col7 = G.mode === 'growth'
          ? `<td class="g-eq">${pc(r.savingsEquiv, 2)}<span class="gloss">${taxRate > 0 ? `at ${pc(taxRate, 0)} tax` : 'at 0% tax'}</span></td>`
          : `<td><b>${gbp(r.annualCoupon)}</b><span class="gloss">on ${gbpk(amount)}</span></td>`;
        return `<tr class="pick" data-gilt="${esc(r.name)}" aria-selected="${sel}"><td><span class="name">${esc(r.shortName)}</span><span class="gloss">${fmtDate(r.maturity, true)} · ${r.years.toFixed(1)}y</span></td><td>${pc(r.coupon, 3)}</td><td class="g-px">${r.cleanPrice.toFixed(2)}<span class="gloss ${parCls}">${parStr}</span></td><td>${r.dirtyPrice.toFixed(2)}<span class="gloss">+${r.accrued.toFixed(2)} acc.</span></td><td>${pc(r.grossYield, 2)}</td><td>${pc(r.netYield, 2)}${G.mode === 'growth' ? `<span class="gloss">${pc(r.taxFreeShare, 0)} CGT-free</span>` : ''}</td>${col7}<td>${r.duration.toFixed(1)}y</td></tr>`;
      }).join('');
    $('tbl-gseries').innerHTML = `<thead><tr>${cols.join('')}</tr></thead><tbody>${body}</tbody>`;
    $('tbl-gseries').querySelectorAll('th.sort').forEach((el) => el.addEventListener('click', () => {
      const k = el.dataset.sort;
      if (G.sortKey === k) G.sortDir = -G.sortDir;
      else { G.sortKey = k; G.sortDir = ['maturity', 'cleanPrice', 'dirtyPrice', 'duration', 'years'].includes(k) ? 1 : -1; }
      renderGiltSeries(selectedName, settle, amount, taxRate, other);
    }));
    $('tbl-gseries').querySelectorAll('tr.pick[data-gilt]').forEach((tr) => tr.addEventListener('click', () => {
      const name = tr.dataset.gilt;
      G.shift = 0; $('g-bp').value = ''; $('g-sell').value = '';
      if (![...$('g-gilt').options].some((o) => o.value === name)) setupGilts(true, name);
      else { $('g-gilt').value = name; fillHorizon(); }
      renderGilts();
    }));
  }
  function renderGiltClosing(g) {
    document.querySelectorAll('#g-close-per button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === G.closePer)));
    document.querySelectorAll('#g-close-mode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === G.closeMode)));
    const hist = E.giltClosingHistory(g, { period: G.closePer });
    const rows = hist.rows;
    const short = g.name.replace(/^Treasury\s+/i, '');
    $('g-close-lbl').innerHTML = `Closing prices &amp; yield moves<span>${esc(short)} · clean price per £100</span>`;
    if (!rows.length) {
      $('g-close-meta').textContent = 'No closing history available yet.';
      $('tbl-gclose').innerHTML = '';
      return;
    }
    const { latest, high, low, periodChange, periodChangePct, periodYieldBp, observedCount, curveCount } = hist;
    const sgn = (x) => (x > 0.0005 ? '+' : (x < -0.0005 ? '−' : ''));
    const bpSgn = (x) => (Math.round(x) > 0 ? '+' : (Math.round(x) < 0 ? '−' : ''));
    $('g-close-meta').textContent = `Last ${latest.price.toFixed(2)} · ${pc(latest.yield, 2)} (${fmtDate(latest.date, true)}) · ${sgn(periodChange)}${Math.abs(periodChange).toFixed(2)} (${bpSgn(periodYieldBp)}${Math.abs(Math.round(periodYieldBp))}bp) · High ${high.price.toFixed(2)} · Low ${low.price.toFixed(2)}`;
    const a = css('--accent-ink'), grey = css('--grey'), amber = css('--amber'), good = css('--good'), bad = css('--bad');
    const firstObsIdx = rows.findIndex((r) => r.source === 'observed');
    const obsData = rows.map((r) => (r.source === 'observed' ? r.price : null));
    const curveData = rows.map((r, i) => (r.source === 'curve' || (curveCount > 0 && i === firstObsIdx) ? r.price : null));
    const yieldPct = rows.map((r) => +(r.yield * 100).toFixed(3));
    const yieldBp = rows.map((r) => Math.round(r.yieldChangeBp * 10) / 10);
    const labels = rows.map((r) => new Date(r.date + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
    const ptR = rows.length <= 25 ? 3 : 0;
    const blueGrad = (ctx) => {
      const ch = ctx.chart, { chartArea } = ch;
      if (!chartArea) return rgba(a, 0.16);
      const g2 = ch.ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
      g2.addColorStop(0, rgba(a, 0.22));
      g2.addColorStop(1, rgba(a, 0.0));
      return g2;
    };
    const isBp = G.closeMode === 'bp';
    const ds = [];
    if (isBp) {
      ds.push({
        type: 'bar',
        label: 'Daily yield move (bp)',
        data: yieldBp,
        yAxisID: 'y',
        backgroundColor: yieldBp.map((x) => (x > 0 ? rgba(bad, 0.72) : rgba(good, 0.72))),
        borderRadius: 4,
        maxBarThickness: 14,
      });
      ds.push({
        type: 'line',
        label: 'Yield %',
        data: yieldPct,
        yAxisID: 'yYield',
        borderColor: amber,
        borderWidth: 2,
        pointRadius: ptR ? 2.2 : 0,
        pointHoverRadius: 4,
        pointBackgroundColor: css('--panel-solid') || '#ffffff',
        pointBorderColor: amber,
        pointBorderWidth: 1.8,
        fill: false,
        tension: 0.2,
      });
    } else {
      if (curveCount > 0) ds.push({ label: 'BoE curve-implied', data: curveData, yAxisID: 'y', borderColor: grey, borderWidth: 1.6, borderDash: [4, 3], pointRadius: 0, fill: false, tension: 0.2, spanGaps: false });
      if (observedCount > 0) ds.push({ label: 'Observed close', data: obsData, yAxisID: 'y', borderColor: a, backgroundColor: blueGrad, borderWidth: 2.3, pointRadius: ptR, pointHoverRadius: 5, pointBackgroundColor: css('--panel-solid') || '#ffffff', pointBorderColor: a, pointBorderWidth: 2, fill: true, tension: 0.22, spanGaps: false });
      ds.push({
        label: 'Yield %',
        data: yieldPct,
        yAxisID: 'yYield',
        borderColor: amber,
        borderWidth: 1.9,
        pointRadius: 0,
        pointHoverRadius: 4,
        fill: false,
        tension: 0.2,
      });
    }
    const oc = baseOptions({ xTitle: '', yTitle: isBp ? 'Daily yield move (bp)' : 'Clean close', yMoney: false, legend: false });
    oc.scales.y.beginAtZero = isBp;
    oc.scales.y.ticks.callback = (v) => (isBp ? `${v > 0 ? '+' : ''}${Math.round(v)}bp` : Number(v).toFixed(2));
    oc.scales.yYield = {
      position: 'right',
      beginAtZero: false,
      grid: { drawOnChartArea: false },
      ticks: {
        color: amber,
        font: { family: css('--font-num'), size: 11 },
        callback: (v) => `${Number(v).toFixed(2)}%`,
      },
      title: { display: true, text: 'Yield %', color: amber, font: { family: css('--font-ui'), size: 11, weight: '600' } },
    };
    oc.plugins.tooltip.filter = (t) => (!isBp ? !(t.datasetIndex === 0 && curveCount > 0 && t.dataIndex === firstObsIdx) : true);
    oc.plugins.tooltip.callbacks = {
      title: (it) => fmtDate(rows[it[0].dataIndex].date, true),
      label: (c) => {
        const r = rows[c.dataIndex];
        const bp = Math.round(r.yieldChangeBp);
        const bpStr = bp === 0 ? '0bp' : `${bp > 0 ? '+' : '−'}${Math.abs(bp)}bp`;
        if (c.dataset.label === 'Yield %') return `Yield: ${pc(r.yield, 2)} (${bpStr})`;
        if (c.dataset.label === 'Daily yield move (bp)') return `Yield move: ${bpStr} · close ${r.price.toFixed(2)}`;
        const ch = Math.abs(r.change) < 0.005 ? '0.00' : `${r.change > 0 ? '+' : '−'}${Math.abs(r.change).toFixed(2)}`;
        return `${r.source === 'observed' ? 'Observed' : 'BoE curve'} close: ${r.price.toFixed(2)} (${ch})`;
      },
    };
    chart('ch-gclose', { type: isBp ? 'bar' : 'line', data: { labels, datasets: ds }, options: oc });
    $('g-close-key').innerHTML = isBp
      ? `<span><i style="background:${good}"></i>yield down (price up)</span><span><i style="background:${bad}"></i>yield up (price down)</span><span><i style="background:${amber};height:2px"></i>yield % (right axis)</span>`
      : (observedCount > 0 ? `<span><i style="background:${a};height:2px"></i>observed close (${observedCount})</span>` : '')
        + (curveCount > 0 ? `<span><i style="background:transparent;border-top:2px dashed ${grey};height:0;vertical-align:3px"></i>BoE curve (${curveCount})</span>` : '')
        + `<span><i style="background:${amber};height:2px"></i>yield % (right axis)</span>`;
    const rev = [...rows].reverse();
    $('tbl-gclose').innerHTML = `<thead><tr><th>Date</th><th>Clean close</th><th>Day chg</th><th>Yield</th><th>Yield chg</th><th>Source</th></tr></thead><tbody>${rev.map((r, i) => {
      const chCls = r.change > 0.005 ? 'g-up' : (r.change < -0.005 ? 'g-dn' : '');
      const chTxt = Math.abs(r.change) < 0.005 ? '0.00' : `${r.change > 0 ? '+' : '−'}${Math.abs(r.change).toFixed(2)}`;
      const bp = Math.round(r.yieldChangeBp);
      const bpTxt = bp === 0 ? '0bp' : `${bp > 0 ? '+' : '−'}${Math.abs(bp)}bp`;
      const bpCls = bp > 0 ? 'g-dn' : (bp < 0 ? 'g-up' : '');
      const src = r.source === 'observed' ? '<span class="g-src obs">Observed</span>' : '<span class="g-src">BoE curve</span>';
      return `<tr class="${i === 0 ? 'hit' : ''}"><td>${fmtDate(r.date, true)}</td><td class="g-px">${r.price.toFixed(2)}</td><td class="${chCls}">${chTxt}</td><td>${pc(r.yield, 2)}</td><td class="${bpCls}">${bpTxt}</td><td>${src}</td></tr>`;
    }).join('')}</tbody>`;
  }
  function fillHorizon() {
    const g = giltByName($('g-gilt').value), settle = E.settlementDate(new Date());
    const opts = [];
    for (let y = 1; ; y++) {
      const t = new Date(settle); t.setUTCFullYear(t.getUTCFullYear() + y);
      const iso = t.toISOString().slice(0, 10);
      if (iso >= g.maturity) break;
      opts.push([iso, `${y} year${y > 1 ? 's' : ''} (${fmtDate(iso, true)})`]);
    }
    opts.push([g.maturity, `Maturity (${fmtDate(g.maturity, true)})`]);
    const prev = $('g-horizon').selectedIndex;
    $('g-horizon').innerHTML = opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
    $('g-horizon').selectedIndex = prev >= 0 && prev < opts.length - 1 ? prev : Math.min(1, opts.length - 1);
  }
  function renderAmountChips() {
    const a = num('g-amount');
    $('g-amounts').innerHTML = G_AMOUNTS.map((v) => `<button type="button" data-a="${v}" aria-pressed="${a === v}">${gbpk(v)}</button>`).join('');
    $('g-amounts').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { setVal('g-amount', b.dataset.a); renderGilts(); }));
  }
  function renderGilts() {
    const g = giltByName($('g-gilt').value);
    if (!g) return;
    renderAmountChips();
    const settle = E.settlementDate(new Date());
    const amount = Math.max(1000, num('g-amount'));
    const taxRate = parseFloat($('g-tax').value), other = num('g-other');
    renderGiltSeries(g.name, settle, amount, taxRate, other);
    const h = E.giltHolding(g, amount, G.mode === 'growth' ? { settle, taxRate } : { settle, otherIncome: other });
    const horizon = $('g-horizon').value;
    const gain = h.nominal - amount;
    const coupons = h.grossIncome;
    const freeShare = Math.max(0, gain) / (Math.max(0, gain) + coupons || 1);
    const thisYear = h.flows.filter((f) => f.taxYear === h.flows[0].taxYear);
    const yearGross = thisYear.reduce((a, f) => a + f.gross, 0), yearTax = thisYear.reduce((a, f) => a + f.tax, 0);
    const annualGross = h.nominal * g.coupon;

    // headline and KPIs
    let kpis;
    if (G.mode === 'growth') {
      const eq = taxRate > 0 ? h.netYield / (1 - taxRate) : h.netYield;
      $('g-h').textContent = `${gbp(amount)} in ${g.name} grows to ${gbp(h.nominal)} by ${fmtDate(g.maturity, true)}, and ${pc(freeShare, 0)} of what it makes is a tax-free gain. After ${pc(taxRate, 0)} tax it yields ${pc(h.netYield, 2)} a year, like a savings account paying ${pc(eq, 2)}.`;
      $('g-sub').textContent = `Buying at ${g.price.toFixed(2)} (plus ${h.accrued.toFixed(3)} accrued interest) for settlement ${fmtDate(h.settle, true)}. The small coupon is taxed as savings income; the rise to 100 at maturity is free of Capital Gains Tax.`;
      kpis = [
        ['You hold', gbp(h.nominal), 'nominal, repaid at 100'],
        ['Every 6 months', `${gbp(h.couponEvery6Months)}`, `${gbp(h.flows[0]?.net)} after tax`],
        ['Tax-free gain', gbp(gain), `by ${fmtDate(g.maturity, true)}`],
        ['Yield before tax', pc(h.yield, 2), `duration ${h.duration.toFixed(1)} years`],
        ['After tax', pc(h.netYield, 2), taxRate > 0 ? `savings rate to match ${pc(eq, 2)}` : 'no tax at 0%'],
      ];
    } else {
      const room = E.savingsAllowance(other), next = E.savingsAllowance(other * 1.025);
      const plan = E.incomePlan(g, other, settle);
      $('g-h').textContent = `With ${gbp(other)} of other income you can take ${gbp(room.total)} of interest a year tax-free. ${gbp(plan.cost)} in ${g.name} pays about ${gbp(plan.every6Months)} every six months and stays inside it.`;
      $('g-sub').textContent = `At ${gbp(amount)} the holding pays ${gbp(annualGross)} a year${annualGross > room.total ? `, ${gbp(annualGross - room.total)} more than the tax-free room, so some of it is taxed` : `, ${gbp(room.total - annualGross)} below the tax-free room`}. Capital comes back at 100 on ${fmtDate(g.maturity, true)}${g.price > 100 ? ', below what you pay, and that loss cannot be set against other gains' : ''}.`;
      $('g-allow').innerHTML = `<div class="strip">${[
        ['Unused personal allowance', gbp(room.unusedPA), `£12,570 less your other income`],
        ['Starting rate for savings', gbp(room.startingRate), '0% band, shrinks as other income passes £12,570'],
        ['Personal savings allowance', gbp(room.psa), `${room.band} rate taxpayer`],
        ['Tax-free interest this year', gbp(room.total), `next year about ${gbp(next.total)} as State Pension rises`],
      ].map(([l, v, sub]) => `<div class="cell"><span class="lbl">${l}</span><span class="val">${v}</span><span class="sub">${sub}</span></div>`).join('')}</div>
      <div class="controls" style="margin-top:10px"><button class="btn" type="button" id="g-fill">Invest ${gbp(plan.cost)} to fill the allowance</button><span class="subtitle">Uses ${gbp(plan.nominal)} nominal of ${esc(g.name)}.</span></div>`;
      $('g-fill').addEventListener('click', () => { setVal('g-amount', Math.round(plan.cost / 100) * 100); renderGilts(); });
      kpis = [
        ['Every 6 months', gbp(h.couponEvery6Months), 'gross interest'],
        ['This tax year', gbp(yearGross), yearTax > 1 ? `${gbp(yearTax)} tax` : 'all tax-free'],
        ['Each year', gbp(annualGross), `${pc(g.coupon, 3)} coupon`],
        ['Capital back', gbp(h.nominal), fmtDate(g.maturity, true)],
        [gain >= 0 ? 'Gain at maturity' : 'Loss at maturity', gbp(Math.abs(gain)), `bought at ${g.price.toFixed(2)}`],
      ];
    }
    $('g-kpis').innerHTML = kpis.map(([l, v, sub]) => `<div class="cell"><span class="lbl">${l}</span><span class="val">${v}</span><span class="sub">${sub}</span></div>`).join('');
    renderGiltClosing(g);

    // value over time: yields unchanged, ranges from typical yield swings, an inflation yardstick
    const a = css('--accent-ink'), amber = css('--amber'), grey = css('--grey');
    const L = NOW.latest;
    // Market-implied CPI: the 5-year breakeven is on RPI, which runs about a point above CPI until 2030.
    const INFL = { off: null, target: 0.02, cpi: L.cpi.value, implied: Math.max(0, (L.implied5?.value ?? L.implied20.value) - 0.008) };
    const INFL_LABEL = { off: 'Off', target: '2% target', cpi: `CPI now ${pc(L.cpi.value, 1)}`, implied: `Market-implied ${pc(INFL.implied, 1)}` };
    const infl = INFL[G.infl];
    const asPrice = G.measure === 'price';
    const withInc = G.show === 'total' && !asPrice;
    const defl = (yrs) => (G.real && infl != null && !asPrice ? Math.pow(1 + infl, yrs) : 1);
    // Price mode: clean price per £100 nominal, capital only.
    const px = (v) => v / h.nominal * 100;
    const fmtV = (v) => (asPrice ? v.toFixed(2) : gbp(v));
    const bands = E.volBands(h, { lookbackYears: G.lookback, points: 48 });
    const labels = bands.map((p) => fmtDate(p.date));
    const v = (p, k) => (asPrice ? px(p[k]) : (p[k] + (withInc ? p.income : 0)) / defl(p.years));
    const ds = [
      { label: 'Wide range (19 in 20)', data: bands.map((p) => v(p, 'hi2')), borderWidth: 0, backgroundColor: rgba(a, 0.12), fill: '+1', pointRadius: 0 },
      { label: 'w-lo', data: bands.map((p) => v(p, 'lo2')), borderWidth: 0, backgroundColor: rgba(a, 0.12), fill: false, pointRadius: 0 },
      { label: 'Likely range (2 in 3)', data: bands.map((p) => v(p, 'hi1')), borderWidth: 0, backgroundColor: rgba(a, 0.22), fill: '+1', pointRadius: 0 },
      { label: 'l-lo', data: bands.map((p) => v(p, 'lo1')), borderWidth: 0, backgroundColor: rgba(a, 0.22), fill: false, pointRadius: 0 },
      { label: 'Yields unchanged', data: bands.map((p) => v(p, 'base')), borderColor: a, borderWidth: 2, pointRadius: 0, fill: false },
    ];
    if (G.shift !== 0) {
      const sp = E.valuePath(h, G.shift, { points: 48 });
      ds.push({ label: `Yields ${bpLabel(G.shift)} at once`, data: sp.map((p, i) => (asPrice ? px(p.value) : (p.value + (withInc ? bands[i].income : 0)) / defl(bands[i].years))), borderColor: G.shift > 0 ? amber : grey, borderWidth: 1.6, borderDash: [5, 3], pointRadius: 0, fill: false });
    }
    if (infl != null && !asPrice) ds.push({ label: G.real ? 'You paid, in today\'s money' : `Keeping pace with ${pc(infl, 1)} inflation`, data: bands.map((p) => (G.real ? amount : amount * Math.pow(1 + infl, p.years))), borderColor: css('--bad'), borderWidth: 1.6, borderDash: [2, 3], pointRadius: 0, fill: false });
    if (asPrice) ds.push({ label: 'Price you paid', data: labels.map(() => g.price), borderColor: css('--ink-3'), borderDash: [2, 4], borderWidth: 1, pointRadius: 0, fill: false });
    else if (infl == null || !G.real) ds.push({ label: 'You paid', data: labels.map(() => amount), borderColor: css('--ink-3'), borderDash: [2, 4], borderWidth: 1, pointRadius: 0, fill: false });
    const o = baseOptions({ xTitle: '', yTitle: asPrice ? 'Clean price per £100' : G.real ? "Value in today's money" : withInc ? 'Capital plus interest' : 'Capital value', yMoney: !asPrice });
    o.scales.y.beginAtZero = false;
    o.plugins.tooltip.filter = (t) => !/-lo$/.test(t.dataset.label);
    o.plugins.tooltip.callbacks = { title: (it) => fmtDate(bands[it[0].dataIndex].date, true), label: (c) => {
      const p = bands[c.dataIndex];
      if (c.dataset.label.startsWith('Wide')) return `19 in 20: ${fmtV(v(p, 'lo2'))} to ${fmtV(v(p, 'hi2'))}`;
      if (c.dataset.label.startsWith('Likely')) return `2 in 3: ${fmtV(v(p, 'lo1'))} to ${fmtV(v(p, 'hi1'))}  (yields ±${Math.round(p.sd * 1e4)}bp)`;
      return `${c.dataset.label}  ${fmtV(c.parsed.y)}`;
    } };
    chart('ch-gvalue', { type: 'line', data: { labels, datasets: ds }, options: o });
    $('g-key1').innerHTML = `<span><i style="background:${a};height:2px"></i>yields unchanged</span><span><i style="background:${rgba(a, 0.34)}"></i>2 in 3</span><span><i style="background:${rgba(a, 0.12)}"></i>19 in 20</span>`
      + (infl != null && !asPrice ? `<span><i style="background:transparent;border-top:2px dashed ${css('--bad')};height:0;vertical-align:3px"></i>${G.real ? 'what you paid, in today\'s money' : 'keeping pace with inflation'}</span>` : '')
      + `<span>Ranges close up at ${fmtDate(g.maturity, true)}: held to maturity, ${asPrice ? 'the price ends at 100' : `you get ${gbp(h.nominal)} back`} whatever yields do.</span>`;
    // controls
    const pick = (id, cur, fn) => document.querySelectorAll(`#${id} button`).forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.v === String(cur))); b.onclick = () => { fn(b.dataset.v); renderGilts(); }; });
    $('g-infl').innerHTML = Object.keys(INFL).map((k) => `<button type="button" data-v="${k}">${INFL_LABEL[k]}</button>`).join('');
    pick('g-measure', G.measure, (x) => { G.measure = x; });
    pick('g-show', G.show, (x) => { G.show = x; });
    document.querySelectorAll('#g-show button, #g-real button, #g-infl button').forEach((b) => { b.disabled = asPrice; b.style.opacity = asPrice ? 0.45 : ''; });
    pick('g-lookback', G.lookback, (x) => { G.lookback = +x; });
    pick('g-infl', G.infl, (x) => { G.infl = x; if (x === 'off') G.real = false; });
    pick('g-real', G.real ? '1' : '0', (x) => { G.real = x === '1'; if (G.real && G.infl === 'off') G.infl = 'implied'; });
    // headline at the chosen look-ahead date
    const at = E.bandAt(h, horizon, { lookbackYears: G.lookback });
    const atV = (k) => (asPrice ? px(at[k]) : (at[k] + (withInc ? at.income : 0)) / defl(at.years));
    const need = infl != null ? amount * Math.pow(1 + infl, at.years) : null;
    const lb = { 3: 'the last 3 years', 10: 'the last 10 years', 40: 'yield swings since 1985' }[G.lookback];
    if (asPrice) $('g-band-h').innerHTML = at.sd > 0
      ? `By ${fmtDate(at.date, true)} the clean price would likely be ${atV('lo1').toFixed(2)} to ${atV('hi1').toFixed(2)} per £100 (yields ±${Math.round(at.sd * 1e4)}bp, typical for ${lb}), and ${atV('lo2').toFixed(2)} to ${atV('hi2').toFixed(2)} in a bad or good year. It is ${g.price.toFixed(2)} today and rises towards 100 at maturity if yields stay put (${atV('base').toFixed(2)} by then).`
      : `At maturity the price is 100, whatever yields have done; you paid ${g.price.toFixed(2)}.`;
    else $('g-band-h').innerHTML = at.sd > 0
      ? `By ${fmtDate(at.date, true)}, ${withInc ? 'capital plus interest' : 'the capital'} would likely be ${gbp(atV('lo1'))} to ${gbp(atV('hi1'))}${G.real ? " in today's money" : ''} (yields ±${Math.round(at.sd * 1e4)}bp, typical for ${lb}), and ${gbp(atV('lo2'))} to ${gbp(atV('hi2'))} in a bad or good year.`
        + (need != null ? ` ${G.real ? `You paid ${gbp(amount)}; ` : `To keep pace with ${pc(infl, 1)} inflation it needs to be ${gbp(need)}; `}the middle case is ${atV('base') >= (G.real ? amount : need) ? 'ahead' : 'behind'} by ${gbp(Math.abs(atV('base') - (G.real ? amount : need)))}.` : '')
      : `At maturity you get ${gbp(h.nominal)} back${withInc ? ` plus ${gbp(at.income)} of interest after tax` : ''}, whatever yields have done${need != null ? `; keeping pace with ${pc(infl, 1)} inflation would need ${gbp(need)}` : ''}.`;
    // typical yield moves table
    const mv = E.yieldMoveTable(G.lookback);
    const near = mv.reduce((b, r) => (Math.abs(r.tenor - h.years) < Math.abs(b.tenor - h.years) ? r : b), mv[0]);
    $('g-moves-sum').textContent = `How far gilt yields typically move (${lb})`;
    $('tbl-gmoves').innerHTML = `<thead><tr><th>Maturity</th>${E.YIELD_MOVE_PERIODS.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead><tbody>${mv.map((r) => `<tr class="${r === near ? 'hit' : ''}"><td>${r.tenor}-year gilts${r === near ? ' <span class="gloss" style="display:inline">closest to yours</span>' : ''}</td>${r.moves.map((x) => `<td>${x == null ? 'n/a' : '±' + Math.round(x * 1e4) + 'bp'}</td>`).join('')}</tr>`).join('')}</tbody>`;

    // cash every six months
    const fl = h.flows;
    const o2 = baseOptions({ xTitle: '', legend: false });
    o2.scales.x.stacked = true; o2.scales.y.stacked = true;
    if (Math.max(...fl.map((f) => f.gross)) < 5000) o2.scales.y.ticks.callback = (v) => gbp(v);
    o2.plugins.tooltip.callbacks = { title: (it) => fmtDate(fl[it[0].dataIndex].date, true), label: (c) => `${c.dataset.label}  ${gbp(c.parsed.y)}` };
    chart('ch-gcash', { type: 'bar', data: { labels: fl.map((f) => fmtDate(f.date)), datasets: [
      { label: 'After tax', data: fl.map((f) => f.net), backgroundColor: a, borderRadius: 2 },
      { label: 'Tax', data: fl.map((f) => f.tax), backgroundColor: rgba(grey, 0.5), borderRadius: 2 },
    ] }, options: o2 });
    $('g-key2').innerHTML = `<span><i style="background:${a}"></i>interest after tax</span><span><i style="background:${rgba(grey, 0.5)}"></i>tax</span><span>${fl.length} payments, then ${gbp(h.nominal)} back</span>`;

    // yield moves
    $('g-shift').innerHTML = G_SHIFTS.map((bp) => `<button type="button" data-bp="${bp}" aria-pressed="${G.shift === bp}">${bpLabel(bp)}</button>`).join('');
    $('g-shift').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { G.shift = +b.dataset.bp; $('g-bp').value = ''; $('g-sell').value = ''; renderGilts(); }));
    const shifts = [...new Set([...G_SHIFTS, G.shift])].sort((x, y) => x - y);
    const sc = E.rateScenarios(h, horizon, shifts);
    const hz = fmtDate(horizon, true);
    // the chosen move, in pounds and per cent
    const ch = sc.find((r) => r.bp === G.shift), base = sc.find((r) => r.bp === 0);
    $('g-sell-lbl').textContent = `Or a value to sell at on ${fmtDate(horizon, true)} £`;
    $('g-move').innerHTML = [
      ['Yield move', bpLabel(G.shift), `${pc(h.yield, 2)} to ${pc(ch.yield, 2)}`],
      ['Price per £100', (ch.valueNow / h.nominal * 100).toFixed(2), `from ${g.price.toFixed(2)} now; ${(ch.capital / h.nominal * 100).toFixed(2)} on ${hz}`],
      ['Value straight after', gbp(ch.valueNow), `${ch.changeNow >= 0 ? '+' : '−'}${gbp(Math.abs(ch.changeNow))} (${(ch.changeNow / (h.nominal * g.price / 100) * 100).toFixed(1)}%)`],
      [`Capital on ${hz}`, gbp(ch.capital), `${ch.capital - base.capital >= 0 ? '+' : '−'}${gbp(Math.abs(ch.capital - base.capital))} vs no change`],
      ['Total by then', gbp(ch.total), `with ${gbp(ch.income)} interest after tax`],
      ['Return a year', pc(ch.annualised, 2), infl != null ? `${pc((1 + ch.annualised) / (1 + infl) - 1, 2)} after inflation` : `no change: ${pc(base.annualised, 2)}`],
      ['Rule of thumb', `${(h.duration).toFixed(1)}% per 100bp`, 'price change for a 1% yield move'],
    ].map(([l, v, sub]) => `<div class="cell"><span class="lbl">${l}</span><span class="val">${v}</span><span class="sub">${sub}</span></div>`).join('');
    $('tbl-gscen').innerHTML = `<thead><tr><th>Yields move</th><th>New yield</th><th>Value straight after</th><th>Capital on ${hz}</th><th>Interest by then, after tax</th><th>Total</th><th>Return a year</th>${infl != null ? `<th>After ${pc(infl, 1)} inflation</th>` : ''}</tr></thead><tbody>${sc.map((r) => `<tr class="${r.bp === G.shift ? 'hit' : ''}"><td>${bpLabel(r.bp)}</td><td>${pc(r.yield, 2)}</td><td>${gbp(r.valueNow)} <span class="gloss" style="display:inline">${Math.abs(r.changeNow) < 0.5 ? '±£0' : (r.changeNow > 0 ? '+' : '−') + gbp(Math.abs(r.changeNow))}</span><span class="gloss">price ${(r.valueNow / h.nominal * 100).toFixed(2)}</span></td><td>${gbp(r.capital)}<span class="gloss">price ${(r.capital / h.nominal * 100).toFixed(2)}</span></td><td>${gbp(r.income)}</td><td><b>${gbp(r.total)}</b></td><td>${pc(r.annualised, 2)}</td>${infl != null ? `<td class="${r.annualised < infl ? 'down' : ''}">${pc((1 + r.annualised) / (1 + infl) - 1, 2)}</td>` : ''}</tr>`).join('')}</tbody>`;

    // schedule
    let cum = 0;
    $('g-sched-sum').textContent = `Every payment, date by date (${fl.length} coupons and the redemption)`;
    $('tbl-gsched').innerHTML = `<thead><tr><th>Date</th><th>Tax year</th><th>Interest</th><th>Tax</th><th>After tax</th><th>Capital back</th><th>Received so far</th></tr></thead><tbody>${fl.map((f) => { cum += f.net + f.redemption; return `<tr><td>${fmtDate(f.date, true)}</td><td>${f.taxYear}</td><td>${gbp(f.gross)}</td><td>${gbp(f.tax)}</td><td>${gbp(f.net)}</td><td>${f.redemption ? gbp(f.redemption) : ''}</td><td>${gbp(cum)}</td></tr>`; }).join('')}</tbody>`;
  }
  $('g-bp').addEventListener('input', () => {
    const v = parseFloat($('g-bp').value);
    if (!isFinite(v)) return;
    G.shift = Math.max(-500, Math.min(500, Math.round(v))); $('g-sell').value = '';
    clearTimeout(G.t); G.t = setTimeout(renderGilts, 250);
  });
  // A capital value to sell at on the look-ahead date: work back to the yield move it needs.
  $('g-sell').addEventListener('input', () => {
    const v = parseFloat($('g-sell').value), g = giltByName($('g-gilt').value);
    if (!(v > 0) || !g) return;
    clearTimeout(G.t); G.t = setTimeout(() => {
      const h = E.giltHolding(g, Math.max(1000, num('g-amount')), { settle: E.settlementDate(new Date()) });
      const hz = $('g-horizon').value;
      if (hz >= g.maturity) return;
      const clean = v / h.nominal * 100;
      const y = E.yieldFromClean(g, clean, new Date(hz + 'T12:00:00Z'));
      if (!isFinite(y)) return;
      G.shift = Math.max(-500, Math.min(500, Math.round((y - h.yield) * 1e4)));
      $('g-bp').value = G.shift;
      renderGilts();
    }, 300);
  });
  document.querySelectorAll('#g-mode button').forEach((b) => b.addEventListener('click', () => { G.mode = b.dataset.mode; G.shift = 0; if (G.series === 'linkers') G.series = 'aim'; if (G.mode === 'income') setVal('g-amount', 100000); setupGilts(false); renderGilts(); }));
  document.querySelectorAll('#g-series button').forEach((b) => b.addEventListener('click', () => { G.series = b.dataset.v; setupGilts(true); renderGilts(); }));
  document.querySelectorAll('#g-mat button').forEach((b) => b.addEventListener('click', () => { G.mat = b.dataset.v; renderGilts(); }));
  document.querySelectorAll('#g-close-per button').forEach((b) => b.addEventListener('click', () => { G.closePer = b.dataset.v; renderGilts(); }));
  document.querySelectorAll('#g-close-mode button').forEach((b) => b.addEventListener('click', () => { G.closeMode = b.dataset.v; renderGilts(); }));
  ['g-amount', 'g-other'].forEach((id) => $(id).addEventListener('input', () => { clearTimeout(G.t); G.t = setTimeout(renderGilts, 250); }));
  $('g-tax').addEventListener('change', renderGilts);
  $('g-horizon').addEventListener('change', renderGilts);
  $('g-gilt').addEventListener('change', () => { fillHorizon(); renderGilts(); });

  // ---------- toolbar ----------
  document.querySelectorAll('.links a[data-tab]').forEach((a) => a.addEventListener('click', () => { openTab(a.dataset.tab); openTool('detail'); }));
  const navLinks = [...document.querySelectorAll('.links a[href^="#"]')];
  try {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) {
        const id = '#' + e.target.id;
        navLinks.forEach((a) => a.setAttribute('aria-current', String(a.getAttribute('href') === id && (!a.dataset.tab || a.dataset.tab === state.tab))));
      }
    }, { rootMargin: '-80px 0px -60% 0px' });
    ['sec-hero', 'sec-board', 'sec-backtest', 'sec-pots', 'sec-gilts', 'sec-park', 'sec-relief', 'sec-detail'].forEach((id) => $(id) && io.observe($(id)));
  } catch (e) { /* no observer: links still work */ }

  // ---------- wiring ----------
  let timer = null;
  document.querySelectorAll('#yours input, #yours select').forEach((el) => el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.persona = 'custom'; renderPickers(); run(); }, 400);
  }));
  $('bt-option').addEventListener('change', () => selectStrategy($('bt-option').value));
  $('bt-measure').addEventListener('change', () => last && renderBacktest());
  $('smax-rate').addEventListener('input', () => last && renderSafeMax());
  $('infl').addEventListener('input', () => last && renderInflation());
  const rerender = () => { renderMarket(); renderGilts(); if (last) { renderBoard(); renderFan(); renderBacktest(); renderSafeMax(); renderTab(); } };
  try { matchMedia('(prefers-color-scheme: light)').addEventListener('change', rerender); } catch (e) { /* old browsers */ }
  new MutationObserver(rerender).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // ---------- V22 left icon sidebar, context menu & theme toggle ----------
  const THEME_KEY = 'pp_theme_v22';
  const RAIL_NAMES = { retire: 'Retirement', gilts: 'Gilts', fi: 'Fixed income', equities: 'Equities', commodities: 'Commodities', tech: 'Tech stocks' };
  const MOON_SVG = '<svg viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>';
  const SUN_SVG = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  function applyTheme(t) {
    if (t === 'dark') document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    const btn = $('v22-theme');
    if (btn) {
      btn.innerHTML = `${t === 'dark' ? SUN_SVG : MOON_SVG}<span class="v22-lbl">Theme</span>`;
      btn.dataset.tip = t === 'dark' ? 'Switch to glacier steel' : 'Switch to night slate';
    }
  }
  try { applyTheme(localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'); } catch { applyTheme('light'); }
  $('v22-theme')?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, next); } catch {}
    applyTheme(next);
  });
  window.openGiltTool = () => openTool('gilts');
  let activeRail = 'retire';
  const ctxEl = $('v22-ctx'), ctxTitle = $('v22-ctx-title'), ctxLinks = $('v22-ctx-links');
  function closeCtx() { if (ctxEl) ctxEl.hidden = true; }
  function openCtx(key) {
    if (!ctxEl || !ctxLinks) return;
    const srcLinks = [...document.querySelectorAll(`.links a[data-in="${key}"]`)];
    if (!srcLinks.length) { closeCtx(); return; }
    ctxTitle.textContent = RAIL_NAMES[key] || key;
    ctxLinks.innerHTML = srcLinks.map((a) => `<a href="${esc(a.getAttribute('href') || '#')}"${a.dataset.tab ? ` data-tab="${esc(a.dataset.tab)}"` : ''}>${esc(a.textContent)}</a>`).join('');
    ctxLinks.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      closeCtx();
      const href = a.getAttribute('href') || '#';
      if (a.dataset.tab) { openTab(a.dataset.tab); openTool('detail'); }
      else if (TOOL_OF[href.slice(1)]) openTool(TOOL_OF[href.slice(1)]);
      if (href.startsWith('#g-')) openTool('gilts');
      const tgt = $(href.slice(1));
      if (tgt) tgt.scrollIntoView({ behavior: PP.reduced ? 'auto' : 'smooth', block: 'start' });
      else window.navigateTo?.(href);
    }));
    ctxEl.hidden = false;
  }
  window.syncRail = (navView, scrollTo) => {
    const curView = navView || document.querySelector('.views a[aria-current="page"]')?.dataset.view || 'retire';
    const isGilt = curView === 'retire' && (scrollTo === 'sec-gilts' || (scrollTo || '').startsWith('g-') || location.hash === '#sec-gilts' || state.tool === 'gilts');
    activeRail = isGilt ? 'gilts' : curView;
    document.querySelectorAll('#v22-rail [data-rail]').forEach((el) => {
      el.classList.toggle('is-active', el.dataset.rail === activeRail);
    });
    document.querySelectorAll('.links a[data-in]').forEach((a) => {
      a.hidden = a.dataset.in !== activeRail;
    });
    const pill = $('nav-sec-pill');
    if (pill) pill.textContent = RAIL_NAMES[activeRail] || 'Retirement';
  };
  const RAIL_DEFAULT = {
    retire: '#sec-hero',
    gilts: '#sec-gilts',
    fi: '#fi-top',
    equities: '#eq-now',
    commodities: '#co-shares',
    tech: '#tech-spot',
  };
  document.querySelectorAll('#v22-rail a[data-rail]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    const rail = a.dataset.rail;
    const wasActive = rail === activeRail;
    if (wasActive) {
      if (ctxEl && !ctxEl.hidden) closeCtx();
      else openCtx(rail);
      return;
    }
    closeCtx();
    const targetHash = RAIL_DEFAULT[rail] || a.getAttribute('href') || `#${rail}`;
    if (rail === 'gilts') {
      openTool('gilts');
      window.navigateTo?.(targetHash);
      window.syncRail('retire', 'sec-gilts');
    } else if (rail === 'retire') {
      if (state.tool === 'gilts') openTool('history');
      window.navigateTo?.(targetHash);
      window.syncRail('retire', 'sec-hero');
    } else {
      window.navigateTo?.(targetHash);
    }
  }));
  $('v22-ctx-close')?.addEventListener('click', closeCtx);
  $('nav-sec-pill')?.addEventListener('click', () => {
    if (ctxEl && !ctxEl.hidden) closeCtx();
    else openCtx(activeRail);
  });
  document.addEventListener('click', (e) => {
    if (!ctxEl || ctxEl.hidden) return;
    if (ctxEl.contains(e.target) || $('v22-rail')?.contains(e.target) || $('nav-sec-pill')?.contains(e.target)) return;
    closeCtx();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCtx(); });

  // ---------- Scrolltide ONE Scroll Moment (drawn trajectory), reveals & fitText ----------
  const stClamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
  const stRange = (v, a, b) => stClamp((v - a) / Math.max(1e-6, b - a));
  const stEase = (t) => 1 - (1 - t) ** 3;
  let journeyData = null;
  let journeyCurStep = -1;
  let journeyLastP = -1;

  function updateJourneyStage(r, h, ys) {
    const stage = $('sec-journey');
    if (!stage || !ys || ys.length < 3) return;
    const startAge = ys[0].age;
    const endAge = ys[ys.length - 1].age;
    const spa = h.person?.statePensionAge ?? 67;
    const i1 = ys.findIndex((b) => b.age >= Math.max(startAge + 2, Math.min(spa, endAge - 6)));
    const split1 = i1 > 0 && i1 < ys.length - 2 ? i1 : Math.floor(ys.length / 3);
    const i2 = ys.findIndex((b) => b.age >= Math.max(ys[split1].age + 3, Math.min(85, endAge - 2)));
    const split2 = i2 > split1 && i2 < ys.length - 1 ? i2 : Math.floor((ys.length * 2) / 3);

    const ess = h.essentialSpending || 0;
    const maxInc = Math.max(ess * 1.15, ...ys.map((b) => b.income?.likely || 0), 10000) * 1.12;
    const X0 = 36, X1 = 964, Y0 = 28, Y1 = 232;
    const px = (idx) => X0 + (idx / Math.max(1, ys.length - 1)) * (X1 - X0);
    const py = (val) => Y1 - stClamp((val || 0) / maxInc) * (Y1 - Y0);

    const slicePath = (from, to) => {
      let d = '';
      for (let i = from; i <= to; i++) {
        d += `${i === from ? 'M' : 'L'}${px(i).toFixed(1)} ${py(ys[i].income?.likely).toFixed(1)} `;
      }
      return d.trim();
    };
    const segs = [
      slicePath(0, split1),
      slicePath(split1, split2),
      slicePath(split2, ys.length - 1),
    ];
    segs.forEach((d, i) => {
      const g = $(`st-g${i}`), l = $(`st-leg-${i}`);
      if (g) g.setAttribute('d', d);
      if (l) l.setAttribute('d', d);
    });

    const floorY = py(ess);
    const fl = $('st-floor-line'), ft = $('st-floor-txt');
    if (fl && ft) {
      fl.style.display = ess > 0 ? '' : 'none';
      ft.style.display = ess > 0 ? '' : 'none';
      fl.setAttribute('y1', floorY.toFixed(1));
      fl.setAttribute('y2', floorY.toFixed(1));
      ft.setAttribute('y', (floorY - 7).toFixed(1));
      ft.textContent = `Essentials ${gbpk(ess)}/yr`;
    }

    const mk = $('st-markers');
    if (mk) {
      const pts = [
        [0, `Age ${ys[0].age}`],
        [split1, `Age ${ys[split1].age}${ys[split1].age === spa ? ' · SP' : ''}`],
        [split2, `Age ${ys[split2].age}`],
        [ys.length - 1, `Age ${endAge}`],
      ];
      mk.innerHTML = pts.map(([idx, lbl], k) => {
        const x = px(idx).toFixed(1);
        const anchor = k === 0 ? 'start' : k === pts.length - 1 ? 'end' : 'middle';
        return `<line x1="${x}" y1="238" x2="${x}" y2="246" stroke="var(--rule)" stroke-width="1"/><text class="st-axis-lbl" x="${x}" y="264" text-anchor="${anchor}">${esc(lbl)}</text>`;
      }).join('');
    }

    const sLbl = $('st-strat-lbl');
    if (sLbl) sLbl.textContent = `${r.short} · age ${startAge} to ${endAge}`;
    const essEl = $('st-ess');
    if (essEl) essEl.textContent = ess > 0 ? `${gbpk(ess)}/yr` : 'n/a';

    const yStart = ys[0].income || {};
    const yMid = ys[split1].income || {};
    const yLate = ys[split2].income || {};
    const yEnd = ys[ys.length - 1].income || {};
    const steps = [
      {
        title: `1. The bridge (age ${startAge} to ${ys[split1].age})`,
        body: `Your pot carries the load first: likely ${gbp(Math.round((yStart.likely || 0) / 100) * 100)} a year at ${startAge}, stepping to ${gbp(Math.round((yMid.likely || 0) / 100) * 100)} once State Pension joins.`,
      },
      {
        title: `2. The plateau (age ${ys[split1].age} to ${ys[split2].age})`,
        body: `State Pension locks in the floor. At age ${ys[split2].age}, likely income is ${gbp(Math.round((yLate.likely || 0) / 100) * 100)} a year, or ${gbp(Math.round((yLate.prudent || 0) / 100) * 100)} in a 1-in-10 bad run.`,
      },
      {
        title: `3. The long tail (age ${ys[split2].age} to ${endAge})`,
        body: `${odds(1 - (r.pDepleted || 0))} futures still hold invested capital to ${endAge}, with likely income of ${gbp(Math.round((yEnd.likely || 0) / 100) * 100)} a year in today's money.`,
      },
    ];
    journeyData = { ys, steps, legs: [$('st-leg-0'), $('st-leg-1'), $('st-leg-2')].filter(Boolean) };
    journeyCurStep = -1;
    journeyLastP = -1;
    renderJourneyFrame(PP.reduced ? 1 : 0.08, true);
  }

  function renderJourneyFrame(p, force) {
    if (!journeyData) return;
    if (!force && Math.abs(p - journeyLastP) < 0.0002) return;
    journeyLastP = p;
    const { ys, steps, legs } = journeyData;
    const u = stRange(p, 0.04, 0.94) * legs.length;
    const active = stClamp(Math.floor(u), 0, legs.length - 1);
    const rider = $('st-rider');

    legs.forEach((path, i) => {
      const k = stEase(stClamp(u - i));
      path.style.strokeDashoffset = String(1 - k);
      if (i === active && rider && path.getTotalLength) {
        const len = path.getTotalLength();
        if (len > 0) {
          const pt = path.getPointAtLength(len * k);
          rider.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
        }
      }
    });

    const fIdx = stClamp(stRange(p, 0.04, 0.94) * (ys.length - 1), 0, ys.length - 1);
    const row = ys[Math.round(fIdx)] || ys[0];
    const ageEl = $('st-age'), incEl = $('st-inc'), badEl = $('st-bad');
    if (ageEl) ageEl.textContent = String(row.age);
    if (incEl) incEl.textContent = `${gbp(Math.round((row.income?.likely || 0) / 100) * 100)}/yr`;
    if (badEl) badEl.textContent = `${gbp(Math.round((row.income?.prudent || 0) / 100) * 100)}/yr`;

    if (active !== journeyCurStep) {
      journeyCurStep = active;
      const tEl = $('st-step-t'), bEl = $('st-step-b');
      if (tEl) tEl.textContent = steps[active].title;
      if (bEl) bEl.textContent = steps[active].body;
      document.querySelectorAll('[data-st-bar]').forEach((bar) => {
        bar.classList.toggle('is-on', Number(bar.dataset.stBar) <= active);
      });
    }
  }

  function startScrollEngine() {
    const stage = $('sec-journey');
    if (!stage || PP.reduced) return;
    const loop = () => {
      if (journeyData && !stage.closest('[hidden]')) {
        const rect = stage.getBoundingClientRect();
        const vh = window.innerHeight || 1;
        if (rect.bottom >= 0 && rect.top <= vh) {
          const p = stClamp(-rect.top / Math.max(1, rect.height - vh));
          renderJourneyFrame(p, false);
        }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  function watchReveals() {
    document.querySelectorAll('main .panel:not([data-reveal])').forEach((el, idx) => {
      el.setAttribute('data-reveal', '');
      el.style.setProperty('--i', String(idx % 4));
    });
    const targets = () => document.querySelectorAll('[data-reveal]:not(.is-in)');
    if (!('IntersectionObserver' in window) || PP.reduced) {
      targets().forEach((el) => el.classList.add('is-in'));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      }
    }, { rootMargin: '0px 0px -8% 0px' });
    const observeAll = () => targets().forEach((el) => io.observe(el));
    observeAll();
    new MutationObserver(observeAll).observe(document.body, { childList: true, subtree: true });
    // Safety fallback per Scrolltide patterns/reveals.md so nothing is ever stuck hidden
    setTimeout(() => targets().forEach((el) => el.classList.add('is-in')), 2000);
  }

  function fitWordmark(el) {
    if (!el || !el.parentElement) return;
    const parent = el.parentElement;
    const PROBE = 100;
    const fit = () => {
      el.style.fontSize = `${PROBE}px`;
      const cs = getComputedStyle(parent);
      const avail = parent.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const nat = el.offsetWidth;
      if (nat > 0 && avail > 0) el.style.fontSize = `${(PROBE * avail) / nat}px`;
    };
    fit();
    document.fonts?.ready?.then(fit);
    if ('ResizeObserver' in window) new ResizeObserver(fit).observe(parent);
  }

  openTab(['annuities', 'inflation', 'longevity', 'all', 'method'].includes(state.tab) ? state.tab : 'annuities');
  renderMarket();
  renderPickers();
  setupGilts(false);
  renderGilts();
  openTool(state.tool);
  toolFromHash();
  window.syncRail();
  run();
  startScrollEngine();
  watchReveals();
  fitWordmark($('st-wordmark'));
  PP.reveal();
})();
