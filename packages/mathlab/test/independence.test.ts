/**
 * Phase 1a — MathLab's own provider runtime: CLI model discovery, restricted Codex home, and independence from cezar.
 * Parser tests run against outputs recorded from the real CLIs (test/fixtures, 2026-12-01). Live tests run only when
 * the CLI is installed; they never call a model.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, readlinkSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseClaudeListModels, parseCodexModelList, CodexModelListPage, discoverClaudeModels, discoverCodexModels } from '../src/providers/cli-discovery.ts';
import { prepareRestrictedCodexHome, MUST_BE_DISABLED } from '../src/providers/codex-home.ts';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, '..');
const which = (b: string) => { const r = spawnSync('sh', ['-c', `command -v ${b}`], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; };

describe('Claude list_models parser', () => {
  const lines = readFileSync(join(here, 'fixtures/claude-list-models.jsonl'), 'utf8').split('\n').filter(Boolean);
  it('reads the models from the recorded control_response', () => {
    const models = parseClaudeListModels(lines, 'fixture-1');
    expect(models.map((m) => m.id)).toEqual(['default', 'opus', 'fable', 'sonnet', 'haiku']);
    expect(models.every((m) => m.source === 'live-discovery')).toBe(true);
    expect(models.find((m) => m.id === 'opus')!.efforts).toContain('max');
  });
  it('ignores answers to other requests and rejects missing answers', () => {
    expect(() => parseClaudeListModels(lines, 'other-id')).toThrow(/no answer/);
    expect(() => parseClaudeListModels(['not json', '{"type":"control_response"}'], 'x')).toThrow();
  });
  it('reports an error response instead of an empty list', () => {
    const err = JSON.stringify({ type: 'control_response', response: { subtype: 'error', request_id: 'r', error: 'nope' } });
    expect(() => parseClaudeListModels([err], 'r')).toThrow(/nope/);
  });
});

describe('Codex model/list parser', () => {
  const page = CodexModelListPage.parse(JSON.parse(readFileSync(join(here, 'fixtures/codex-model-list.json'), 'utf8')).result);
  it('reads the recorded catalogue with efforts and defaults', () => {
    const models = parseCodexModelList([page]);
    expect(models.length).toBe(11);
    expect(models[0]!.id).toBe('gpt-6.2-sol');
    expect(models[0]!.efforts.length).toBeGreaterThan(2);
    expect(models[0]!.defaultEffort).toBeTruthy();
  });
  it('skips hidden models and de-duplicates across pages', () => {
    const hidden = { ...page, data: [{ ...page.data[0]!, id: 'secret', hidden: true }, page.data[1]!] };
    const ids = parseCodexModelList([page, hidden]).map((m) => m.id);
    expect(ids).not.toContain('secret');
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('restricted Codex home', () => {
  it('writes the restricted config, links only a regular auth.json, and scrubs the environment', () => {
    const root = mkdtempSync(join(tmpdir(), 'ml-codex-'));
    const auth = join(root, 'user-auth.json'); writeFileSync(auth, '{}');
    const h = prepareRestrictedCodexHome({ root, authSource: auth, env: { PATH: '/usr/bin', OPENAI_API_KEY: 'sk-x', ANTHROPIC_API_KEY: 'a', HOME: '/home/u', LANG: 'C' } });
    expect(readFileSync(join(h.codexHome, 'config.toml'), 'utf8')).toMatch(/shell_tool = false/);
    expect(lstatSync(join(h.codexHome, 'auth.json')).isSymbolicLink()).toBe(true);
    expect(readlinkSync(join(h.codexHome, 'auth.json'))).toBe(auth);
    expect(Object.keys(h.env).sort()).toEqual(['CODEX_HOME', 'HOME', 'LANG', 'PATH']);
    expect(h.env.HOME).toBe(h.sealedHome);
    // A directory (or anything not a regular file) is never linked; an old link is removed.
    const h2 = prepareRestrictedCodexHome({ root, authSource: root });
    expect(h2.authLinked).toBe(false);
    expect(existsSync(join(h2.codexHome, 'auth.json'))).toBe(false);
  });
  const codex = which('codex');
  it.skipIf(!codex)('disables tools, plugins, memories and multi-agent features in the real CLI', () => {
    const root = mkdtempSync(join(tmpdir(), 'ml-codex-live-'));
    const h = prepareRestrictedCodexHome({ root, authSource: join(root, 'none') });
    const out = execFileSync(codex!, ['features', 'list'], { env: h.env, encoding: 'utf8', timeout: 60_000 });
    const state = new Map(out.split('\n').map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 2).map((p) => [p[0]!, p[p.length - 1]!]));
    for (const f of MUST_BE_DISABLED) expect(state.get(f), f).toBe('false');
  });
  it.skipIf(!codex)('lists models through codex app-server without a model call', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ml-codex-disc-'));
    const models = await discoverCodexModels(codex!, { cwd: root, env: prepareRestrictedCodexHome({ root }).env });
    expect(models.length).toBeGreaterThan(0);
  }, 60_000);
  const claude = which('claude');
  it.skipIf(!claude)('lists models through claude list_models without a model call', async () => {
    const models = await discoverClaudeModels(claude!, { cwd: mkdtempSync(join(tmpdir(), 'ml-claude-')) });
    expect(models.length).toBeGreaterThan(0);
  }, 60_000);
});

describe('independence from cezar', () => {
  it('no MathLab source file reaches packages/cezar or packages/contract through imports', () => {
    const out = execFileSync(process.execPath, [join(pkg, 'scripts/import-closure.mjs'), join(pkg, 'src/cli.ts'), join(pkg, 'src/server/app.ts'), join(pkg, 'eval/run.ts')], { encoding: 'utf8' });
    expect(out).not.toMatch(/packages\/(cezar|contract)\//);
    expect(out).not.toMatch(/@open-mercato\/cezar/);
  });
});
