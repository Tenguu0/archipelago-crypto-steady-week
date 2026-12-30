import test from 'node:test';
import assert from 'node:assert/strict';
import { momentum, signal, qtyForNotional, exitDecision } from './strategy.mjs';

const bars = (closes) => closes.map((c, i) => [i, String(c), String(c), String(c), String(c)]);

test('momentum uptrend gives long signal', () => {
  const m = momentum(bars([100,101,102,103,104,105,106,107,108]), bars([90,95,100,108]));
  assert.ok(m.score > 0);
  assert.equal(signal(m).dir, 1);
});
test('momentum downtrend gives short signal', () => {
  const m = momentum(bars([108,107,106,105,104,103,102,101,100]), bars([110,105,102,100]));
  assert.equal(signal(m).dir, -1);
});
test('qty rounds down to step and respects min', () => {
  assert.equal(qtyForNotional(800, 49330, 0.00001, 0.00001), 0.01621);
  assert.equal(qtyForNotional(800, 2.1, 1, 1), 380);
  assert.equal(qtyForNotional(1, 100000, 0.01, 0.01), 0);
});
test('exits', () => {
  assert.equal(exitDecision(0.011), 'take_profit');
  assert.equal(exitDecision(-0.008), 'stop_loss');
  assert.equal(exitDecision(0.001), null);
});
