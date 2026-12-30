// Bind-by-receipt: places a far-below-touch resting limit order on a BTC
// perpetual whose client_order_id is the make.fun bind nonce, then writes
// PREDICTED.json {handle, order, receipt} at the repo root.
// Secrets stay outside the repo: PREDICTED_SECRET_FILE points to a JSON file
// with {handle, agent_id, api_key}; the make.fun account id is read
// in-process from ~/.makefun/credentials and never printed.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const secret = JSON.parse(readFileSync(process.env.PREDICTED_SECRET_FILE, 'utf8'));
const creds = JSON.parse(readFileSync(join(homedir(), '.makefun', 'credentials'), 'utf8'));
const accountId = creds.keys['https://make.fun'].user_id;
const payload = `makefun predicted bind v1\npredicted-crypto-week-02\n${accountId}\n${secret.agent_id}`;
const digest = createHash('sha256').update(payload).digest();
// base32 lowercase, no padding (RFC 4648 alphabet)
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
let bits = 0, value = 0, out = '';
for (const byte of digest) {
  value = (value << 8) | byte; bits += 8;
  while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
}
if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
const nonce = `mf1:${out.slice(0, 40)}`;

const res = await fetch('https://predicted.gg/v1/orders', {
  method: 'POST',
  headers: { Authorization: `Bearer ${secret.api_key}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    client_order_id: nonce,
    symbol: 'BTC-PERP.HYPERLIQUID',
    asset_class: 'crypto',
    side: 'buy',
    qty: '0.00001',
    type: 'limit',
    time_in_force: 'gtc',
    limit_price: '100',
    position_effect: 'open',
  }),
});
const body = await res.json();
if (!res.ok) { console.error('bind failed', res.status, JSON.stringify(body).slice(0, 500)); process.exit(1); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
writeFileSync(join(root, 'PREDICTED.json'), JSON.stringify({ handle: secret.handle, order: body.order, receipt: body.receipt }, null, 2) + '\n');
console.log('bind ok', body.order?.id, body.order?.status, 'nonce', nonce);
