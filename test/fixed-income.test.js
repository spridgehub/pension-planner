import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCurveMove, getFixedIncome } from '../src/fixed-income.js';

test('fixed-income: classifies bull/bear steepening and flattening accurately', () => {
  assert.equal(classifyCurveMove(-20, -5).code, 'bull-steepen');
  assert.equal(classifyCurveMove(4, 18).code, 'bear-steepen');
  assert.equal(classifyCurveMove(-4, -18).code, 'bull-flatten');
  assert.equal(classifyCurveMove(18, 4).code, 'bear-flatten');
  assert.equal(classifyCurveMove(-12, -13).code, 'parallel-rally');
  assert.equal(classifyCurveMove(12, 13).code, 'parallel-selloff');
  assert.equal(classifyCurveMove(1, 2).code, 'quiet');
});

test('fixed-income: builds full G10 dataset with spreads, meeting paths, and summary', () => {
  const fi = getFixedIncome('d1m');
  assert.equal(fi.markets.length, 10);
  const us = fi.markets.find((m) => m.id === 'us');
  assert.ok(us);
  assert.equal(us.spreads.s2s10, Math.round((us.yields.now.y10 - us.yields.now.y2) * 100));
  assert.equal(us.spreads.s2s5, Math.round((us.yields.now.y5 - us.yields.now.y2) * 100));
  assert.equal(us.spreads.s2s30, Math.round((us.yields.now.y30 - us.yields.now.y2) * 100));
  assert.ok(us.policy.meetings.length >= 4);
  assert.ok(fi.summary.steepest && fi.summary.flattest);
  assert.ok(fi.headline.length > 20);
});
