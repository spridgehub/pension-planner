// Refresh live G10 sovereign yield curves (2Y, 5Y, 10Y, 30Y) + 1w/1m/3m bps changes
// in data/fixed-income.json from official central bank & ministry public feeds:
//   - US: US Treasury daily par yield curve CSV
//   - Eurozone (Germany AAA): ECB Data Portal daily AAA spot curve
//   - UK: Bank of England IADB (5Y/10Y/20Y) + Tradeweb data/gilts.json (2Y/5Y/10Y/30Y)
//   - Japan: Ministry of Finance Japan daily JGB curve CSV
//   - Canada: Bank of Canada Valet daily benchmark bond yields JSON
//   - Australia: Reserve Bank of Australia Table F2 daily CSV
// Policy rate paths & meeting projections are preserved from data/fixed-income.json.
import { readFileSync, writeFileSync } from 'node:fs';

const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh) pension-planner/0.3' };
const FILE = new URL('../data/fixed-income.json', import.meta.url);
const data = JSON.parse(readFileSync(FILE, 'utf8'));

function computeDiffs(rows) {
  // rows: sorted ascending [{ date, y2, y5, y10, y30 }] in percent (e.g. 4.75)
  const valid = rows.filter((r) => r.date && (r.y2 != null || r.y10 != null));
  if (!valid.length) return null;
  const last = valid[valid.length - 1];
  const pickLast = (k) => {
    for (let i = valid.length - 1; i >= 0; i--) {
      if (valid[i][k] != null && isFinite(valid[i][k])) return { idx: i, v: valid[i][k], date: valid[i].date };
    }
    return null;
  };
  const backVal = (k, fromIdx, back) => {
    let seen = 0;
    for (let i = fromIdx - 1; i >= 0; i--) {
      if (valid[i][k] != null && isFinite(valid[i][k])) {
        seen++;
        if (seen >= back) return valid[i][k];
      }
    }
    return null;
  };
  const now = {}, d1w = {}, d1m = {}, d3m = {};
  for (const k of ['y2', 'y5', 'y10', 'y30']) {
    const cur = pickLast(k);
    if (!cur) continue;
    now[k] = +cur.v.toFixed(2);
    const v1w = backVal(k, cur.idx, 5);
    const v1m = backVal(k, cur.idx, 21);
    const v3m = backVal(k, cur.idx, 63);
    d1w[k] = v1w != null ? Math.round((cur.v - v1w) * 100) : null;
    d1m[k] = v1m != null ? Math.round((cur.v - v1m) * 100) : null;
    d3m[k] = v3m != null ? Math.round((cur.v - v3m) * 100) : null;
  }
  return { asOf: last.date, now, d1w, d1m, d3m };
}

function parseCsvLine(line) {
  const out = [];
  let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQ = !inQ;
    else if (ch === ',' && !inQ) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

async function fetchUS() {
  const year = new Date().getUTCFullYear();
  const url = `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${year}&page&_format=csv`;
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`US Treasury ${res.status}`);
  const lines = (await res.text()).trim().split(/\r?\n/);
  const head = parseCsvLine(lines[0]);
  const iDate = head.indexOf('Date');
  const i2 = head.indexOf('2 Yr'), i5 = head.indexOf('5 Yr'), i10 = head.indexOf('10 Yr'), i30 = head.indexOf('30 Yr');
  const rows = [];
  for (const l of lines.slice(1)) {
    const c = parseCsvLine(l);
    if (!c[iDate]) continue;
    const [m, d, y] = c[iDate].split('/');
    const date = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    const num = (i) => (i >= 0 && isFinite(parseFloat(c[i])) ? parseFloat(c[i]) : null);
    rows.push({ date, y2: num(i2), y5: num(i5), y10: num(i10), y30: num(i30) });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));
  return computeDiffs(rows);
}

async function fetchECB() {
  const url = 'https://data-api.ecb.europa.eu/service/data/YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_2Y+SR_5Y+SR_10Y+SR_30Y?lastNObservations=90&format=csvdata';
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`ECB ${res.status}`);
  const lines = (await res.text()).trim().split(/\r?\n/);
  const head = parseCsvLine(lines[0]);
  const iType = head.indexOf('DATA_TYPE_FM');
  const iDate = head.indexOf('TIME_PERIOD');
  const iVal = head.indexOf('OBS_VALUE');
  const map = { SR_2Y: 'y2', SR_5Y: 'y5', SR_10Y: 'y10', SR_30Y: 'y30' };
  const byDate = {};
  for (const l of lines.slice(1)) {
    const c = parseCsvLine(l);
    const k = map[c[iType]];
    const v = parseFloat(c[iVal]);
    if (!k || !c[iDate] || !isFinite(v)) continue;
    (byDate[c[iDate]] ??= { date: c[iDate] })[k] = v;
  }
  const rows = Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date));
  return computeDiffs(rows);
}

async function fetchJapan() {
  const parseJgb = (text) => {
    const lines = text.trim().split(/\r?\n/);
    const hIdx = lines.findIndex((l) => l.startsWith('Date,'));
    if (hIdx < 0) return [];
    const head = lines[hIdx].split(',').map((s) => s.trim());
    const i2 = head.indexOf('2Y'), i5 = head.indexOf('5Y'), i10 = head.indexOf('10Y'), i30 = head.indexOf('30Y');
    const tail = lines.slice(Math.max(hIdx + 1, lines.length - 120));
    const rows = [];
    for (const l of tail) {
      const c = l.split(',');
      const dm = c[0]?.trim().match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
      if (!dm) continue;
      const date = `${dm[1]}-${dm[2].padStart(2, '0')}-${dm[3].padStart(2, '0')}`;
      const num = (i) => (i >= 0 && isFinite(parseFloat(c[i])) ? parseFloat(c[i]) : null);
      rows.push({ date, y2: num(i2), y5: num(i5), y10: num(i10), y30: num(i30) });
    }
    return rows;
  };
  const [rHist, rCur] = await Promise.all([
    fetch('https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/historical/jgbcme_all.csv', { headers: UA, signal: AbortSignal.timeout(15000) }),
    fetch('https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/jgbcme.csv', { headers: UA, signal: AbortSignal.timeout(12000) }),
  ]);
  if (!rHist.ok) throw new Error(`Japan MoF ${rHist.status}`);
  const byDate = {};
  for (const r of parseJgb(await rHist.text())) byDate[r.date] = r;
  if (rCur.ok) for (const r of parseJgb(await rCur.text())) byDate[r.date] = r;
  const rows = Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date));
  return computeDiffs(rows);
}

async function fetchCanada() {
  const url = 'https://www.bankofcanada.ca/valet/observations/BD.CDN.2YR.DQ.YLD,BD.CDN.5YR.DQ.YLD,BD.CDN.10YR.DQ.YLD,BD.CDN.LONG.DQ.YLD/json?recent=90';
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`BoC ${res.status}`);
  const j = await res.json();
  const num = (o) => (o && isFinite(parseFloat(o.v)) ? parseFloat(o.v) : null);
  const rows = (j.observations || []).map((o) => ({
    date: o.d,
    y2: num(o['BD.CDN.2YR.DQ.YLD']),
    y5: num(o['BD.CDN.5YR.DQ.YLD']),
    y10: num(o['BD.CDN.10YR.DQ.YLD']),
    y30: num(o['BD.CDN.LONG.DQ.YLD']),
  })).sort((a, b) => a.date.localeCompare(b.date));
  return computeDiffs(rows);
}

async function fetchAustralia() {
  const url = 'https://www.rba.gov.au/statistics/tables/csv/f2-data.csv';
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`RBA ${res.status}`);
  const lines = (await res.text()).trim().split(/\r?\n/);
  const hIdx = lines.findIndex((l) => l.startsWith('Series ID'));
  if (hIdx < 0) throw new Error('RBA F2 Series ID row missing');
  const ids = parseCsvLine(lines[hIdx]);
  const i2 = ids.indexOf('FCMYGBAG2D'), i5 = ids.indexOf('FCMYGBAG5D'), i10 = ids.indexOf('FCMYGBAG10D');
  const tail = lines.slice(Math.max(hIdx + 1, lines.length - 120));
  const rows = [];
  for (const l of tail) {
    const c = parseCsvLine(l);
    if (!/^\d{2}-[A-Za-z]{3}-\d{4}$/.test(c[0] || '')) continue;
    const date = new Date(c[0] + ' UTC').toISOString().slice(0, 10);
    const num = (i) => (i >= 0 && isFinite(parseFloat(c[i])) ? parseFloat(c[i]) : null);
    rows.push({ date, y2: num(i2), y5: num(i5), y10: num(i10), y30: null });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));
  return computeDiffs(rows);
}

async function fetchUK() {
  const url = 'https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jul/2026&Dateto=now&SeriesCodes=IUDSNZC,IUDMNZC,IUDLNZC,IUDBEDR&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N';
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`BoE ${res.status}`);
  const [head, ...lines] = (await res.text()).trim().split(/\r?\n/);
  const cols = head.split(',');
  const i5 = cols.indexOf('IUDSNZC'), i10 = cols.indexOf('IUDMNZC'), i20 = cols.indexOf('IUDLNZC'), iBr = cols.indexOf('IUDBEDR');
  const rows = [];
  let bankRate = null;
  for (const l of lines) {
    const c = l.split(',');
    if (!c[0]) continue;
    const date = new Date(c[0] + ' UTC').toISOString().slice(0, 10);
    const num = (i) => (i >= 0 && isFinite(parseFloat(c[i])) ? parseFloat(c[i]) : null);
    const br = num(iBr);
    if (br != null) bankRate = br;
    rows.push({ date, y2: null, y5: num(i5), y10: num(i10), y30: num(i20) });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));
  const out = computeDiffs(rows);
  if (out) out.bankRate = bankRate;
  return out;
}

const fetchers = { us: fetchUS, de: fetchECB, jp: fetchJapan, ca: fetchCanada, au: fetchAustralia, uk: fetchUK };
const stale = [];

for (const [id, fn] of Object.entries(fetchers)) {
  const m = data.markets.find((x) => x.id === id);
  if (!m) continue;
  try {
    const res = await fn();
    if (!res) throw new Error('no rows');
    m.yields.asOf = res.asOf;
    m.yields.live = true;
    for (const k of ['y2', 'y5', 'y10', 'y30']) {
      if (res.now[k] != null) m.yields.now[k] = res.now[k];
      if (res.d1w[k] != null) m.yields.d1w[k] = res.d1w[k];
      if (res.d1m[k] != null) m.yields.d1m[k] = res.d1m[k];
      if (res.d3m[k] != null) m.yields.d3m[k] = res.d3m[k];
    }
    if (id === 'uk' && res.bankRate != null) {
      m.policy.rate = res.bankRate;
      m.policy.display = `${res.bankRate.toFixed(2)}%`;
    }
    console.log(`${id.toUpperCase()}: asOf ${res.asOf} | 2Y=${m.yields.now.y2} 5Y=${m.yields.now.y5} 10Y=${m.yields.now.y10} 30Y=${m.yields.now.y30} | 1m d2=${m.yields.d1m.y2}bp d10=${m.yields.d1m.y10}bp`);
  } catch (e) {
    stale.push(id);
    console.error(`${id.toUpperCase()} fetch failed (${e.message}); keeping previous`);
  }
}

// Roll off any past meeting dates so a completed central bank meeting never stays as nextMeeting.
const todayUtc = new Date().toISOString().slice(0, 10);
for (const m of data.markets) {
  if (Array.isArray(m.policy?.meetings)) {
    const upcoming = m.policy.meetings.filter((x) => x.date >= todayUtc);
    if (upcoming.length) {
      m.policy.meetings = upcoming;
      m.policy.nextMeeting = upcoming[0].date;
    }
  }
}

data.fetched = new Date().toISOString();
data.stale = stale;
writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n');
console.log(`fixed-income saved (${stale.length ? 'stale: ' + stale.join(', ') : 'all 6 live feeds ok'})`);
