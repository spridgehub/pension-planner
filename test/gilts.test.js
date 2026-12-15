import test from 'node:test';
import assert from 'node:assert/strict';
import { GILTS, giltPricingSeries, giltClosingHistory, LOW_COUPON, HIGH_COUPON } from '../src/gilts.js';

test('giltPricingSeries returns live low-coupon series in growth mode', () => {
  const rows = giltPricingSeries({ settle: '2026-12-14', mode: 'growth', taxRate: 0.4, series: 'aim' });
  assert.ok(rows.length >= 15, `expected >= 15 low-coupon gilts, got ${rows.length}`);
  for (const r of rows) {
    assert.equal(r.kind, 'conventional');
    assert.ok(r.coupon < LOW_COUPON, `${r.name} coupon should be < ${LOW_COUPON}`);
    assert.ok(r.cleanPrice > 20 && r.cleanPrice < 200);
    assert.ok(r.dirtyPrice >= r.cleanPrice);
    assert.ok(Number.isFinite(r.grossYield) && Number.isFinite(r.netYield));
    assert.ok(r.savingsEquiv >= r.netYield);
    assert.ok(r.duration > 0);
  }
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i].maturity >= rows[i - 1].maturity, 'sorted by maturity ascending');
  }
});

test('giltPricingSeries supports income mode, all gilts, linkers, and maturity buckets', () => {
  const inc = giltPricingSeries({ settle: '2026-12-14', mode: 'income', otherIncome: 12548, series: 'aim', amount: 100000 });
  assert.ok(inc.length >= 25);
  assert.ok(inc.every((r) => r.coupon >= HIGH_COUPON));

  const all = giltPricingSeries({ settle: '2026-12-14', mode: 'growth', series: 'all' });
  assert.ok(all.length > inc.length);

  const short = giltPricingSeries({ settle: '2026-12-14', series: 'all', maturity: 'short' });
  assert.ok(short.length > 0 && short.every((r) => r.years <= 5));

  const linkers = giltPricingSeries({ settle: '2026-12-14', series: 'linkers' });
  assert.ok(linkers.length >= 15);
  assert.ok(linkers.every((r) => r.kind === 'linker' && Number.isFinite(r.realYield)));
});

test('giltClosingHistory returns observed closes and seamless BoE curve backfill across periods', () => {
  const g = GILTS.find((x) => x.name === 'Treasury 0.375% 2030');
  assert.ok(g, 'expected Treasury 0.375% 2030');

  const obs = giltClosingHistory(g, { period: 'obs' });
  assert.ok(obs.rows.length >= 10, `expected >= 10 observed closes, got ${obs.rows.length}`);
  assert.equal(obs.curveCount, 0);
  assert.equal(obs.observedCount, obs.rows.length);
  assert.equal(obs.latest.price, g.price);

  const m1 = giltClosingHistory(g, { period: '1m' });
  assert.ok(m1.rows.length >= 20 && m1.rows.length <= 23);
  assert.ok(m1.observedCount > 0 && m1.curveCount > 0);
  assert.ok(m1.high.price >= m1.low.price);

  const y1 = giltClosingHistory(g, { period: '1y' });
  assert.ok(y1.rows.length >= 200);
  for (let i = 1; i < y1.rows.length; i++) {
    assert.ok(y1.rows[i].date > y1.rows[i - 1].date, 'dates strictly ascending');
  }
});
