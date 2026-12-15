import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../src/brief.js';

test('brief: collects cross-asset movers across all tracked classes', () => {
  const movers = B.collectMovers();
  assert.ok(movers.length >= 40, `expected >=40 cross-asset movers, got ${movers.length}`);
  const cats = new Set(movers.map((m) => m.category));
  for (const want of ['Index', 'Sector', 'Tech', 'Commodity', 'Rates', 'FX', 'Gauge']) {
    assert.ok(cats.has(want), `missing category ${want}`);
  }
  const top1m = B.topMovers(movers, 'r1m', { limit: 6, maxPerCategory: 2 });
  assert.equal(top1m.length, 6);
  // Diversified across categories (not dominated by 6 single tech stocks)
  assert.ok(new Set(top1m.map((m) => m.category)).size >= 3, 'top movers span at least 3 categories');
});

test('brief: detects dominant period and builds dynamic risks with mix exposure', () => {
  const movers = B.collectMovers();
  const dom = B.detectDominantPeriod(movers);
  assert.ok(B.BRIEF_PERIODS.includes(dom.period));
  assert.ok(dom.reason.length > 10);

  const mix = { spx: 40, ftse: 20, nikkei: 10, kospi: 10, hsi: 10, gold: 10 };
  for (const p of B.BRIEF_PERIODS) {
    const out = B.getBrief(p, { userMix: mix });
    assert.equal(out.period, p);
    assert.ok(out.headline.length > 20, `${p} headline present`);
    assert.ok(out.drivers.length >= 3, `${p} drivers present`);
    assert.ok(out.risks.length >= 2, `${p} risks present`);
    for (const r of out.risks) {
      assert.ok(['high', 'elevated', 'watch'].includes(r.level));
      assert.ok(r.dynamicCheck && r.trap, `${p} risk ${r.id} has dynamicCheck and trap`);
    }
  }

  const aiExp = B.mixExposure('ai-concentration', mix);
  assert.ok(aiExp && aiExp.share > 0.1 && aiExp.share < 0.6, 'AI mix exposure is reasonable');
  const fxExp = B.mixExposure('fx-sterling', mix);
  assert.ok(fxExp && Math.abs(fxExp.share - 0.8) < 1e-6, 'non-UK mix share is 80%');
});
