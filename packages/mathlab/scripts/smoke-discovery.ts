/** Live model discovery through the installed CLIs (no model call, no quota). `npm run smoke -w packages/mathlab` */
import { join } from 'node:path';
import { discoverClaudeModels, discoverCodexModels } from '../src/providers/cli-discovery.ts';
import { prepareRestrictedCodexHome } from '../src/providers/codex-home.ts';
import { ensureDir, mathlabHome, resolveBinary } from '../src/util/system.ts';

const cwd = ensureDir(join(mathlabHome(), 'sandbox', 'smoke'));
for (const [name, run] of [
  ['claude', async (bin: string) => discoverClaudeModels(bin, { cwd })],
  ['codex', async (bin: string) => discoverCodexModels(bin, { cwd, env: prepareRestrictedCodexHome().env })],
] as const) {
  const bin = await resolveBinary([name], []);
  if (!bin) { console.log(`${name}: not installed`); continue; }
  try { const m = await run(bin); console.log(`${name}: ${m.length} models — ${m.map((x) => x.id).join(', ')}`); }
  catch (e) { console.log(`${name}: ${(e as Error).message}`); }
}
