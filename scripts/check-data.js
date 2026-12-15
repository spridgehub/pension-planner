// Sanity checks run before anything is published (scripts/daily.sh, scripts/research.sh, scripts/brief.sh).
// Exit 1 with a list of problems if the data looks wrong; warnings print but pass.
//   node scripts/check-data.js            check everything
//   node scripts/check-data.js research   check only data/markets-research.json
//   node scripts/check-data.js brief      check only data/market-brief.json
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const read = (f) => JSON.parse(readFileSync(new URL(f, root), 'utf8'));
const errors = [], warnings = [];
const err = (m) => errors.push(m), warn = (m) => warnings.push(m);
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d));
const daysAgo = (d) => (Date.now() - new Date(d)) / 864e5;
const between = (x, lo, hi) => typeof x === 'number' && isFinite(x) && x >= lo && x <= hi;
const EQUITIES = ['spx', 'ndx', 'ftse', 'nikkei', 'kospi', 'hsi', 'taiex', 'nifty'];

function checkResearch() {
  let r;
  try { r = read('data/markets-research.json'); } catch (e) { err(`markets-research.json does not parse: ${e.message}`); return; }
  if (!isDate(r.retrieved)) err('research.retrieved must be YYYY-MM-DD');
  for (const id of EQUITIES) {
    const v = r.valuation?.[id];
    if (!v) { err(`valuation.${id} missing`); continue; }
    if (!isDate(v.asOf)) err(`valuation.${id}.asOf must be YYYY-MM-DD`);
    else if (daysAgo(v.asOf) > 200) warn(`valuation.${id} is ${Math.round(daysAgo(v.asOf))} days old`);
    if (v.cape != null && !between(v.cape, 4, 90)) err(`valuation.${id}.cape ${v.cape} out of range`);
    if (v.pe != null && !between(v.pe, 3, 120)) err(`valuation.${id}.pe ${v.pe} out of range`);
    if (v.fwdPe != null && !between(v.fwdPe, 2, 90)) err(`valuation.${id}.fwdPe ${v.fwdPe} out of range`);
    if (v.divYield != null && !between(v.divYield, 0, 0.12)) err(`valuation.${id}.divYield ${v.divYield} should be a fraction`);
    if (v.cape == null && v.pe == null) err(`valuation.${id} needs cape or pe`);
    const a = r.aiConcentration?.[id];
    if (!a) { err(`aiConcentration.${id} missing`); continue; }
    if (a.weight != null && !between(a.weight, 0, 0.9)) err(`aiConcentration.${id}.weight ${a.weight} should be a fraction`);
    if (a.constituents) {
      if (!isDate(a.asOf)) err(`aiConcentration.${id}.asOf must be YYYY-MM-DD when constituents are given`);
      const sum = a.constituents.reduce((s, c) => s + (c.weight || 0), 0);
      if (Math.abs(sum - a.weight) > 0.01) err(`aiConcentration.${id}: constituents sum ${sum.toFixed(3)} but weight ${a.weight}`);
      for (const c of a.constituents) {
        if (!c.ticker && !(Array.isArray(c.tickers) && c.tickers.length)) err(`aiConcentration.${id}: constituent ${c.name} has no ticker`);
        if (!between(c.weight, 0, 0.6)) err(`aiConcentration.${id}: ${c.name} weight ${c.weight} out of range`);
      }
    }
  }
  if (!Array.isArray(r.forecasts) || r.forecasts.length < 3) err('forecasts: expected at least 3 houses');
  for (const f of r.forecasts ?? []) for (const [k, x] of Object.entries(f.values ?? {})) if (!between(x, -0.2, 0.25)) err(`forecast ${f.house} ${k} ${x} should be an annual fraction`);
  const c = r.commodities ?? {};
  if (!between(c.goldRecord?.usd, 1000, 50000)) err('commodities.goldRecord.usd out of range');
  if (!between(c.silverRecord?.usd, 10, 1000)) err('commodities.silverRecord.usd out of range');
  if (!Array.isArray(c.goldForecasts) || !c.goldForecasts.every((g) => between(g.mid, 1000, 50000))) err('commodities.goldForecasts need numeric mid in $');
  if (!Array.isArray(r.aiContext?.warnings)) err('aiContext.warnings missing');
}

function checkAssets() {
  let a;
  try { a = read('data/assets.json'); } catch (e) { err(`assets.json does not parse: ${e.message}`); return; }
  if (daysAgo(a.fetched) > 4) err(`assets.json fetched ${a.fetched}, over 4 days ago`);
  const now = new Date().toISOString().slice(0, 7);
  const prevMonth = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
  for (const x of a.assets) {
    const n = x.px.length;
    if (n < 100) err(`${x.id}: only ${n} months`);
    const [y, m] = x.first.split('-').map(Number);
    const lastM = new Date(Date.UTC(y, m - 1 + n - 1, 1)).toISOString().slice(0, 7);
    if (lastM !== now && lastM !== prevMonth) err(`${x.id}: last month ${lastM}, expected ${now}`);
    if (daysAgo(x.last?.time) > 6) warn(`${x.id}: last quote ${x.last?.time}`);
    for (let i = Math.max(1, n - 24); i < n; i++) {
      const r = x.px[i] / x.px[i - 1] - 1;
      const lim = x.group === 'commodity' || x.id === 'sox' ? 0.7 : 0.45;
      if (!isFinite(r) || Math.abs(r) > lim) err(`${x.id}: ${(r * 100).toFixed(0)}% move in one month near the end, check the data`);
    }
  }
  for (const [c, f] of Object.entries(a.fx)) {
    const v = f.v[f.v.length - 1];
    if (!between(v, 0.5, 5000)) err(`fx ${c} latest ${v} out of range`);
  }
  if (a.stale?.length) warn(`not refreshed this run, kept previous: ${a.stale.join(', ')}`);
  const live = a.live?.quotes ?? {};
  if (Object.keys(live).length < 15) err(`only ${Object.keys(live).length} live quotes`);
  const st = a.stocks;
  if (!st || st.list.length < 15) err(`tech stocks: ${st?.list.length ?? 0} series`);
  else {
    if (daysAgo(st.dates.at(-1)) > 6) err(`tech stocks last close ${st.dates.at(-1)}`);
    for (const x of st.list) if (x.px.length !== st.dates.length || !(x.px.at(-1) > 0)) err(`tech stock ${x.symbol}: bad series`);
  }
  const rot = a.rotation?.list ?? [];
  if (rot.length < 20) err(`rotation: only ${rot.length} funds`);
  for (const x of rot) if (!isFinite(x.r1m) || Math.abs(x.r1m) > (x.symbol === '^VIX' ? 5 : 0.6)) err(`rotation ${x.symbol}: odd 1-month move ${x.r1m}`);
  try { const cs = read('data/commodity-stocks.json'); if (cs.stocks.length < 15) err(`commodity shares: only ${cs.stocks.length}`); if (daysAgo(cs.fetched) > 4) err(`commodity shares fetched ${cs.fetched}`); for (const x of cs.stocks) if (!(x.price > 0) || !isFinite(x.ratioPct)) err(`commodity share ${x.symbol}: bad data`); } catch (e) { err(`commodity-stocks.json: ${e.message}`); }
  let gl;
  try { gl = read('data/gilts.json'); if (gl.gilts.length < 40) err(`gilts: only ${gl.gilts.length}`); { const noCode = gl.gilts.filter((g) => !g.ticker).length; if (noCode > gl.gilts.length * 0.2) err(`gilts: ${noCode} of ${gl.gilts.length} have no code (source layout changed? see data/gilt-tickers.json)`); else if (noCode) warn(`gilts without a code: ${noCode}`); } if ((gl.linkers ?? []).length < 15) warn(`index-linked gilts: only ${(gl.linkers ?? []).length}`); if (daysAgo(gl.asOf) > 8) warn(`gilt prices from ${gl.asOf}`); } catch (e) { err(`gilts.json: ${e.message}`); }
  try { const gy = read('data/gilt-yields.json'); if (gy.y10.length < 480) err('gilt-yields: too short'); } catch (e) { err(`gilt-yields.json: ${e.message}`); }
  let m;
  try { m = read('data/market-now.json'); if (daysAgo(m.fetched) > 4) err(`market-now.json fetched ${m.fetched}`); } catch (e) { err(`market-now.json: ${e.message}`); }
  try {
    const fi = read('data/fixed-income.json');
    if (!Array.isArray(fi.markets) || fi.markets.length !== 10) err(`fixed-income: expected 10 G10 markets, got ${fi.markets?.length ?? 0}`);
    for (const x of fi.markets ?? []) {
      if (x.policy?.rate == null || !Array.isArray(x.policy?.meetings) || x.policy.meetings.length < 3) err(`fixed-income ${x.id}: incomplete policy/meetings`);
      const n = x.yields?.now ?? {};
      if (!between(n.y2, -2, 15) || !between(n.y10, -2, 15)) err(`fixed-income ${x.id}: yields out of range`);
    }
  } catch (e) { err(`fixed-income.json: ${e.message}`); }
}

function checkBrief() {
  let b;
  try { b = read('data/market-brief.json'); } catch (e) { err(`market-brief.json does not parse: ${e.message}`); return; }
  if (!isDate(b.generatedAt)) err('market-brief.generatedAt must be YYYY-MM-DD');
  else if (daysAgo(b.generatedAt) > 10) warn(`market-brief is ${Math.round(daysAgo(b.generatedAt))} days old`);
  if (!['r1w', 'r1m', 'r3m'].includes(b.dominantPeriod)) err(`market-brief.dominantPeriod invalid: ${b.dominantPeriod}`);
  if (typeof b.dominantReason !== 'string' || b.dominantReason.length < 15) err('market-brief.dominantReason missing');
  const levels = new Set(['watch', 'elevated', 'high']);
  const regimes = new Set(['acceleration', 'reversal', 'broadening', 'rotation', 'calm']);
  for (const p of ['r1w', 'r1m', 'r3m']) {
    const sec = b.periods?.[p];
    if (!sec) { err(`market-brief.periods.${p} missing`); continue; }
    if (typeof sec.headline !== 'string' || sec.headline.length < 20) err(`market-brief.${p}.headline too short`);
    if (sec.regime && !regimes.has(sec.regime)) err(`market-brief.${p}.regime invalid: ${sec.regime}`);
    if (!Array.isArray(sec.drivers) || sec.drivers.length < 3) err(`market-brief.${p}.drivers needs at least 3 items`);
    for (const d of sec.drivers ?? []) {
      if (!d.id || !d.name || !d.move || !d.why) err(`market-brief.${p}.driver incomplete: ${JSON.stringify(d)}`);
      if (d.src != null && !/^https?:\/\//.test(d.src)) err(`market-brief.${p}.driver ${d.id} invalid src URL`);
    }
    if (!Array.isArray(sec.risks) || sec.risks.length < 2) err(`market-brief.${p}.risks needs at least 2 items`);
    for (const r of sec.risks ?? []) {
      if (!r.id || !r.title || !r.signal || !r.dynamicCheck || !r.trap) err(`market-brief.${p}.risk incomplete: ${r.id}`);
      if (!levels.has(r.level)) err(`market-brief.${p}.risk ${r.id} invalid level: ${r.level}`);
    }
  }
}

const mode = process.argv[2];
if (mode === 'research') { checkResearch(); }
else if (mode === 'brief') { checkBrief(); }
else { checkResearch(); checkBrief(); checkAssets(); }
for (const w of warnings) console.log('warn:', w);
for (const e of errors) console.log('ERROR:', e);
console.log(errors.length ? `${errors.length} problem(s)` : 'data ok');
process.exit(errors.length ? 1 : 0);
