// Summarise the latest cross-asset 1w, 1m and 3m movers and quantitative risk signals
// as structured context for scripts/brief.sh (so the news digest only researches real moves).
import { collectMovers, topMovers, detectDominantPeriod, computeDynamicRisks, PERIOD_LABELS } from '../src/brief.js';
import assets from '../data/assets.json' with { type: 'json' };
import marketNow from '../data/market-now.json' with { type: 'json' };

const movers = collectMovers();
const dominant = detectDominantPeriod(movers);
const fmt = (m, p) => {
  const v = m[p];
  if (v == null || !isFinite(v)) return 'n/a';
  return m.unit === 'bps' ? `${v > 0 ? '+' : ''}${Math.round(v * 10000)}bp` : `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;
};
const fmtZ = (m, p) => {
  const z = m['z' + p.slice(1)];
  return z != null && isFinite(z) ? `${z > 0 ? '+' : ''}${z.toFixed(1)}s` : 'n/a';
};

const lines = [];
lines.push(`Prices fetched: ${assets.fetched}`);
lines.push(`BoE/ONS fetched: ${marketNow.fetched}`);
lines.push(`Auto-detected dominant period: ${dominant.period} (${PERIOD_LABELS[dominant.period]})`);
lines.push(`Reason: ${dominant.reason}`);
lines.push(`1w vs 3m tension: ${dominant.tension}`);
lines.push(`Scores: ${JSON.stringify(dominant.scores)}`);
lines.push('');

for (const p of ['r1w', 'r1m', 'r3m']) {
  lines.push(`=== TOP MOVERS: ${p} (${PERIOD_LABELS[p]}) ===`);
  const top = topMovers(movers, p, { limit: 10, maxPerCategory: 3 });
  for (const m of top) {
    lines.push(`- ${m.id} | ${m.name} [${m.category}] | ${PERIOD_LABELS[p]}: ${fmt(m, p)} (${fmtZ(m, p)}) | 1w: ${fmt(m, 'r1w')} | 1m: ${fmt(m, 'r1m')} | 3m: ${fmt(m, 'r3m')}`);
  }
  lines.push('');
}

lines.push('=== UK RATES & MACRO SNAPSHOT ===');
for (const [k, v] of Object.entries(marketNow.latest ?? {})) {
  lines.push(`- ${k}: ${(v.value * 100).toFixed(2)}% (as of ${v.date})`);
}
lines.push('');

lines.push('=== QUANTITATIVE RISK SIGNALS (DOMINANT PERIOD) ===');
for (const r of computeDynamicRisks(dominant.period, movers)) {
  lines.push(`- [${r.level.toUpperCase()}] ${r.id} (${r.theme}): ${r.title} — ${r.signal}`);
}

console.log(lines.join('\n'));
