// Global G10 Fixed Income engine:
// Tracks G10 central bank policy rates, upcoming meeting projections + risks,
// sovereign bond curves (2Y, 5Y, 10Y, 30Y), 2s5s / 2s10s / 2s30s spreads,
// and automatic curve regime classification (bull/bear steepening & flattening).
import raw from '../data/fixed-income.json' with { type: 'json' };

export const FI_RAW = raw;
export const FI_PERIODS = ['d1w', 'd1m', 'd3m'];
export const FI_PERIOD_LABELS = { d1w: '1 week', d1m: '1 month', d3m: '3 months' };

export const CURVE_REGIME_META = {
  'bull-steepen': {
    label: 'Bull steepening',
    short: 'Bull steep',
    tone: 'good',
    summary: 'Front-end yields falling faster than long yields, typically as markets price rate cuts or a growth slowdown.',
  },
  'bear-steepen': {
    label: 'Bear steepening',
    short: 'Bear steep',
    tone: 'bad',
    summary: 'Long yields rising faster than short yields, reflecting inflation worry, term premium or heavy bond supply.',
  },
  'bull-flatten': {
    label: 'Bull flattening',
    short: 'Bull flat',
    tone: 'accent',
    summary: 'Long yields falling faster than short yields, signalling flight-to-safety demand or cooling growth expectations.',
  },
  'bear-flatten': {
    label: 'Bear flattening',
    short: 'Bear flat',
    tone: 'caution',
    summary: 'Short yields rising faster than long yields, driven by central bank hikes or hawkish repricing of near-term meetings.',
  },
  'parallel-rally': {
    label: 'Parallel rally',
    short: 'Rally',
    tone: 'good',
    summary: 'Yields falling across the curve together with little change in slope.',
  },
  'parallel-selloff': {
    label: 'Parallel sell-off',
    short: 'Sell-off',
    tone: 'bad',
    summary: 'Yields rising across the curve together with little change in slope.',
  },
  quiet: {
    label: 'Range-bound',
    short: 'Quiet',
    tone: 'muted',
    summary: 'Small yield and slope moves over this window.',
  },
};

export function classifyCurveMove(dShort, dLong, { minSlope = 5, minParallel = 6 } = {}) {
  if (dShort == null || dLong == null || !isFinite(dShort) || !isFinite(dLong)) {
    return { code: 'quiet', slopeChange: null, ...CURVE_REGIME_META.quiet };
  }
  const slope = Math.round(dLong - dShort);
  const avg = (dShort + dLong) / 2;
  let code = 'quiet';

  if (slope >= minSlope) {
    if (dLong > 0 && dShort >= 0) code = 'bear-steepen';
    else if (dShort < 0 && dLong <= 0) code = 'bull-steepen';
    else code = Math.abs(dLong) >= Math.abs(dShort) ? 'bear-steepen' : 'bull-steepen';
  } else if (slope <= -minSlope) {
    if (dShort > 0 && dLong >= 0) code = 'bear-flatten';
    else if (dLong < 0 && dShort <= 0) code = 'bull-flatten';
    else code = Math.abs(dShort) >= Math.abs(dLong) ? 'bear-flatten' : 'bull-flatten';
  } else if (avg <= -minParallel) {
    code = 'parallel-rally';
  } else if (avg >= minParallel) {
    code = 'parallel-selloff';
  }

  return { code, slopeChange: slope, ...CURVE_REGIME_META[code] };
}

function spreadsOf(y) {
  const sp = (a, b) => (a != null && b != null && isFinite(a) && isFinite(b) ? Math.round((b - a) * 100) : null);
  return {
    s2s5: sp(y.y2, y.y5),
    s2s10: sp(y.y2, y.y10),
    s2s30: sp(y.y2, y.y30),
  };
}

function spreadChangesOf(d) {
  const diff = (a, b) => (a != null && b != null && isFinite(a) && isFinite(b) ? Math.round(b - a) : null);
  return {
    d2s5: diff(d?.y2, d?.y5),
    d2s10: diff(d?.y2, d?.y10),
    d2s30: diff(d?.y2, d?.y30),
  };
}

export function getFixedIncome(period = 'd1m') {
  const p = FI_PERIODS.includes(period) ? period : 'd1m';
  const minSlope = p === 'd1w' ? 4 : p === 'd1m' ? 5 : 7;
  const minParallel = p === 'd1w' ? 5 : p === 'd1m' ? 7 : 10;

  const markets = (raw.markets || []).map((m) => {
    const now = m.yields.now || {};
    const chg = m.yields[p] || {};
    const spreads = spreadsOf(now);
    const spreadChanges = spreadChangesOf(chg);
    const regime2s10 = classifyCurveMove(chg.y2, chg.y10, { minSlope, minParallel });
    const regime2s30 = classifyCurveMove(chg.y2, chg.y30, { minSlope, minParallel });
    const prior = {
      y2: now.y2 != null && chg.y2 != null ? +(now.y2 - chg.y2 / 100).toFixed(2) : null,
      y5: now.y5 != null && chg.y5 != null ? +(now.y5 - chg.y5 / 100).toFixed(2) : null,
      y10: now.y10 != null && chg.y10 != null ? +(now.y10 - chg.y10 / 100).toFixed(2) : null,
      y30: now.y30 != null && chg.y30 != null ? +(now.y30 - chg.y30 / 100).toFixed(2) : null,
    };
    const nextMtg = m.policy.meetings?.[0] || null;
    const real10 = now.y10 != null && m.policy.cpi != null ? +(now.y10 - m.policy.cpi).toFixed(2) : null;
    return {
      ...m,
      spreads,
      chg,
      spreadChanges,
      prior,
      regime: regime2s10,
      regime30: regime2s30,
      nextMtg,
      real10,
    };
  });

  const regimeCounts = {};
  for (const m of markets) regimeCounts[m.regime.code] = (regimeCounts[m.regime.code] || 0) + 1;

  const hiking = markets.filter((m) => m.policy.priced12mBps >= 15);
  const cutting = markets.filter((m) => m.policy.priced12mBps <= -15);
  const holding = markets.filter((m) => Math.abs(m.policy.priced12mBps) < 15);

  const steepest = [...markets].filter((m) => m.spreads.s2s10 != null).sort((a, b) => b.spreads.s2s10 - a.spreads.s2s10)[0];
  const flattest = [...markets].filter((m) => m.spreads.s2s10 != null).sort((a, b) => a.spreads.s2s10 - b.spreads.s2s10)[0];
  const biggestSlope = [...markets].filter((m) => m.spreadChanges.d2s10 != null).sort((a, b) => Math.abs(b.spreadChanges.d2s10) - Math.abs(a.spreadChanges.d2s10))[0];

  const topRegimeCode = Object.entries(regimeCounts)
    .filter(([k]) => k !== 'quiet')
    .sort((a, b) => b[1] - a[1])[0]?.[0] || 'quiet';
  const topRegime = CURVE_REGIME_META[topRegimeCode];
  const pLbl = FI_PERIOD_LABELS[p];

  const headline = `${hiking.length} of ${markets.length} G10 central banks have hikes priced over the next year, while ${regimeCounts[topRegimeCode] || 0} curves are ${topRegime.label.toLowerCase()} over ${pLbl}.`;

  return {
    period: p,
    periodLabel: pLbl,
    fetched: raw.fetched,
    researchAsOf: raw.researchAsOf,
    stale: raw.stale || [],
    headline,
    markets,
    summary: {
      hikingCount: hiking.length,
      cuttingCount: cutting.length,
      holdingCount: holding.length,
      regimeCounts,
      topRegimeCode,
      topRegime,
      steepest,
      flattest,
      biggestSlope,
    },
  };
}
