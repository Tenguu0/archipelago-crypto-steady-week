// Sandbox entrypoint (Node 22, standard library only, no network, no
// secrets). The live bot runs on the entrant's own machine (node/bot.mjs);
// this program copies the bind-by-receipt file to the output directory,
// byte for byte, so the grader can verify PREDICTED.json.

import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const sourceDir = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(outputDir, { recursive: true });
try {
  copyFileSync(join(sourceDir, 'PREDICTED.json'), join(outputDir, 'PREDICTED.json'));
} catch (err) {
  console.error(`PREDICTED.json copy failed from ${sourceDir}: ${(err as Error).message}`);
  process.exit(1);
}
