// Phase 1 smoke: real calls through Cezar's runner seam (no mocks).
import { createRunner } from '../../cezar/src/core/runner-factory.ts';
import { discoverCodexModels } from '../../cezar/src/core/codex-model-catalog.ts';
import { discoverClaudeModels } from '../../cezar/src/core/claude-model-catalog.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cwd = mkdtempSync(join(tmpdir(), 'mathlab-smoke-'));
const which = process.argv[2] ?? 'all';
async function main() {
  if (which === 'all' || which === 'discover') {
    try { const m = await discoverCodexModels({ cwd } as any); console.log('codex models:', JSON.stringify(m.map((x: any) => ({ id: x.id ?? x.value, efforts: x.reasoningEfforts?.map((e: any) => e.value ?? e) })).slice(0, 6))); } catch (e) { console.log('codex discover error:', (e as Error).message); }
    try { const m = await discoverClaudeModels({ cwd } as any); console.log('claude models:', JSON.stringify(m.map((x: any) => ({ id: x.id ?? x.value, efforts: x.reasoningEfforts?.map((e: any) => e.value ?? e) })))); } catch (e) { console.log('claude discover error:', (e as Error).message); }
  }
  const prompt = 'Reply with exactly one line: the smallest prime greater than 100, then the word OK.';
  for (const [backend, model, effort] of [['codex', 'gpt-6.2-sol', 'low'], ['claude', 'claude-haiku-5-5', undefined]] as const) {
    if (which !== 'all' && which !== backend) continue;
    const t = Date.now();
    try {
      const r = await createRunner(backend).run({ userPrompt: prompt, cwd, allowedTools: [], model, reasoningEffort: effort, timeoutMs: 180_000, globalInstructions: false } as any);
      console.log(backend, model, `${Date.now() - t}ms`, JSON.stringify({ text: r.text, tokens: r.tokensUsed, session: r.sessionId }));
    } catch (e) { console.log(backend, 'ERROR', (e as Error).message); }
  }
}
main();
