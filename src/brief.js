// Market Brief & Dynamic Portfolio Risk Engine.
// Layer 1 (deterministic): cross-asset 1w / 1m / 3m movers across equity indices, sectors,
// tech leaders, commodities, UK gilts/rates, GBP FX and VIX, ranked by volatility-adjusted
// moves (z-scores) to auto-detect the most relevant timeframe and dynamic portfolio risks.
// Layer 2 (narrative): merges verified daily weekday news digest from data/market-brief.json.
import assets from '../data/assets.json' with { type: 'json' };
import marketNow from '../data/market-now.json' with { type: 'json' };
import briefDigest from '../data/market-brief.json' with { type: 'json' };
import { VALUATION_NOW, AI_NOW } from './markets.js';

export const BRIEF_DIGEST = briefDigest;
export const BRIEF_PERIODS = ['r1w', 'r1m', 'r3m'];
export const PERIOD_LABELS = { r1w: '1 week', r1m: '1 month', r3m: '3 months' };
const PERIOD_DAYS = { r1w: 5, r1m: 21, r3m: 63 };

// Fallback daily volatility when a series lacks a trailing daily vol1d field.
const FALLBACK_VOL = {
  Index: 0.011,
  Sector: 0.012,
  Tech: 0.024,
  Commodity: 0.017,
  FX: 0.0055,
  Rates: 0.00055, // ~5.5 bps/day for UK gilt yields
  Gauge: 0.075,
};

const ASSET_LINK = {
  spx: '#m-spx', ndx: '#m-ndx', ftse: '#m-ftse', nikkei: '#m-nikkei',
  kospi: '#m-kospi', hsi: '#m-hsi', taiex: '#m-taiex', nifty: '#m-nifty',
  sox: '#eq-ai', gold: '#m-gold', silver: '#m-silver', platinum: '#m-platinum',
  copper: '#m-copper', brent: '#m-brent',
  gbpusd: '#eq-growth', gbpjpy: '#eq-growth', gbpeur: '#eq-growth',
};

const RATE_META = [
  ['gilt10', 'UK 10-year gilt yield', '#sec-gilts'],
  ['gilt20', 'UK 20-year gilt yield', '#sec-gilts'],
  ['real20', 'UK 20-year real yield', '#sec-gilts'],
  ['implied20', 'UK 20-year implied inflation', '#sec-gilts'],
  ['bankRate', 'Bank of England Rate', '#sec-park'],
];

function dailyVolFromPrices(vals) {
  const rs = [];
  for (let i = 1; i < vals.length; i++) if (vals[i] > 0 && vals[i - 1] > 0) rs.push(vals[i] / vals[i - 1] - 1);
  if (rs.length < 15) return null;
  const m = rs.reduce((s, x) => s + x, 0) / rs.length;
  return Math.sqrt(rs.reduce((s, x) => s + (x - m) ** 2, 0) / (rs.length - 1));
}

function zScore(move, days, vol1d, fallback) {
  if (move == null || !isFinite(move)) return null;
  const v = vol1d && vol1d > 1e-6 ? vol1d : fallback;
  return move / (v * Math.sqrt(days));
}

function withZ(item) {
  const fb = FALLBACK_VOL[item.category] ?? 0.012;
  return {
    ...item,
    z1w: zScore(item.r1w, PERIOD_DAYS.r1w, item.vol1d, fb),
    z1m: zScore(item.r1m, PERIOD_DAYS.r1m, item.vol1d, fb),
    z3m: zScore(item.r3m, PERIOD_DAYS.r3m, item.vol1d, fb),
  };
}

// Collect normalized cross-asset movers across all tracked asset classes.
export function collectMovers() {
  const items = [];
  const seen = new Set();
  const push = (item) => {
    if (!item || seen.has(item.id)) return;
    seen.add(item.id);
    items.push(withZ(item));
  };

  // 1. Equity indices, commodities, and GBP FX from daily pulse (preferred) or monthly fallback.
  const pulseList = assets.pulse?.list ?? [];
  if (pulseList.length) {
    for (const p of pulseList) {
      push({
        id: p.id,
        symbol: p.symbol,
        name: p.name,
        category: p.group,
        unit: 'pct',
        last: p.last,
        asOf: p.asOf,
        r1w: p.r1w,
        r1m: p.r1m,
        r3m: p.r3m,
        fromHigh: p.fromHigh ?? null,
        vol1d: p.vol1d ?? null,
        linkHash: ASSET_LINK[p.id] ?? '#equities',
      });
    }
  } else {
    // Fallback before the first pulse fetch: derive 1m and 3m from monthly arrays.
    for (const a of assets.assets ?? []) {
      const px = a.px ?? [];
      const n = px.length;
      if (n < 4) continue;
      const last = a.last?.price ?? px[n - 1];
      const cat = a.group === 'commodity' ? 'Commodity' : 'Index';
      push({
        id: a.id,
        symbol: a.symbol,
        name: a.name,
        category: cat,
        unit: 'pct',
        last,
        asOf: a.last?.time?.slice(0, 10) ?? assets.fetched?.slice(0, 10),
        r1w: null,
        r1m: px[n - 2] ? last / px[n - 2] - 1 : null,
        r3m: px[n - 4] ? last / px[n - 4] - 1 : null,
        fromHigh: null,
        vol1d: null,
        linkHash: ASSET_LINK[a.id] ?? (cat === 'Commodity' ? '#commodities' : '#equities'),
      });
    }
    for (const [ccy, label, id] of [['USD', 'Pound vs dollar', 'gbpusd'], ['JPY', 'Pound vs yen', 'gbpjpy']]) {
      const v = assets.fx?.[ccy]?.v;
      if (!v || v.length < 4) continue;
      const n = v.length;
      push({
        id,
        symbol: `GBP${ccy}=X`,
        name: label,
        category: 'FX',
        unit: 'pct',
        last: v[n - 1],
        asOf: assets.fetched?.slice(0, 10),
        r1w: null,
        r1m: v[n - 2] ? v[n - 1] / v[n - 2] - 1 : null,
        r3m: v[n - 4] ? v[n - 1] / v[n - 4] - 1 : null,
        fromHigh: null,
        vol1d: null,
        linkHash: '#eq-growth',
      });
    }
  }

  // 2. Rotation ETFs (sectors, styles, regions, safe havens) + VIX.
  // Skip ^FTSE and GLD if already covered in pulse so we don't double-count the same move.
  const skipRot = new Set(pulseList.length ? ['^FTSE', 'GLD'] : []);
  for (const r of assets.rotation?.list ?? []) {
    if (skipRot.has(r.symbol)) continue;
    const isGauge = r.group === 'Gauge';
    // Approximate daily vol from weekly sparkline when vol1d not yet fetched.
    const approxVol1d = r.vol1d ?? (r.weekly?.length > 15 ? dailyVolFromPrices(r.weekly) / Math.sqrt(5) : null);
    push({
      id: r.symbol,
      symbol: r.symbol,
      name: r.name,
      category: isGauge ? 'Gauge' : 'Sector',
      subGroup: r.group,
      unit: 'pct',
      last: r.last,
      asOf: r.asOf,
      r1w: r.r1w,
      r1m: r.r1m,
      r3m: r.r3m,
      fromHigh: r.fromHigh ?? null,
      vol1d: approxVol1d,
      linkHash: r.symbol === 'GLD' ? '#m-gold' : r.symbol === 'TLT' || r.symbol === 'SHY' ? '#sec-gilts' : '#eq-now',
    });
  }

  // 3. Individual big-tech / AI stocks (from 5y daily series).
  const st = assets.stocks;
  if (st?.dates?.length > 70 && st.list?.length) {
    const n = st.dates.length;
    const asOf = st.dates[n - 1];
    for (const s of st.list) {
      if (s.group === 'Benchmark') continue;
      const px = s.px;
      const last = s.now ?? px[n - 1];
      const ry = px.slice(-253).filter((v) => v != null && v > 0);
      push({
        id: s.symbol,
        symbol: s.symbol,
        name: s.name,
        category: 'Tech',
        subGroup: s.group,
        unit: 'pct',
        last,
        asOf,
        r1w: px[n - 6] ? last / px[n - 6] - 1 : null,
        r1m: px[n - 22] ? last / px[n - 22] - 1 : null,
        r3m: px[n - 64] ? last / px[n - 64] - 1 : null,
        fromHigh: ry.length ? last / Math.max(...ry) - 1 : null,
        vol1d: dailyVolFromPrices(ry),
        linkHash: `#t-${s.symbol}`,
      });
    }
  }

  // 4. UK Rates & Gilts (from daily changes in market-now.json or monthly fallback).
  const ch = marketNow.changes ?? {};
  const mm = marketNow.monthly ?? [];
  const mn = mm.length;
  for (const [key, name, linkHash] of RATE_META) {
    const c = ch[key];
    const latest = marketNow.latest?.[key];
    if (!latest) continue;
    const d1w = c ? c.d1w : null;
    const d1m = c ? c.d1m : (mn >= 2 && mm[mn - 2][key] != null ? latest.value - mm[mn - 2][key] : null);
    const d3m = c ? c.d3m : (mn >= 4 && mm[mn - 4][key] != null ? latest.value - mm[mn - 4][key] : null);
    push({
      id: key,
      symbol: key.toUpperCase(),
      name,
      category: 'Rates',
      unit: 'bps',
      last: latest.value,
      asOf: latest.date,
      r1w: d1w,
      r1m: d1m,
      r3m: d3m,
      fromHigh: null,
      vol1d: c?.vol1d ?? (key === 'bankRate' ? 0.0004 : FALLBACK_VOL.Rates),
      linkHash,
    });
  }

  return items;
}

// Rank biggest movers for a period using a blend of volatility-adjusted sigma (|z|)
// and absolute magnitude, keeping cross-asset diversity (avoiding 5 single tech stocks taking every slot).
export function topMovers(movers, period = 'r1m', { limit = 6, maxPerCategory = 2 } = {}) {
  const zKey = 'z' + period.slice(1);
  const scored = movers
    .filter((m) => m[period] != null && isFinite(m[period]) && m[zKey] != null)
    .map((m) => {
      const absZ = Math.abs(m[zKey]);
      // Cross-asset importance weighting: broad indices, commodities, sectors, rates, FX beat single stocks on ties.
      const catWeight = m.category === 'Tech' ? 0.72 : m.category === 'Gauge' ? 0.85 : 1.0;
      const magBoost = m.unit === 'bps' ? Math.min(Math.abs(m[period]) * 100, 1.5) : Math.min(Math.abs(m[period]) * 4, 1.5);
      return { ...m, move: m[period], z: m[zKey], score: (absZ * 0.75 + magBoost * 0.25) * catWeight };
    })
    .sort((a, b) => b.score - a.score);

  const out = [];
  const counts = {};
  for (const m of scored) {
    const cap = m.category === 'Tech' ? 1 : maxPerCategory;
    if ((counts[m.category] ?? 0) >= cap) continue;
    counts[m.category] = (counts[m.category] ?? 0) + 1;
    out.push(m);
    if (out.length >= limit) break;
  }
  return out;
}

// Score 1w, 1m, 3m to automatically decide which timeframe holds the dominant market signal right now.
export function detectDominantPeriod(movers) {
  const scores = {};
  const details = {};
  for (const p of BRIEF_PERIODS) {
    const zKey = 'z' + p.slice(1);
    const top = topMovers(movers, p, { limit: 6, maxPerCategory: 2 });
    if (!top.length) { scores[p] = 0; details[p] = { meanZ: 0, breadth: 0, bigCount: 0 }; continue; }
    const meanZ = top.reduce((s, x) => s + Math.abs(x[zKey]), 0) / top.length;
    const bigCount = movers.filter((m) => m[zKey] != null && Math.abs(m[zKey]) >= 1.5).length;
    const cats = new Set(top.filter((x) => Math.abs(x[zKey]) >= 1.2).map((x) => x.category)).size;
    // Slight preference for 1m over 3m on close ties (more actionable for dynamic management),
    // and allow 1w to lead when a sharp fresh shock hits across multiple asset classes.
    const recency = p === 'r1w' ? 1.04 : p === 'r1m' ? 1.02 : 1.0;
    scores[p] = +((meanZ * 0.6 + Math.min(cats, 5) * 0.22 + Math.min(bigCount / 10, 1.2) * 0.18) * recency).toFixed(3);
    details[p] = { meanZ: +meanZ.toFixed(2), breadth: cats, bigCount };
  }

  // Detect tension between 1w and 3m across rotation sectors.
  const rot = (assets.rotation?.list ?? []).filter((x) => x.group !== 'Gauge' && x.r1w != null && x.r3m != null);
  let same = 0, opp = 0;
  for (const x of rot) {
    if (Math.abs(x.r1w) < 0.015 || Math.abs(x.r3m) < 0.025) continue;
    if (Math.sign(x.r1w) === Math.sign(x.r3m)) same++;
    else opp++;
  }
  const tension = opp >= same && opp >= 4 ? 'reversal' : same >= 6 ? 'acceleration' : 'mixed';

  const ranked = [...BRIEF_PERIODS].sort((a, b) => scores[b] - scores[a]);
  const period = ranked[0];
  const d = details[period];
  const reason = period === 'r1w'
    ? `Sharpest unusual moves happened in the last week (${d.bigCount} tracked assets moved over 1.5 normal swings across ${d.breadth} asset classes)`
    : period === 'r1m'
      ? `The clearest cross-asset trend has built over the past month (${d.bigCount} notable swings across ${d.breadth} asset classes)`
      : `The biggest structural repricing is a 3-month trend (${d.bigCount} stretched moves across ${d.breadth} asset classes)`;

  return { period, reason, scores, details, tension };
}

// Estimate share of the user's saved equity/commodity mix exposed to a risk theme.
export function mixExposure(theme, userMix) {
  if (!userMix || typeof userMix !== 'object') return null;
  const entries = Object.entries(userMix).filter(([, w]) => w > 0);
  const tot = entries.reduce((s, [, w]) => s + w, 0);
  if (tot <= 0) return null;
  const frac = (id) => (userMix[id] ?? 0) / tot;

  if (theme === 'ai-concentration') {
    let direct = 0;
    for (const [id, w] of entries) direct += (w / tot) * (AI_NOW[id]?.weight ?? 0);
    const usAsia = frac('spx') + frac('ndx') + frac('kospi') + frac('taiex');
    return direct >= 0.05
      ? { share: direct, label: `~${Math.round(direct * 100)}% direct AI names in your mix (${Math.round(usAsia * 100)}% US/Asia tech-heavy markets)` }
      : null;
  }
  if (theme === 'fx-sterling') {
    const overseas = 1 - frac('ftse');
    return overseas >= 0.1 ? { share: overseas, label: `${Math.round(overseas * 100)}% of your mix is non-UK (unhedged FX)` } : null;
  }
  if (theme === 'commodities-inflation') {
    const comm = frac('gold') + frac('ftse') * 0.25;
    return { share: comm, label: frac('gold') > 0 ? `${Math.round(frac('gold') * 100)}% of your mix is in gold` : '0% of your mix is in gold' };
  }
  if (theme === 'vol-sequence' || theme === 'whipsaw-rotation') {
    const eq = 1 - frac('gold');
    return eq >= 0.1 ? { share: eq, label: `${Math.round(eq * 100)}% of your mix is in shares` } : null;
  }
  return null;
}

const fmtPct = (v, d = 1) => (v == null || !isFinite(v) ? 'n/a' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(d)}%`);
const fmtBps = (v) => (v == null || !isFinite(v) ? 'n/a' : `${v > 0 ? '+' : ''}${Math.round(v * 10000)}bp`);

// Deterministic dynamic-portfolio risk rules derived from live cross-asset moves.
export function computeDynamicRisks(period, movers, userMix = null) {
  const byId = Object.fromEntries(movers.map((m) => [m.id, m]));
  const pLbl = PERIOD_LABELS[period];
  const risks = [];

  const get = (id) => byId[id];
  const mv = (id, p = period) => byId[id]?.[p] ?? null;

  // 1. AI & tech concentration / unwind risk
  const smh = mv('SMH'), xlk = mv('XLK'), rsp = mv('RSP'), nvda = mv('NVDA');
  const spxCape = VALUATION_NOW.spx?.cape;
  const spxAi = AI_NOW.spx?.weight;
  if (smh != null && rsp != null) {
    const gap = smh - rsp;
    const absGap = Math.abs(gap);
    if (absGap >= 0.04 || Math.abs(smh) >= 0.08) {
      const selling = smh < 0;
      const level = Math.abs(smh) >= 0.14 || absGap >= 0.12 ? 'high' : 'elevated';
      risks.push({
        id: 'ai-concentration',
        theme: 'ai-concentration',
        level,
        title: selling ? 'AI and chip unwind spreading across growth' : 'Narrow tech leadership stretching concentration',
        signal: `Chip stocks moved ${fmtPct(smh)} and US tech ${fmtPct(xlk)} over ${pLbl} against ${fmtPct(rsp)} for the equal-weight S&P 500${nvda != null ? ` (Nvidia ${fmtPct(nvda)})` : ''}. AI-linked names still make up ${spxAi ? Math.round(spxAi * 100) + '%' : 'over a third'} of the S&P 500 at a CAPE of ${spxCape ? spxCape.toFixed(0) : 'elevated levels'}.`,
        dynamicCheck: selling
          ? 'If managing dynamically, check how much US, Nasdaq, Korea and Taiwan weight overlaps in the same AI trade before adding on weakness.'
          : 'Rebalancing trimmed gains back toward cheaper markets (UK, equal-weight, value) limits single-theme drawdown.',
        trap: selling
          ? 'Catching a falling knife in high-multiple tech before earnings expectations reset, or assuming a global tracker is diversified away from it.'
          : 'Letting winners drift far above target weight when starting valuations leave little margin for error.',
        linkHash: '#eq-ai',
        linkLabel: 'Check AI exposure',
      });
    }
  }

  // 2. Whipsaw / regime reversal risk (comparing 1w against 3m)
  const rot = (assets.rotation?.list ?? []).filter((x) => x.group !== 'Gauge' && x.r1w != null && x.r3m != null);
  const flips = rot.filter((x) => Math.abs(x.r1w) >= 0.025 && Math.abs(x.r3m) >= 0.04 && Math.sign(x.r1w) !== Math.sign(x.r3m));
  const xlp = get('XLP'), xlv = get('XLV'), xle = get('XLE'), xlu = get('XLU');
  if (flips.length >= 2 || (xlp && xlv && (xlp.r1w < -0.025 && xlp.r3m > 0.03))) {
    const names = flips.slice(0, 3).map((x) => `${x.name} (${fmtPct(x.r1w)} 1w vs ${fmtPct(x.r3m)} 3m)`).join(', ');
    risks.push({
      id: 'whipsaw-rotation',
      theme: 'whipsaw-rotation',
      level: flips.length >= 4 ? 'high' : 'elevated',
      title: '1-week reversal against 3-month winners',
      signal: names
        ? `Recent leadership flipped sharply this week: ${names}.`
        : `Defensive sectors pulled back this week (Staples ${fmtPct(xlp?.r1w)}, Utilities ${fmtPct(xlu?.r1w)}, Energy ${fmtPct(xle?.r1w)}) despite stronger 3-month resilience.`,
      dynamicCheck: 'Use staged tranches or preset rebalancing bands (e.g. +/-5% drift) rather than reacting to a single week of cross-currents.',
      trap: 'Whipsaw risk: selling 3-month winners on a 1-week wobble or rotating into cash after a sharp drop locks in poor timing.',
      linkHash: '#eq-now',
      linkLabel: 'Compare 1w vs 3m rotation',
    });
  }

  // 3. Volatility, breadth & sequence-of-returns risk
  const vix = get('^VIX');
  const fallingRot = rot.filter((x) => (x[period] ?? 0) < -0.02).length;
  const tlt = mv('TLT'), gld = mv('GLD') ?? mv('gold');
  if ((vix && vix.last >= 20) || fallingRot >= Math.ceil(rot.length * 0.65)) {
    const level = (vix && vix.last >= 28) || (vix && vix.last >= 22 && fallingRot >= Math.ceil(rot.length * 0.7)) ? 'high' : 'elevated';
    const safeNote = tlt != null && gld != null
      ? `Long US Treasuries moved ${fmtPct(tlt)} and gold ${fmtPct(gld)} over ${pLbl}.`
      : '';
    risks.push({
      id: 'vol-sequence',
      theme: 'vol-sequence',
      level,
      title: 'Elevated volatility and drawdown sequence risk',
      signal: `VIX is ${vix ? vix.last.toFixed(1) : 'elevated'}${vix?.[period] != null ? ` (${fmtPct(vix[period], 0)} over ${pLbl})` : ''}, with ${fallingRot} of ${rot.length} tracked funds down more than 2% over ${pLbl}. ${safeNote}`.trim(),
      dynamicCheck: 'If drawing income within 3 to 5 years, check whether cash and short gilts cover at least 2 to 3 years of spending so you are not forced to sell equities in a dip.',
      trap: 'Assuming every traditional diversifier cushions a sell-off at once, or abandoning an equity plan mid-drawdown.',
      linkHash: '#sec-park',
      linkLabel: 'Check cash buffer',
    });
  }

  // 4. UK Rates, Gilts & Annuity pricing window
  const g10 = get('gilt10'), g20 = get('gilt20'), br = get('bankRate');
  const g20Move = mv('gilt20') ?? mv('gilt20', 'r3m');
  const g10Move = mv('gilt10') ?? mv('gilt10', 'r3m');
  if (g20 && (Math.abs(g20Move ?? 0) >= 0.0015 || g20.last >= 0.05)) {
    const falling = (g20Move ?? 0) < 0;
    const level = Math.abs(g20Move ?? 0) >= 0.0035 ? 'elevated' : 'watch';
    risks.push({
      id: 'rates-gilts',
      theme: 'rates-gilts',
      level,
      title: falling ? 'UK gilt yields easing from high levels' : 'UK gilt yield jump shifting bond and annuity maths',
      signal: `20-year UK gilts sit at ${(g20.last * 100).toFixed(2)}% (${fmtBps(g20Move)} over ${mv('gilt20') != null ? pLbl : '3 months'}), 10-year at ${g10 ? (g10.last * 100).toFixed(2) + '%' : 'n/a'} (${fmtBps(g10Move)}), Bank Rate at ${br ? (br.last * 100).toFixed(2) + '%' : 'n/a'}.`,
      dynamicCheck: falling
        ? 'Falling yields lift existing gilt prices but gradually reduce new annuity payout rates; worth checking if you plan to lock in guaranteed income.'
        : 'Higher yields hurt long-dated bond funds today but improve new gilt-ladder yields and annuity payouts.',
      trap: 'Treating long-dated bond funds like risk-free cash when 50bp yield moves still swing 20-year bond prices by roughly 7 to 9%.',
      linkHash: '#sec-gilts',
      linkLabel: 'Inspect UK gilts',
    });
  }

  // 5. Commodities & inflation pressure
  const brent = mv('brent') ?? mv('brent', 'r3m');
  const gold = mv('gold') ?? mv('GLD');
  const silver = mv('silver') ?? mv('silver', 'r3m');
  const cpi = marketNow.latest?.cpi?.value;
  if ((brent != null && Math.abs(brent) >= 0.07) || (gold != null && Math.abs(gold) >= 0.05)) {
    const level = (Math.abs(brent ?? 0) >= 0.14 || Math.abs(gold ?? 0) >= 0.1) ? 'elevated' : 'watch';
    const falling = (brent ?? 0) < 0 && (gold ?? 0) < 0;
    risks.push({
      id: 'commodities-inflation',
      theme: 'commodities-inflation',
      level,
      title: falling ? 'Commodity pullback testing inflation hedges' : 'Commodity swings complicating inflation protection',
      signal: `Brent moved ${fmtPct(brent)} and gold ${fmtPct(gold)}${silver != null ? ` (silver ${fmtPct(silver)})` : ''} while UK CPI stands at ${cpi != null ? (cpi * 100).toFixed(1) + '%' : 'n/a'}.`,
      dynamicCheck: falling
        ? 'A commodity unwind can ease future inflation pressure, but shows gold and miners still experience sharp 10 to 25% drawdowns.'
        : 'Commodity spikes squeeze real spending power and can keep interest rates higher for longer.',
      trap: 'Over-sizing volatile precious metals or commodity shares as a "safe" parking spot; silver and miners carry equity-like drawdowns.',
      linkHash: '#commodities',
      linkLabel: 'Review commodities',
    });
  }

  // 6. Sterling (GBP) FX translation risk
  const gbpusd = mv('gbpusd') ?? mv('gbpusd', 'r3m');
  const gbpMovePeriod = mv('gbpusd') != null ? pLbl : '3 months';
  if (gbpusd != null && Math.abs(gbpusd) >= 0.015) {
    const weakerGbp = gbpusd < 0;
    risks.push({
      id: 'fx-sterling',
      theme: 'fx-sterling',
      level: Math.abs(gbpusd) >= 0.035 ? 'elevated' : 'watch',
      title: weakerGbp ? 'Weaker pound cushioning overseas falls' : 'Stronger pound cutting overseas returns in sterling',
      signal: `GBP/USD moved ${fmtPct(gbpusd)} over ${gbpMovePeriod} (to ${get('gbpusd')?.last?.toFixed(3) ?? 'n/a'}).`,
      dynamicCheck: weakerGbp
        ? 'Dollar-based falls look smaller in pounds today; check local-currency returns before judging whether an overseas market is truly cheap.'
        : 'A rising pound quietly drags on unhedged US and global trackers even when Wall Street is flat.',
      trap: 'Hedging currency *after* a large sterling move, which often locks in the worst exchange rate right before mean reversion.',
      linkHash: '#eq-growth',
      linkLabel: 'Compare GBP vs local',
    });
  }

  // Attach user-mix exposure badges and sort by severity.
  const rank = { high: 0, elevated: 1, watch: 2 };
  return risks
    .map((r) => ({ ...r, exposure: mixExposure(r.theme, userMix) }))
    .sort((a, b) => (rank[a.level] ?? 9) - (rank[b.level] ?? 9));
}

// Unified Market Brief payload combining live Layer 1 numbers with Layer 2 news digest.
export function getBrief(requestedPeriod = null, { userMix = null } = {}) {
  const movers = collectMovers();
  const dominant = detectDominantPeriod(movers);
  const period = BRIEF_PERIODS.includes(requestedPeriod) ? requestedPeriod : dominant.period;
  const top = topMovers(movers, period, { limit: 6, maxPerCategory: 2 });
  const quantRisks = computeDynamicRisks(period, movers, userMix);

  const digestPeriod = briefDigest?.periods?.[period] ?? null;
  const newsDate = briefDigest?.generatedAt ?? null;
  const pricesDate = assets.fetched ?? marketNow.fetched;
  const newsAgeDays = newsDate ? (Date.now() - new Date(newsDate + 'T12:00:00Z').getTime()) / 864e5 : 999;
  const newsStale = newsAgeDays > 5;

  const byId = Object.fromEntries(movers.map((m) => [m.id, m]));
  // Merge live prices/z-scores into digest drivers when available, otherwise use quantitative top movers.
  const drivers = digestPeriod?.drivers?.length
    ? digestPeriod.drivers.map((d) => {
        const live = byId[d.id] ?? movers.find((m) => m.symbol === d.id || m.name.toLowerCase() === String(d.name || '').toLowerCase());
        const liveMove = live?.[period];
        const moveText = liveMove != null
          ? (live.unit === 'bps' ? fmtBps(liveMove) : fmtPct(liveMove))
          : d.move;
        const z = live ? live['z' + period.slice(1)] : null;
        return {
          ...d,
          category: d.category || live?.category || 'Market',
          moveText,
          direction: liveMove != null ? (liveMove >= 0 ? 'up' : 'down') : (String(moveText).startsWith('-') ? 'down' : 'up'),
          z: z != null && isFinite(z) ? +z.toFixed(1) : null,
          linkHash: d.linkHash || live?.linkHash || '#equities',
        };
      })
    : top.map((m) => ({
        id: m.id,
        name: m.name,
        category: m.category,
        moveText: m.unit === 'bps' ? fmtBps(m.move) : fmtPct(m.move),
        direction: m.move >= 0 ? 'up' : 'down',
        z: m.z != null ? +m.z.toFixed(1) : null,
        why: `Moved ${m.unit === 'bps' ? fmtBps(m.move) : fmtPct(m.move)} over ${PERIOD_LABELS[period]} (${Math.abs(m.z).toFixed(1)} normal swings).`,
        src: null,
        srcLabel: null,
        date: m.asOf,
        linkHash: m.linkHash,
      }));

  // Merge narrative risks (from news digest) with live quantitative risks (deduped by theme/id).
  const mergedRisks = [];
  const usedThemes = new Set();
  for (const r of digestPeriod?.risks ?? []) {
    const theme = r.theme || r.id;
    usedThemes.add(theme);
    mergedRisks.push({ ...r, source: 'news', exposure: mixExposure(theme, userMix) });
  }
  for (const qr of quantRisks) {
    if (usedThemes.has(qr.theme)) continue;
    mergedRisks.push({ ...qr, source: 'live' });
  }
  const rank = { high: 0, elevated: 1, watch: 2 };
  mergedRisks.sort((a, b) => (rank[a.level] ?? 9) - (rank[b.level] ?? 9));

  const fallbackHeadline = top.length >= 2
    ? `Over ${PERIOD_LABELS[period]}, the largest cross-asset swings were in ${top[0].name} (${top[0].unit === 'bps' ? fmtBps(top[0].move) : fmtPct(top[0].move)}) and ${top[1].name} (${top[1].unit === 'bps' ? fmtBps(top[1].move) : fmtPct(top[1].move)}).`
    : 'Market brief waiting for price data.';

  return {
    period,
    periodLabel: PERIOD_LABELS[period],
    dominant,
    headline: digestPeriod?.headline || fallbackHeadline,
    regime: digestPeriod?.regime || dominant.tension,
    drivers,
    risks: mergedRisks.slice(0, 4),
    allMovers: movers,
    topMovers: top,
    meta: {
      pricesAsOf: pricesDate,
      newsAsOf: newsDate,
      newsStale,
      hasNarrative: Boolean(digestPeriod?.drivers?.length),
      dominantNote: briefDigest?.dominantPeriod === dominant.period && briefDigest?.dominantReason ? briefDigest.dominantReason : dominant.reason,
    },
  };
}
