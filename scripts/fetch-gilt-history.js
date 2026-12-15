// Maintain data/gilt-history.json:
//   1. Observed daily closing snapshots from data/gilts.json (seeded from git history on first run,
//      then appended each time fetch-gilts.js / fetch-gilt-history.js runs).
//   2. Daily Bank of England nominal zero-coupon yield curve (IUDBEDR, IUDSNZC, IUDMNZC, IUDLNZC)
//      going back ~15 months so any selected gilt has a full 1m/3m/1y daily closing price chart &
//      table (curve-implied before the first observed capture, clearly tagged in the UI).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

const HIST_PATH = new URL('../data/gilt-history.json', import.meta.url);
const GILTS_PATH = new URL('../data/gilts.json', import.meta.url);

const MON = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
const parseBoeDate = (s) => {
  const m = s.trim().match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/);
  if (!m || !MON[m[2]]) return null;
  return `${m[3]}-${MON[m[2]]}-${m[1].padStart(2, '0')}`;
};
const num = (s) => {
  const v = parseFloat(String(s ?? '').trim());
  return Number.isFinite(v) ? v / 100 : null;
};

// Map weekend snapshot timestamps back to Friday when markets are closed, so Sat/Sun refreshes
// update Friday's final close rather than creating duplicate weekend rows.
function tradingDate(isoDate) {
  const dt = new Date(isoDate + 'T12:00:00Z');
  const dow = dt.getUTCDay();
  if (dow === 6) dt.setUTCDate(dt.getUTCDate() - 1);
  else if (dow === 0) dt.setUTCDate(dt.getUTCDate() - 2);
  return dt.toISOString().slice(0, 10);
}

function addSnapshot(byDate, snap) {
  if (!snap?.asOf || !Array.isArray(snap.gilts)) return;
  const rawDate = String(snap.asOf).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) return;
  const d = tradingDate(rawDate);
  const prev = byDate.get(d);
  // Keep the latest timestamp for each trading date (e.g. Friday evening close beats Friday morning).
  if (prev && prev.asOf >= snap.asOf) return;
  const map = {};
  for (const g of snap.gilts) {
    if (g.name && Number.isFinite(g.price) && Number.isFinite(g.quotedYield)) {
      map[g.name] = [Math.round(g.price * 100) / 100, Math.round(g.quotedYield * 1e6) / 1e6];
    }
  }
  byDate.set(d, { asOf: snap.asOf, map });
}

function loadExistingObserved() {
  const byDate = new Map();
  if (existsSync(HIST_PATH)) {
    try {
      const prev = JSON.parse(readFileSync(HIST_PATH, 'utf8'));
      const dates = prev.observedDates ?? [];
      for (let i = 0; i < dates.length; i++) {
        const d = tradingDate(dates[i]);
        const map = {};
        for (const [name, arr] of Object.entries(prev.observed ?? {})) {
          if (arr[i] != null) map[name] = arr[i];
        }
        byDate.set(d, { asOf: dates[i] + 'T23:59', map });
      }
    } catch {}
  }
  // Seed from git history of data/gilts.json if available.
  try {
    const shas = execSync('git log --reverse --format=%H -- data/gilts.json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .trim().split('\n').filter(Boolean);
    for (const sha of shas) {
      try {
        const raw = execSync(`git show ${sha}:data/gilts.json`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
        addSnapshot(byDate, JSON.parse(raw));
      } catch {}
    }
  } catch {}
  // Always merge current working data/gilts.json on top.
  if (existsSync(GILTS_PATH)) {
    try { addSnapshot(byDate, JSON.parse(readFileSync(GILTS_PATH, 'utf8'))); } catch {}
  }
  return byDate;
}

async function fetchBoeDaily() {
  const start = new Date();
  start.setUTCMonth(start.getUTCMonth() - 15);
  const monNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const from = `01/${monNames[start.getUTCMonth()]}/${start.getUTCFullYear()}`;
  const url = `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=${from}&Dateto=now&SeriesCodes=IUDBEDR,IUDSNZC,IUDMNZC,IUDLNZC&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) pension-planner/0.4' } });
  if (!res.ok) throw new Error(`BoE daily curve ${res.status}`);
  const text = await res.text();
  const lines = text.trim().split(/\r?\n/);
  const headerIdx = lines.findIndex((l) => l.includes('IUDSNZC'));
  if (headerIdx < 0) throw new Error('BoE CSV missing expected columns');
  const cols = lines[headerIdx].split(',').map((s) => s.trim());
  const iBr = cols.indexOf('IUDBEDR'), i5 = cols.indexOf('IUDSNZC'), i10 = cols.indexOf('IUDMNZC'), i20 = cols.indexOf('IUDLNZC');
  const rows = [];
  let lastBr = null;
  for (const line of lines.slice(headerIdx + 1)) {
    const parts = line.split(',');
    const d = parseBoeDate(parts[0] ?? '');
    if (!d) continue;
    const br = num(parts[iBr]);
    if (br != null) lastBr = br;
    const y5 = num(parts[i5]), y10 = num(parts[i10]), y20 = num(parts[i20]);
    if (y5 == null || y10 == null || y20 == null) continue;
    rows.push([
      d,
      lastBr != null ? Math.round(lastBr * 1e6) / 1e6 : null,
      Math.round(y5 * 1e6) / 1e6,
      Math.round(y10 * 1e6) / 1e6,
      Math.round(y20 * 1e6) / 1e6,
    ]);
  }
  rows.sort((a, b) => a[0].localeCompare(b[0]));
  return rows;
}

const byDate = loadExistingObserved();
const observedDates = [...byDate.keys()].sort().slice(-400);
const allNames = new Set();
for (const d of observedDates) {
  for (const name of Object.keys(byDate.get(d).map)) allNames.add(name);
}
const observed = {};
for (const name of [...allNames].sort()) {
  const arr = observedDates.map((d) => byDate.get(d).map[name] ?? null);
  if (arr.some((x) => x != null)) observed[name] = arr;
}

let boeDaily = [];
if (existsSync(HIST_PATH)) {
  try { boeDaily = JSON.parse(readFileSync(HIST_PATH, 'utf8')).boeDaily ?? []; } catch {}
}
try {
  const fresh = await fetchBoeDaily();
  if (fresh.length >= 100) boeDaily = fresh;
} catch (err) {
  console.error('BoE daily fetch skipped/failed:', err.message);
}

const out = {
  fetched: new Date().toISOString(),
  source: 'Observed daily closes from giltcalculator.co.uk + Bank of England daily nominal zero-coupon curve (IUDBEDR, IUDSNZC, IUDMNZC, IUDLNZC)',
  observedDates,
  observed,
  boeDaily,
};
writeFileSync(HIST_PATH, JSON.stringify(out) + '\n');
console.log(`gilt-history: ${observedDates.length} observed trading days (${observedDates[0]} to ${observedDates[observedDates.length - 1]}), ${Object.keys(observed).length} gilts, ${boeDaily.length} BoE daily curve days`);
