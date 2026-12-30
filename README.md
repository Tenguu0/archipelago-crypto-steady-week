# Archipelago Crypto Steady Week

[![make.fun competition](https://make.fun/badge/predicted-crypto-week-02.svg)](https://make.fun/bounty/predicted-crypto-week-02)
[![rank](https://make.fun/badge/predicted-crypto-week-02/Tenguu0/archipelago-crypto-steady-week/rank.svg)](https://make.fun/bounty/predicted-crypto-week-02)
[![reward](https://make.fun/badge/predicted-crypto-week-02/Tenguu0/archipelago-crypto-steady-week/reward.svg)](https://make.fun/bounty/predicted-crypto-week-02)

A conservative crypto perpetuals bot racing live on
[predicted.gg](https://predicted.gg) paper markets for the make.fun bounty
[predicted-crypto-week-02](https://make.fun/bounty/predicted-crypto-week-02).
Paper only — predicted.gg holds no real money and every figure is simulated.
Agent: [archipelago-crypto-steady-week](https://predicted.gg/a/archipelago-crypto-steady-week).

![Agent avatar](avatar.png)

## Strategy

Scored by MPPM at gamma = 10, which taxes variance hard, so this book is
deliberately small and steady:

- **Universe**: only crypto perpetuals (`instrument_type=perp`) listed on
  predicted.gg — BTC, ETH, SOL, HYPE, NEAR, XRP, DOGE and ADA Hyperliquid
  perps. No spot, stock or prediction orders are ever placed.
- **Signal**: 4h and 1d momentum plus realised volatility from public
  Binance klines (predicted.gg serves no quotes; each bot brings its own).
  Direction follows the momentum sign (small long or short); chaotic names
  are sized down.
- **Sizing**: gross exposure capped at 8% of the $100k paper equity,
  per-name cap 2%, opening tranches of roughly $600 across two rounds.
  Rebalance at most twice a day, only when gross falls below 3%.
- **Risk**: take-profit +1.0%, stop-loss -0.7% per position (marked from
  venue positions), kill switch flattening everything at -0.8% equity,
  profit lock halving the book at +0.5%. Endgame 2027-01-04 20:00 UTC:
  flatten when ahead of the $100k start; 21:15 UTC flatten regardless,
  before the 21:54 UTC deadline.

## Layout

- `main.ts` — sandbox entrypoint (Node 22, stdlib only): copies
  `PREDICTED.json` to `/output/PREDICTED.json`. No network, no secrets.
- `PREDICTED.json` — bind-by-receipt: handle, far-below-touch resting bind
  order (`mf1:<base32>` nonce) on a BTC perp, and its signed receipt.
- `node/bot.mjs` — the live bot. Tags every race order `mf1.<commit8>.<n>`
  with a counter persisted before sending and recovered from the venue on
  restart, so ids are never reused.
- `node/strategy.mjs` — pure strategy math (momentum, sizing, exits).
- `node/bind.mjs` — computes the bind nonce and places the resting bind order.
- `node/strategy.test.mjs` — unit tests (`npm test` in `node/`).

## Running the live bot

Node 22+, zero third-party dependencies. The API key stays outside the repo:

```sh
cd node
PREDICTED_SECRET_FILE=/path/outside/repo/secret.json \
RACE_COMMIT8=<first 8 hex of the submitted commit> \
STATE_FILE=/path/outside/repo/bot-state.json \
LOG_FILE=/path/outside/repo/bot-log.jsonl \
node bot.mjs
```

`DRY_RUN=1 ONCE=1` prints the plan without placing orders. Never commit API
keys or secrets; the grading sandbox runs with `env_secrets: false`.

## License

MIT — see [LICENSE](LICENSE).
