// Gilt calculator: UK conventional gilts held outside a pension or ISA.
//
// Conventions (DMO): coupons paid semi-annually on the maturity day and six months either side;
// quoted (clean) prices exclude accrued interest; the buyer pays clean + accrued (dirty).
// Yields are semi-annual, as quoted. Ex-dividend periods are ignored.
//
// Tax: coupons are savings income, taxed at the holder's rate after the personal allowance,
// the starting rate for savings (£5,000, reduced by non-savings income above the allowance)
// and the personal savings allowance (£1,000 basic, £500 higher, £0 additional). The gain from
// buying below 100 and holding to redemption is free of Capital Gains Tax. So low-coupon gilts
// suit capital growth, and high-coupon gilts suit income that fits inside those allowances.
import gilts from '../data/gilts.json' with { type: 'json' };
import yieldHist from '../data/gilt-yields.json' with { type: 'json' };
import giltHistory from '../data/gilt-history.json' with { type: 'json' };
import { TAX_2026 } from './tax.js';

export const GILTS = gilts.gilts.map((g) => ({ ...g, ticker: g.ticker ?? g.name.replace('Treasury ', 'T ') }));
export const GILT_PRICES_AS_OF = gilts.asOf;
export const GILT_SOURCE = gilts.source;
export const LOW_COUPON = 0.02;   // below this a gilt's return is mostly tax-free gain
export const HIGH_COUPON = 0.035; // at or above this it is mostly taxable income

const DAY = 864e5;
const d = (s) => (s instanceof Date ? s : new Date(s + 'T00:00:00Z'));
const iso = (t) => new Date(t).toISOString().slice(0, 10);
function addMonths(date, n) {
  const x = new Date(date), day = x.getUTCDate();
  x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n);
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(day, last));
  return x;
}

// UK settlement is T+1 business day.
export function settlementDate(trade = new Date()) {
  const x = new Date(Date.UTC(trade.getUTCFullYear(), trade.getUTCMonth(), trade.getUTCDate()));
  do { x.setUTCDate(x.getUTCDate() + 1); } while ([0, 6].includes(x.getUTCDay()));
  return x;
}

// All coupon dates after `from` up to maturity, plus the coupon date before `from`.
export function couponDates(g, from) {
  const mat = d(g.maturity);
  const out = [];
  let k = 0, c = mat;
  while (c > from) { out.unshift(c); k++; c = addMonths(mat, -6 * k); }
  return { previous: c, next: out };
}

export function accrued(g, settle) {
  const { previous, next } = couponDates(g, settle);
  if (!next.length) return 0;
  return (g.coupon * 100 / 2) * (settle - previous) / (next[0] - previous);
}

// Dirty price per £100 nominal at a semi-annual yield.
export function dirtyPrice(g, y, settle) {
  const { previous, next } = couponDates(g, settle);
  if (!next.length) return 100;
  const f = (next[0] - settle) / (next[0] - previous);
  const v = 1 / (1 + y / 2), c = g.coupon * 100 / 2;
  let p = 0;
  next.forEach((_, i) => { p += c * Math.pow(v, f + i); });
  return p + 100 * Math.pow(v, f + next.length - 1);
}
export const cleanPrice = (g, y, settle) => dirtyPrice(g, y, settle) - accrued(g, settle);

export function yieldFromClean(g, clean, settle) {
  const { previous, next } = couponDates(g, settle);
  if (!next.length) return 0;
  const span = next[0] - previous;
  const f = (next[0] - settle) / span;
  const c = g.coupon * 100 / 2;
  const target = clean + c * (settle - previous) / span;
  let lo = -0.05, hi = 0.3;
  for (let i = 0; i < 55; i++) {
    const m = (lo + hi) / 2, v = 1 / (1 + m / 2);
    let p = 0, vf = Math.pow(v, f);
    for (let j = 0; j < next.length; j++) { p += c * vf; vf *= v; }
    p += 100 * (vf / v);
    if (p > target) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}

// Modified duration: % price change for a 1% move in yield.
export function modifiedDuration(g, y, settle) {
  const h = 0.0001;
  return (dirtyPrice(g, y - h, settle) - dirtyPrice(g, y + h, settle)) / (2 * h * dirtyPrice(g, y, settle));
}

// Tax-free room for savings income this tax year, given other (non-savings) taxable income.
export function savingsAllowance(nonSavingsIncome, t = TAX_2026) {
  const pa = t.personalAllowance;
  const unusedPA = Math.max(0, pa - nonSavingsIncome);
  const startingRate = Math.max(0, 5000 - Math.max(0, nonSavingsIncome - pa));
  const band = nonSavingsIncome + unusedPA + startingRate > pa + t.basicBand ? 'higher' : 'basic';
  const psa = band === 'basic' ? 1000 : nonSavingsIncome > t.additionalThreshold ? 0 : 500;
  return { unusedPA, startingRate, psa, total: unusedPA + startingRate + psa, band };
}

// Tax on a year's gilt interest on top of other income (approximation: interest above the
// tax-free room is taxed at the rate band it falls in).
export function taxOnInterest(interest, nonSavingsIncome, t = TAX_2026) {
  const room = savingsAllowance(nonSavingsIncome, t).total;
  const taxable = Math.max(0, interest - room);
  const topOfBasic = t.personalAllowance + t.basicBand;
  const start = nonSavingsIncome + room;
  const inBasic = Math.max(0, Math.min(taxable, topOfBasic - start));
  return inBasic * t.rates.basic + (taxable - inBasic) * t.rates.higher;
}

// Buy `amount` (£, including accrued) of a gilt. Returns the holding and every cash flow.
// Tax on coupons: either a flat marginal `taxRate`, or computed per tax year from `otherIncome`.
export function giltHolding(g, amount, { settle = settlementDate(), taxRate = null, otherIncome = null, yieldShift = 0 } = {}) {
  const y0 = yieldFromClean(g, g.price, settle);
  const dirty = g.price + accrued(g, settle);
  const nominal = amount / dirty * 100;
  const coupon = nominal * g.coupon / 2;
  const { next } = couponDates(g, settle);
  const flows = next.map((t, i) => ({ date: iso(t), gross: coupon, redemption: i === next.length - 1 ? nominal : 0 }));
  // tax per UK tax year (6 April to 5 April)
  const taxYear = (s) => { const x = d(s); return x.getUTCMonth() > 3 || (x.getUTCMonth() === 3 && x.getUTCDate() >= 6) ? x.getUTCFullYear() : x.getUTCFullYear() - 1; };
  const byYear = {};
  for (const f of flows) (byYear[taxYear(f.date)] ??= []).push(f);
  for (const [, fs] of Object.entries(byYear)) {
    const total = fs.reduce((a, f) => a + f.gross, 0);
    const tax = otherIncome != null ? taxOnInterest(total, otherIncome) : total * (taxRate ?? 0);
    for (const f of fs) { f.tax = total ? tax * f.gross / total : 0; f.net = f.gross - f.tax; f.taxYear = `${taxYear(f.date)}/${String(taxYear(f.date) + 1).slice(2)}`; }
  }
  const grossIncome = flows.reduce((a, f) => a + f.gross, 0);
  const netIncome = flows.reduce((a, f) => a + f.net, 0);
  const years = (d(g.maturity) - settle) / (365.25 * DAY);
  // after-tax yield: IRR of -amount, net coupons, redemption
  const irr = (() => {
    const pts = flows.map((f) => [f.net + f.redemption, 2 * (d(f.date) - settle) / (365.25 * DAY)]);
    let lo = -0.5, hi = 0.5;
    for (let i = 0; i < 55; i++) {
      const m = (lo + hi) / 2, base = 1 + m / 2;
      let pv = 0;
      for (let j = 0; j < pts.length; j++) pv += pts[j][0] / Math.pow(base, pts[j][1]);
      if (pv > amount) lo = m; else hi = m;
    }
    return (lo + hi) / 2;
  })();
  return {
    gilt: g, settle: iso(settle), amount, nominal, dirty, cleanPrice: g.price, accrued: accrued(g, settle),
    yield: y0, duration: modifiedDuration(g, y0, settle), years,
    couponEvery6Months: coupon, flows, grossIncome, netIncome,
    taxFreeGain: nominal - amount + accrued(g, settle) * nominal / 100, // redemption minus clean cost
    redemption: nominal, maturity: g.maturity,
    netYield: irr,
  };
}

// Capital value (clean, £) over time if the yield moves by `shiftBp` straight after buying and
// stays there. Every path ends at the nominal: held to maturity, the moves wash out.
export function valuePath(h, shiftBp = 0, { points = 60 } = {}) {
  const g = h.gilt, s = d(h.settle), mat = d(g.maturity);
  const y = h.yield + shiftBp / 10000;
  const out = [];
  for (let i = 0; i <= points; i++) {
    const t = new Date(s.getTime() + (mat - s) * i / points);
    const clean = i === points ? 100 : cleanPrice(g, y, t);
    out.push({ date: iso(t), value: h.nominal * clean / 100 });
  }
  return out;
}

// What the holding is worth at `horizon` (ISO date) under each yield move, with the net
// coupons received by then, against what was paid.
export function rateScenarios(h, horizon, shifts = [-200, -150, -100, -50, 0, 50, 100, 150, 200]) {
  const g = h.gilt, t = d(horizon) > d(g.maturity) ? d(g.maturity) : d(horizon);
  const received = h.flows.filter((f) => d(f.date) <= t);
  const income = received.reduce((a, f) => a + f.net, 0);
  const years = Math.max(1 / 365, (t - d(h.settle)) / (365.25 * DAY));
  return shifts.map((bp) => {
    const y = h.yield + bp / 10000;
    const atMaturity = t >= d(g.maturity);
    const capital = atMaturity ? h.nominal : h.nominal * cleanPrice(g, y, t) / 100;
    const valueNow = h.nominal * cleanPrice(g, y, d(h.settle)) / 100;
    const total = capital + income;
    return { bp, yield: y, valueNow, changeNow: valueNow - h.nominal * g.price / 100, capital, income, total,
      gain: total - h.amount, annualised: Math.pow(total / h.amount, 1 / years) - 1 };
  });
}

// Size a holding of `g` so its coupons fill this year's tax-free savings room.
export function incomePlan(g, nonSavingsIncome, settle = settlementDate()) {
  const room = savingsAllowance(nonSavingsIncome);
  const nominal = room.total / g.coupon;
  const dirty = g.price + accrued(g, settle);
  return { ...room, nominal, cost: nominal * dirty / 100, every6Months: room.total / 2 };
}

// ---- earlier API (used by insights and tests) ----
export const SAMPLE_GILTS = GILTS.filter((g) => ['TN28', 'TG28', 'TG29', 'TG30'].includes(g.ticker));
export const PRICES_AS_OF = GILT_PRICES_AS_OF.slice(0, 10);
export function giltAfterTax(g, marginalRate, settle = settlementDate()) {
  const s = d(typeof settle === 'string' ? settle : iso(settle));
  const h = giltHolding(g, 10000, { settle: s, taxRate: marginalRate });
  const coupons = h.grossIncome;
  const gain = h.nominal - h.amount;
  return { ...g, years: h.years, grossYield: h.yield, netYield: h.netYield, grossEquivalent: h.netYield / (1 - marginalRate),
    taxFreeShareOfReturn: Math.max(0, gain / (gain + coupons)) };
}

// ---------- volatility ranges ----------
// How far gilt yields have moved over each length of time, from Bank of England month-end
// zero-coupon yields since 1985. The average drift is removed (yields fell for most of that period),
// so the ranges are symmetric: a measure of how much yields swing, not a forecast of direction.
export const YIELD_HISTORY = yieldHist;
const TENORS = [[5, 'y5'], [10, 'y10'], [20, 'y20']];
function moveSdFor(key, k, lookbackYears) {
  const x = yieldHist[key], n = x.length, from = Math.max(0, n - 1 - Math.round(lookbackYears * 12));
  const ch = [];
  for (let i = from; i + k < n; i++) if (x[i] != null && x[i + k] != null) ch.push(x[i + k] - x[i]);
  if (ch.length < 24) return null;
  const m = ch.reduce((a, b) => a + b, 0) / ch.length;
  return Math.sqrt(ch.reduce((a, b) => a + (b - m) ** 2, 0) / (ch.length - 1));
}
// Typical (one standard deviation) yield move over `months`, for one benchmark maturity. When the
// look-back is too short to measure long horizons directly, the shorter-horizon figure is scaled
// by the shape seen over the full history.
const sdCache = new Map();
function tenorSd(key, months, lookbackYears) {
  const ck = `${key}|${months}|${lookbackYears}`;
  if (sdCache.has(ck)) return sdCache.get(ck);
  let v = moveSdFor(key, months, lookbackYears);
  if (v == null) {
    let k = months;
    while (k > 1 && moveSdFor(key, k, lookbackYears) == null) k = Math.floor(k * 0.75);
    const base = moveSdFor(key, k, lookbackYears), fullK = moveSdFor(key, k, 99), fullM = moveSdFor(key, months, 99);
    v = base != null && fullK && fullM ? base * fullM / fullK : null;
  }
  sdCache.set(ck, v);
  return v;
}
export function yieldMoveSd(tenorYears, months, lookbackYears = 10) {
  if (months <= 0) return 0;
  const t = Math.min(20, Math.max(5, tenorYears));
  const i = t <= 10 ? 0 : 1;
  const [t0, k0] = TENORS[i], [t1, k1] = TENORS[i + 1];
  const a = tenorSd(k0, months, lookbackYears), b = tenorSd(k1, months, lookbackYears);
  if (a == null || b == null) return a ?? b ?? null;
  return a + (b - a) * (t - t0) / (t1 - t0);
}
export const YIELD_MOVE_PERIODS = [[1, '1 month'], [3, '3 months'], [6, '6 months'], [12, '1 year'], [24, '2 years'], [60, '5 years']];
export function yieldMoveTable(lookbackYears = 10) {
  return TENORS.map(([t]) => ({ tenor: t, moves: YIELD_MOVE_PERIODS.map(([k]) => yieldMoveSd(t, k, lookbackYears)) }));
}

// Capital value bands over the life of a holding: at each date, the clean value if the yield had
// moved by one or two typical moves for that much elapsed time (using the gilt's remaining maturity
// then), plus the net interest received by that date. One move either side covers about 2 in 3
// outcomes, two moves about 19 in 20, if moves are roughly normal.
function bandPoint(h, t, lookbackYears) {
  const g = h.gilt, s = d(h.settle), mat = d(g.maturity);
  const atMat = t >= mat;
  const years = (Math.min(t, mat) - s) / (365.25 * DAY), left = Math.max(0, (mat - t) / (365.25 * DAY));
  const sd = atMat ? 0 : yieldMoveSd(left, Math.round(years * 12), lookbackYears) ?? 0;
  const val = (dy) => (atMat ? h.nominal : h.nominal * cleanPrice(g, h.yield + dy, t) / 100);
  const income = h.flows.filter((f) => d(f.date) <= t).reduce((a, f) => a + f.net, 0);
  return { date: iso(atMat ? mat : t), years, sd, base: val(0), hi1: val(-sd), lo1: val(sd), hi2: val(-2 * sd), lo2: val(2 * sd), income };
}
export function volBands(h, { lookbackYears = 10, points = 48 } = {}) {
  const s = d(h.settle), mat = d(h.gilt.maturity);
  const out = [];
  for (let i = 0; i <= points; i++) out.push(bandPoint(h, new Date(s.getTime() + (mat - s) * i / points), lookbackYears));
  return out;
}
export const bandAt = (h, dateIso, { lookbackYears = 10 } = {}) => bandPoint(h, d(dateIso), lookbackYears);

// Index-linked gilts (real yields, RPI-linked), for the parking comparison.
export const LINKERS = gilts.linkers ?? [];

const MATURITY_BUCKETS = {
  all: () => true,
  short: (y) => y <= 5,
  mid: (y) => y > 5 && y <= 10,
  long: (y) => y > 10 && y <= 20,
  ultra: (y) => y > 20,
};

// Full pricing series for the Gilt calculator table: clean & dirty prices, accrued interest,
// pull to par, gross & after-tax yields, savings-equivalent rate, and duration across all
// live gilts in the chosen series ('aim', 'all', or 'linkers') and maturity bucket.
export function giltPricingSeries({
  settle = settlementDate(),
  mode = 'growth',
  taxRate = 0.4,
  otherIncome = 12548,
  series = 'aim',
  maturity = 'all',
  amount = 100000,
} = {}) {
  const s = d(typeof settle === 'string' ? settle : iso(settle));
  const todayIso = iso(s);
  const inBucket = MATURITY_BUCKETS[maturity] ?? MATURITY_BUCKETS.all;

  if (series === 'linkers') {
    return LINKERS
      .filter((g) => g.maturity > todayIso)
      .map((g) => {
        const years = (d(g.maturity) - s) / (365.25 * DAY);
        return {
          kind: 'linker',
          name: g.name,
          shortName: g.name.replace(/^Treasury Index-Linked\s+/i, 'IL '),
          ticker: g.ticker ?? g.name.replace(/^Treasury Index-Linked\s+/i, 'IL '),
          maturity: g.maturity,
          years,
          coupon: g.coupon,
          cleanPrice: g.price,
          realYield: g.realYield,
        };
      })
      .filter((r) => inBucket(r.years))
      .sort((a, b) => a.maturity.localeCompare(b.maturity));
  }

  const list = GILTS.filter((g) => {
    if (g.maturity <= todayIso) return false;
    if (series === 'aim') return mode === 'growth' ? g.coupon < LOW_COUPON : g.coupon >= HIGH_COUPON;
    return true;
  });

  const baseAmt = Math.max(1000, amount);
  return list
    .map((g) => {
      const h = giltHolding(g, baseAmt, mode === 'growth' ? { settle: s, taxRate } : { settle: s, otherIncome });
      const pullToPar = 100 - g.price;
      const gain = h.nominal - baseAmt;
      const taxFreeShare = Math.max(0, gain) / (Math.max(0, gain) + h.grossIncome || 1);
      const savingsEquiv = mode === 'growth' && taxRate > 0 ? h.netYield / (1 - taxRate) : h.netYield;
      return {
        kind: 'conventional',
        name: g.name,
        shortName: g.name.replace(/^Treasury\s+/i, ''),
        ticker: g.ticker,
        maturity: g.maturity,
        years: h.years,
        coupon: g.coupon,
        cleanPrice: g.price,
        accrued: h.accrued,
        dirtyPrice: h.dirty,
        pullToPar,
        grossYield: h.yield,
        quotedYield: g.quotedYield,
        netYield: h.netYield,
        savingsEquiv,
        taxFreeShare,
        duration: h.duration,
        annualCoupon: h.nominal * g.coupon,
        isLowCoupon: g.coupon < LOW_COUPON,
        isHighCoupon: g.coupon >= HIGH_COUPON,
      };
    })
    .filter((r) => inBucket(r.years))
    .sort((a, b) => a.maturity.localeCompare(b.maturity));
}

// ---------- historical daily closing prices ----------
export const GILT_HISTORY = giltHistory;

function boeCurveYield(row, tenorYears) {
  const [, br, y5, y10, y20] = row;
  const t = Math.max(0, tenorYears);
  const y0 = br ?? y5;
  if (t <= 5) return y0 + (y5 - y0) * (t / 5);
  if (t <= 10) return y5 + (y10 - y5) * ((t - 5) / 5);
  if (t <= 20) return y10 + (y20 - y10) * ((t - 10) / 10);
  return y20;
}

function tradingDay(isoDate) {
  const dt = new Date(isoDate + 'T12:00:00Z');
  const dow = dt.getUTCDay();
  if (dow === 6) dt.setUTCDate(dt.getUTCDate() - 1);
  else if (dow === 0) dt.setUTCDate(dt.getUTCDate() - 2);
  return dt.toISOString().slice(0, 10);
}

// Daily closing clean prices & yields for one conventional gilt:
// actual observed closes from data/gilt-history.json, backfilled seamlessly before the first
// observed capture using the Bank of England daily nominal zero-coupon curve anchored to the
// gilt's observed spread. `period` is 'obs' (observed only), '1m', '3m', or '1y'.
export function giltClosingHistory(g, { period = '1m' } = {}) {
  if (!g) return { period, rows: [], observedCount: 0, curveCount: 0 };
  const mat = d(g.maturity);
  const obsDates = giltHistory.observedDates ?? [];
  const obsArr = giltHistory.observed?.[g.name] ?? [];
  const obsMap = new Map();
  for (let i = 0; i < obsDates.length; i++) {
    const entry = obsArr[i];
    if (entry && Number.isFinite(entry[0])) {
      const y = Number.isFinite(entry[1]) ? entry[1] : yieldFromClean(g, entry[0], d(obsDates[i]));
      obsMap.set(obsDates[i], { date: obsDates[i], price: entry[0], yield: y, source: 'observed' });
    }
  }
  const snapDate = tradingDay(GILT_PRICES_AS_OF.slice(0, 10));
  if (!obsMap.has(snapDate) && Number.isFinite(g.price)) {
    const y = Number.isFinite(g.quotedYield) ? g.quotedYield : yieldFromClean(g, g.price, d(snapDate));
    obsMap.set(snapDate, { date: snapDate, price: g.price, yield: y, source: 'observed' });
  }
  const observedRows = [...obsMap.values()].sort((a, b) => a.date.localeCompare(b.date));

  let combined = observedRows;
  if (period !== 'obs' && Array.isArray(giltHistory.boeDaily) && giltHistory.boeDaily.length) {
    const boe = giltHistory.boeDaily;
    const anchor = observedRows[0];
    const anchorDate = anchor ? anchor.date : snapDate;
    const anchorPrice = anchor ? anchor.price : g.price;
    const anchorTenor = Math.max(0.1, (mat - d(anchorDate)) / (365.25 * DAY));
    const anchorYield = yieldFromClean(g, anchorPrice, d(anchorDate));
    let boeAnchor = boe[boe.length - 1];
    for (let i = boe.length - 1; i >= 0; i--) {
      if (boe[i][0] <= anchorDate) { boeAnchor = boe[i]; break; }
    }
    const spread = anchorYield - boeCurveYield(boeAnchor, anchorTenor);
    const earliestObs = observedRows[0]?.date ?? '9999-12-31';
    const curveRows = [];
    for (const row of boe) {
      const dtIso = row[0];
      if (dtIso >= earliestObs || dtIso >= g.maturity) continue;
      const dt = d(dtIso);
      const yrs = (mat - dt) / (365.25 * DAY);
      if (yrs < 0.08) continue;
      const y = Math.max(-0.02, boeCurveYield(row, yrs) + spread);
      const price = Math.round(cleanPrice(g, y, dt) * 100) / 100;
      if (Number.isFinite(price) && price > 10 && price < 300) {
        curveRows.push({ date: dtIso, price, yield: y, source: 'curve' });
      }
    }
    combined = [...curveRows, ...observedRows].sort((a, b) => a.date.localeCompare(b.date));
  }

  const withDiffs = combined.map((r, i) => {
    const prev = i > 0 ? combined[i - 1] : null;
    return {
      ...r,
      change: prev ? r.price - prev.price : 0,
      changePct: prev && prev.price ? (r.price - prev.price) / prev.price : 0,
      yieldChangeBp: prev ? (r.yield - prev.yield) * 1e4 : 0,
    };
  });

  const limits = { obs: withDiffs.length, '1m': 23, '3m': 66, '1y': 255 };
  const n = limits[period] ?? 23;
  const rows = period === 'obs' ? withDiffs : withDiffs.slice(-n);
  const first = rows[0] ?? null;
  const latest = rows[rows.length - 1] ?? null;
  let high = latest, low = latest;
  for (const r of rows) {
    if (high == null || r.price > high.price) high = r;
    if (low == null || r.price < low.price) low = r;
  }
  const observedCount = rows.filter((r) => r.source === 'observed').length;
  const curveCount = rows.length - observedCount;
  return {
    period,
    rows,
    first,
    latest,
    periodChange: first && latest ? latest.price - first.price : 0,
    periodChangePct: first && latest && first.price ? (latest.price - first.price) / first.price : 0,
    periodYieldBp: first && latest ? (latest.yield - first.yield) * 1e4 : 0,
    high,
    low,
    observedCount,
    curveCount,
  };
}
