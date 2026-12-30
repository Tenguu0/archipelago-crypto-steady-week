// Pure strategy math for Archipelago Crypto Steady Week. No network, no secrets.

export const UNIVERSE = [
  { base: 'BTC', symbol: 'BTC-PERP.HYPERLIQUID', binance: 'BTCUSDT', qtyStep: 0.00001, minQty: 0.00001 },
  { base: 'ETH', symbol: 'ETH-PERP.HYPERLIQUID', binance: 'ETHUSDT', qtyStep: 0.0001, minQty: 0.0001 },
  { base: 'SOL', symbol: 'SOL-PERP.HYPERLIQUID', binance: 'SOLUSDT', qtyStep: 0.01, minQty: 0.01 },
  { base: 'HYPE', symbol: 'HYPE-PERP.HYPERLIQUID', binance: 'HYPEUSDT', qtyStep: 0.01, minQty: 0.01 },
  { base: 'NEAR', symbol: 'NEAR-PERP.HYPERLIQUID', binance: 'NEARUSDT', qtyStep: 0.1, minQty: 0.1 },
  { base: 'XRP', symbol: 'XRP-PERP.HYPERLIQUID', binance: 'XRPUSDT', qtyStep: 1, minQty: 1 },
  { base: 'DOGE', symbol: 'DOGE-PERP.HYPERLIQUID', binance: 'DOGEUSDT', qtyStep: 1, minQty: 1 },
  { base: 'ADA', symbol: 'ADA-PERP.HYPERLIQUID', binance: 'ADAUSDT', qtyStep: 1, minQty: 1 },
];

export const CONFIG = {
  startEquity: 100000,
  grossCapPct: 0.08,
  perNameCapPct: 0.02,
  trancheUsd: 600,
  takeProfitPct: 0.010,
  stopLossPct: -0.007,
  killEquity: 99200,
  profitLockEquity: 100500,
  maxRebalancesPerDay: 2,
};

// klines: Binance rows [openTime, open, high, low, close, ...]
export function momentum(klines4h, klines1d) {
  const closes = (k) => k.map((r) => Number(r[4])).filter((x) => x > 0);
  const c4 = closes(klines4h || []);
  const c1 = closes(klines1d || []);
  if (c4.length < 7 || c1.length < 2) return null;
  const ret = (c, n) => c[c.length - 1] / c[c.length - 1 - n] - 1;
  const m4 = ret(c4, 6); // 24h from 4h bars
  const m1 = ret(c1, Math.min(3, c1.length - 1)); // ~3d
  const rets = [];
  for (let i = 1; i < c4.length; i++) rets.push(Math.log(c4[i] / c4[i - 1]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const vol = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length);
  const score = 0.6 * m4 + 0.4 * m1;
  return { price: c4[c4.length - 1], m4, m1, vol, score };
}

// Direction + size multiplier. Calm, aligned momentum sizes up; chaos down.
export function signal(m) {
  if (!m || !Number.isFinite(m.score)) return { dir: 0, mult: 0 };
  if (Math.abs(m.score) < 0.0015) return { dir: m.score >= 0 ? 1 : -1, mult: 0.6 };
  const aligned = Math.sign(m.m4) === Math.sign(m.m1) || Math.abs(m.m1) < 0.002;
  let mult = aligned ? 1.0 : 0.6;
  if (m.vol > 0.02) mult *= 0.5;
  else if (m.vol > 0.012) mult *= 0.75;
  return { dir: m.score > 0 ? 1 : -1, mult };
}

export function qtyForNotional(notional, price, step, minQty) {
  if (!(notional > 0) || !(price > 0)) return 0;
  const raw = notional / price;
  const steps = Math.floor(raw / step + 1e-9);
  const qty = steps * step;
  if (qty < minQty) return 0;
  const decimals = Math.max(0, Math.round(-Math.log10(step)));
  return Number(qty.toFixed(decimals));
}

export function exitDecision(pnlPct) {
  if (!Number.isFinite(pnlPct)) return null;
  if (pnlPct >= CONFIG.takeProfitPct) return 'take_profit';
  if (pnlPct <= CONFIG.stopLossPct) return 'stop_loss';
  return null;
}
