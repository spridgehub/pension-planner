// Fetch today's market conditions into data/market-now.json:
//   Bank of England IADB: Bank Rate, 10y and 20y nominal zero-coupon gilt yields,
//   20y real yield and 20y implied (RPI) inflation, daily since 2019.
//   ONS: CPI annual rate (D7G7), monthly.
// Run with `npm run refresh` (fetch + rebuild the page).
import { writeFileSync } from 'node:fs';

const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh) pension-planner/0.2' };
const SERIES = { IUDBEDR: 'bankRate', IUDMNZC: 'gilt10', IUDLNZC: 'gilt20', IUDLRZC: 'real20', IUDLIZC: 'implied20', IUDSRZC: 'real5', IUDSIZC: 'implied5' };

async function boe() {
  const url = 'https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/2019&Dateto=now'
    + `&SeriesCodes=${Object.keys(SERIES).join(',')}&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N`;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`BoE ${res.status}`);
  const [head, ...lines] = (await res.text()).trim().split(/\r?\n/);
  const cols = head.split(',');
  const rows = lines.map((l) => {
    const v = l.split(',');
    const r = { date: new Date(v[0] + ' UTC').toISOString().slice(0, 10) };
    cols.slice(1).forEach((c, i) => { const x = parseFloat(v[i + 1]); r[SERIES[c]] = isFinite(x) ? x / 100 : null; });
    return r;
  });
  const latest = {};
  const changes = {};
  for (const k of Object.values(SERIES)) {
    const valid = rows.filter((x) => x[k] != null);
    const r = valid[valid.length - 1];
    latest[k] = { value: r[k], date: r.date };
    const n = valid.length;
    const at = (back) => (n > back ? valid[n - 1 - back][k] : null);
    const recent = valid.slice(-253).map((x) => x[k]);
    const diffs = [];
    for (let i = 1; i < recent.length; i++) diffs.push(recent[i] - recent[i - 1]);
    const mean = diffs.length ? diffs.reduce((s, x) => s + x, 0) / diffs.length : 0;
    const vol1d = diffs.length > 10 ? Math.sqrt(diffs.reduce((s, x) => s + (x - mean) ** 2, 0) / (diffs.length - 1)) : null;
    changes[k] = {
      asOf: r.date,
      now: r[k],
      d1w: at(5) != null ? +(r[k] - at(5)).toFixed(6) : null,
      d1m: at(21) != null ? +(r[k] - at(21)).toFixed(6) : null,
      d3m: at(63) != null ? +(r[k] - at(63)).toFixed(6) : null,
      vol1d: vol1d != null ? +vol1d.toPrecision(4) : null,
    };
  }
  // Month-end samples for sparklines.
  const monthly = [];
  for (const r of rows) {
    const m = r.date.slice(0, 7);
    if (r.gilt10 == null) continue;
    if (monthly.length && monthly[monthly.length - 1].month === m) monthly[monthly.length - 1] = { month: m, ...pick(r) };
    else monthly.push({ month: m, ...pick(r) });
  }
  return { latest, changes, monthly };
}
const pick = (r) => ({ bankRate: r.bankRate, gilt10: r.gilt10, gilt20: r.gilt20, real20: r.real20, implied20: r.implied20, real5: r.real5, implied5: r.implied5 });

async function ons() {
  const res = await fetch('https://www.ons.gov.uk/economy/inflationandpriceindices/timeseries/d7g7/mm23/data', { headers: UA });
  if (!res.ok) throw new Error(`ONS ${res.status}`);
  const d = await res.json();
  const months = d.months.filter((m) => +m.year >= 2019).map((m) => ({ month: `${m.year}-${String(new Date(`${m.month} 1, 2000`).getMonth() + 1).padStart(2, '0')}`, cpi: parseFloat(m.value) / 100 }));
  return { latest: months[months.length - 1], months };
}

// Month-end 5, 10 and 20-year nominal zero-coupon gilt yields since 1985, for the gilt calculator's
// ranges (how far yields have moved over each length of time). Kept as is if the fetch fails.
async function yieldHistory() {
  const codes = { IUDSNZC: 'y5', IUDMNZC: 'y10', IUDLNZC: 'y20' };
  const url = 'https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/1985&Dateto=now'
    + `&SeriesCodes=${Object.keys(codes).join(',')}&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N`;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`BoE yields ${res.status}`);
  const [head, ...lines] = (await res.text()).trim().split(/\r?\n/);
  const cols = head.split(',').slice(1).map((c) => codes[c]);
  const byMonth = {};
  for (const l of lines) {
    const v = l.split(',');
    const m = new Date(v[0] + ' UTC').toISOString().slice(0, 7);
    const row = (byMonth[m] ??= {});
    cols.forEach((c, i) => { const x = parseFloat(v[i + 1]); if (isFinite(x)) row[c] = +(x / 100).toFixed(6); });
  }
  const months = Object.keys(byMonth).sort();
  if (months.length < 400) throw new Error('BoE yields: too little history');
  const out = { fetched: new Date().toISOString(), source: 'Bank of England nominal zero-coupon yields, month-end (IUDSNZC, IUDMNZC, IUDLNZC)', first: months[0],
    y5: months.map((m) => byMonth[m].y5 ?? null), y10: months.map((m) => byMonth[m].y10 ?? null), y20: months.map((m) => byMonth[m].y20 ?? null) };
  writeFileSync(new URL('../data/gilt-yields.json', import.meta.url), JSON.stringify(out) + '\n');
  console.log(`gilt-yields ${months[0]}..${months[months.length - 1]}`);
}
try { await yieldHistory(); } catch (e) { console.error(`yield history: ${e.message}; keeping previous`); }

const [b, c] = await Promise.all([boe(), ons()]);
const out = {
  fetched: new Date().toISOString(),
  sources: {
    boe: 'Bank of England Statistical Interactive Database (IUDBEDR, IUDMNZC, IUDLNZC, IUDLRZC, IUDLIZC, IUDSRZC, IUDSIZC)',
    ons: 'ONS CPI annual rate 00: all items (D7G7)',
  },
  latest: { ...b.latest, cpi: { value: c.latest.cpi, date: c.latest.month } },
  changes: b.changes,
  monthly: b.monthly.map((m) => ({ ...m, cpi: c.months.find((x) => x.month === m.month)?.cpi ?? null })),
};
writeFileSync(new URL('../data/market-now.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log('market-now', Object.entries(out.latest).map(([k, v]) => `${k} ${(v.value * 100).toFixed(2)}% (${v.date})`).join(', '));
