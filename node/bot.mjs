// Archipelago Crypto Steady Week — live paper bot for predicted-crypto-week-02.
// Crypto perpetuals only. Every order tagged mf1.<commit8>.<n>; the counter
// is persisted before sending and recovered from venue orders on restart.
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { UNIVERSE, CONFIG, momentum, signal, qtyForNotional, exitDecision } from './strategy.mjs';

const secret = JSON.parse(readFileSync(process.env.PREDICTED_SECRET_FILE, 'utf8'));
const COMMIT8 = process.env.RACE_COMMIT8;
const STATE_FILE = process.env.STATE_FILE;
const LOG_FILE = process.env.LOG_FILE;
const DRY = process.env.DRY_RUN === '1';
const ONCE = process.env.ONCE === '1';
const POLL_MS = Number(process.env.POLL_MS || 300000);
const ENDGAME = Date.parse('2027-01-04T20:00:00Z'); // flatten if ahead
const FLATTEN_ALL = Date.parse('2027-01-04T21:15:00Z'); // flatten regardless, before 21:54Z deadline
const HARD_STOP = Date.parse('2027-01-04T22:30:00Z');
if (!COMMIT8 || !STATE_FILE || !LOG_FILE) { console.error('missing env'); process.exit(1); }

let state = { seq: 0, entered: false, stopped: false, profitLocked: false, rebalanceDay: '', rebalanceCount: 0, peakEquity: CONFIG.startEquity };
if (existsSync(STATE_FILE)) { try { state = { ...state, ...JSON.parse(readFileSync(STATE_FILE, 'utf8')) }; } catch {} }
const save = () => writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
const log = (o) => { const line = JSON.stringify({ ts: new Date().toISOString(), ...o }); console.log(line); try { appendFileSync(LOG_FILE, line + '\n'); } catch {} };

async function api(path, opts = {}) {
  const res = await fetch('https://predicted.gg' + path, {
    ...opts,
    headers: { Authorization: `Bearer ${secret.api_key}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 300) }; }
  return { status: res.status, ok: res.ok, body };
}
const items = (b) => b?.items || b?.orders || b?.positions || b?.fills || (Array.isArray(b) ? b : []);

async function recoverSeq() {
  const { body } = await api('/v1/orders?limit=200');
  const re = new RegExp(`^mf1\\.${COMMIT8}\\.(\\d+)$`);
  let max = state.seq;
  for (const o of items(body)) { const m = re.exec(o.client_order_id || ''); if (m) max = Math.max(max, Number(m[1])); }
  if (max !== state.seq) { state.seq = max; save(); }
  log({ ev: 'recover', seq: state.seq, ordersSeen: items(body).length });
}

async function place(order, why) {
  state.seq += 1; save(); // persist before sending: ids never reused
  const client_order_id = `mf1.${COMMIT8}.${state.seq}`;
  const payload = { client_order_id, asset_class: 'crypto', time_in_force: 'gtc', ...order };
  if (DRY) { log({ ev: 'dry_order', why, payload }); return { ok: true, dry: true }; }
  const r = await api('/v1/orders', { method: 'POST', body: JSON.stringify(payload) });
  log({ ev: 'order', why, status: r.status, client_order_id, symbol: payload.symbol, side: payload.side, qty: payload.qty, effect: payload.position_effect, orderId: r.body?.order?.id, orderStatus: r.body?.order?.status, filledQty: r.body?.order?.filled_qty, code: r.body?.code, message: r.body?.message });
  return r;
}

async function klines(binance, interval, limit) {
  const url = `https://data-api.binance.vision/api/v3/klines?symbol=${binance}&interval=${interval}&limit=${limit}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`binance ${binance} ${res.status}`);
  return res.json();
}

function posQty(p) { return Number(p.qty ?? p.quantity ?? p.size ?? 0); }
function posNotional(p) {
  const mv = Math.abs(Number(p.market_value ?? p.notional ?? p.net_market_value ?? NaN));
  if (Number.isFinite(mv) && mv > 0) return mv;
  const avg = Number(p.avg_price ?? p.average_price ?? p.entry_price ?? p.cost_basis ?? NaN);
  return Math.abs(posQty(p)) * (Number.isFinite(avg) ? avg : 0);
}
function posPnlPct(p) {
  const upnl = Number(p.unrealized_pnl ?? p.unrealised_pnl ?? p.unrealized_pl ?? NaN);
  const notional = posNotional(p);
  if (Number.isFinite(upnl) && notional > 0) return upnl / notional;
  const avg = Number(p.avg_price ?? p.average_price ?? p.entry_price ?? NaN);
  const mark = Number(p.mark_price ?? p.current_price ?? p.last_price ?? NaN);
  if (avg > 0 && mark > 0) return Math.sign(posQty(p)) * (mark / avg - 1);
  return NaN;
}
const bySymbol = Object.fromEntries(UNIVERSE.map((u) => [u.symbol, u]));

async function closePosition(p, fraction, why) {
  const q = posQty(p);
  if (!q) return;
  const u = bySymbol[p.symbol];
  let qty = Math.abs(q) * fraction;
  if (fraction < 1 && u) {
    qty = Math.floor(qty / u.qtyStep) * u.qtyStep;
    if (qty < u.minQty) return;
    qty = Number(qty.toFixed(8));
  } else qty = Math.abs(q);
  await place({ symbol: p.symbol, side: q > 0 ? 'sell' : 'buy', qty: String(qty), type: 'market', position_effect: 'close' }, why);
}

async function tick() {
  const now = Date.now();
  if (now > HARD_STOP) { log({ ev: 'hard_stop' }); process.exit(0); }
  const acct = (await api('/v1/account')).body;
  const equity = Number(acct.equity);
  const positions = items((await api('/v1/positions')).body).filter((p) => posQty(p) !== 0);
  const gross = positions.reduce((a, p) => a + posNotional(p), 0);
  state.peakEquity = Math.max(state.peakEquity, equity); save();
  log({ ev: 'tick', equity, gross: Math.round(gross), positions: positions.map((p) => ({ s: p.symbol, q: posQty(p), pnlPct: Number.isFinite(posPnlPct(p)) ? +(posPnlPct(p) * 100).toFixed(3) : null })) });

  if (state.stopped) return;
  if (equity <= CONFIG.killEquity) {
    log({ ev: 'kill_switch', equity });
    for (const p of positions) await closePosition(p, 1, 'kill');
    state.stopped = true; save(); return;
  }
  if (now >= FLATTEN_ALL) {
    if (positions.length) {
      log({ ev: 'flatten_all', equity });
      for (const p of positions) await closePosition(p, 1, 'flatten_all');
    }
    return;
  }
  if (now >= ENDGAME) {
    if (equity > CONFIG.startEquity && positions.length) {
      log({ ev: 'endgame_flatten', equity });
      for (const p of positions) await closePosition(p, 1, 'endgame');
    }
    return;
  }
  if (equity >= CONFIG.profitLockEquity && !state.profitLocked && positions.length) {
    log({ ev: 'profit_lock_halve', equity });
    for (const p of positions) await closePosition(p, 0.5, 'profit_lock');
    state.profitLocked = true; save(); return;
  }
  // per-position exits
  let exited = false;
  for (const p of positions) {
    const d = exitDecision(posPnlPct(p));
    if (d) { await closePosition(p, 1, d); exited = true; }
  }
  if (exited) return;

  // entry / rebalance, at most twice a day; initial entry always allowed
  const day = new Date().toISOString().slice(0, 10);
  if (state.rebalanceDay !== day) { state.rebalanceDay = day; state.rebalanceCount = 0; save(); }
  const grossCap = equity * CONFIG.grossCapPct;
  const wantEntry = !state.entered;
  const wantTopUp = state.entered && gross < equity * 0.03 && state.rebalanceCount < CONFIG.maxRebalancesPerDay;
  if (!wantEntry && !wantTopUp) return;
  if (gross >= grossCap * 0.95) { if (wantEntry) { state.entered = true; save(); } return; }

  const signals = [];
  for (const u of UNIVERSE) {
    try {
      const [k4, k1] = await Promise.all([klines(u.binance, '4h', 42), klines(u.binance, '1d', 10)]);
      const m = momentum(k4, k1); const s = signal(m);
      signals.push({ u, m, s });
      log({ ev: 'signal', base: u.base, price: m?.price, score: m ? +(m.score * 100).toFixed(3) : null, vol: m ? +(m.vol * 100).toFixed(3) : null, dir: s.dir, mult: s.mult });
    } catch (e) { log({ ev: 'signal_error', base: u.base, error: String(e).slice(0, 200) }); }
  }
  const held = {};
  for (const p of positions) held[p.symbol] = (held[p.symbol] || 0) + posNotional(p);
  let budget = grossCap - gross;
  // initial tranche: up to 16 orders of ~$600 across the 8 perps (2 rounds),
  // top-up: one round. Per-name cap enforced on held + new.
  const rounds = wantEntry ? 2 : 1;
  let placed = 0;
  for (let round = 0; round < rounds; round++) {
    for (const { u, m, s } of signals) {
      if (!m || !s.dir || budget < 300) continue;
      if (round === 1 && placed >= 16) break;
      const perNameRoom = equity * CONFIG.perNameCapPct - (held[u.symbol] || 0);
      const notional = Math.min(CONFIG.trancheUsd * s.mult, perNameRoom, budget);
      if (notional < 300) continue;
      const qty = qtyForNotional(notional, m.price, u.qtyStep, u.minQty);
      if (!qty) continue;
      const r = await place({ symbol: u.symbol, side: s.dir > 0 ? 'buy' : 'sell', qty: String(qty), type: 'market', position_effect: 'open' }, wantEntry ? 'entry' : 'topup');
      if (r.ok || r.dry) { placed++; budget -= qty * m.price; held[u.symbol] = (held[u.symbol] || 0) + qty * m.price; }
    }
  }
  log({ ev: 'entry_done', placed, budgetLeft: Math.round(budget) });
  if (wantEntry && placed >= 12) state.entered = true;
  if (wantTopUp && placed > 0) state.rebalanceCount += 1;
  if (wantEntry) state.rebalanceCount = Math.max(state.rebalanceCount, 1);
  save();
}

await recoverSeq();
for (;;) {
  try { await tick(); } catch (e) { log({ ev: 'tick_error', error: String(e).slice(0, 300) }); }
  if (ONCE) break;
  await new Promise((r) => setTimeout(r, POLL_MS));
}
