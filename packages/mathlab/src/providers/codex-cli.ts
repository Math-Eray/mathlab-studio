/**
 * OpenAI provider over the official Codex CLI signed in with the user's ChatGPT account.
 *
 * Isolation: verified 2026-11-30 that plain `codex exec` (even with --ignore-user-config) loads the
 * user's global ~/.codex/AGENTS.md and skills. We therefore run every call inside cezar's
 * `prepareRestrictedCodexHome` — a separate CODEX_HOME + sealed HOME, scrubbed env, shell/plugins/
 * multi-agent features disabled, read-only sandbox — whose only link to the user's account is a
 * verified symlink to the official `auth.json`, read by the official binary alone.
 */
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { prepareRestrictedCodexHome } from '../../../cezar/src/core/codex-restricted-home.ts';
import { discoverCodexModels } from '../../../cezar/src/core/codex-model-catalog.ts';
import { BaseProvider, ProviderError, detectUsageLimit, type ExecuteRequest, type ExecuteResult, type HealthReport, type ModelInfo, type ProviderCapabilities } from './types.ts';
import { ensureDir, mathlabHome, resolveBinary, runProcess } from '../util/system.ts';

const CANDIDATES = [
  process.env.MATHLAB_CODEX_BIN ?? '', process.env.CEZ_CODEX_BIN ?? '',
  '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex',
  '/Applications/Codex.app/Contents/Resources/codex',
];
const POLICY = {
  allowed: true,
  note: 'The official Codex CLI is an OpenAI-supported programmatic client for ChatGPT plans; usage counts against the plan\'s Codex limits. Used only for the signed-in user\'s own research.',
  sources: ['https://learn.chatgpt.com/docs/models'],
};

export class CodexCliProvider extends BaseProvider {
  readonly id = 'codex-cli';
  private bin: string | null = null;
  private modelCache: ModelInfo[] | null = null;

  private async binary(): Promise<string> {
    this.bin ??= await resolveBinary(['codex'], CANDIDATES);
    if (!this.bin) throw new ProviderError('NOT_INSTALLED', 'Codex CLI not found', { remedy: 'Install the ChatGPT desktop app or `npm i -g @openai/codex`, then run `codex login`.' });
    return this.bin;
  }
  private cezarEnv(): NodeJS.ProcessEnv { return { ...process.env, CEZ_HOME: process.env.CEZ_HOME || join(mathlabHome(), 'cezar') }; }

  async authenticate() { return { instructions: 'Sign in with your ChatGPT account through the official CLI in your own terminal.', command: `"${await this.binary().catch(() => 'codex')}" login` }; }
  async check_authentication() {
    const r = await runProcess(await this.binary(), ['login', 'status'], { timeoutMs: 15_000 });
    const out = `${r.stdout}${r.stderr}`.trim();
    return { authenticated: r.code === 0 && /logged in/i.test(out), detail: out.split('\n').pop() ?? '' };
  }
  async discover_models(): Promise<ModelInfo[]> {
    if (this.modelCache) return this.modelCache;
    const bin = await this.binary();
    process.env.CEZ_CODEX_BIN ??= bin;
    const cwd = ensureDir(join(mathlabHome(), 'sandbox', 'codex-probe'));
    const list = await discoverCodexModels({ cwd } as never);
    this.modelCache = (list as Array<{ id?: string; value?: string; label?: string; reasoningEfforts?: Array<{ id?: string } | string> }>).map((m) => ({
      id: String(m.id ?? m.value), displayName: m.label, source: 'live-discovery' as const,
      efforts: (m.reasoningEfforts ?? []).map((e) => (typeof e === 'string' ? e : String(e.id))),
    }));
    return this.modelCache;
  }
  async discover_capabilities(): Promise<ProviderCapabilities> {
    const models = await this.discover_models().catch(() => []);
    return {
      provider: this.id, vendor: 'openai', billing: 'subscription', authentication_type: 'official-cli-login',
      available_models: models, supported_reasoning_levels: [...new Set(models.flatMap((m) => m.efforts))],
      supports_streaming: true, supports_structured_output: true, supports_resume: true, supports_tools: true,
      supports_automation: true, automation_policy: POLICY, usage_limit_status: this.usage, is_mock: false,
    };
  }
  async health_check(): Promise<HealthReport> {
    const checkedAt = new Date().toISOString();
    try {
      const bin = await this.binary();
      const v = await runProcess(bin, ['--version'], { timeoutMs: 15_000 });
      const a = await this.check_authentication();
      return { ok: a.authenticated && this.usage.state !== 'limited', installed: true, authenticated: a.authenticated, detail: this.usage.state === 'limited' ? `usage limit: ${this.usage.detail ?? ''}` : a.detail, version: v.stdout.trim(), checkedAt };
    } catch (e) { return { ok: false, installed: false, authenticated: false, detail: (e as Error).message, checkedAt }; }
  }

  protected async executeOnce(req: ExecuteRequest, signal: AbortSignal): Promise<ExecuteResult> {
    const bin = await this.binary();
    const cwd = ensureDir(join(mathlabHome(), 'sandbox', 'codex', req.researchId ?? 'adhoc'));
    const home = prepareRestrictedCodexHome({ cwd, env: {} }, this.cezarEnv());
    const tmp = mkdtempSync(join(mathlabHome(), 'sandbox', 'codex-schema-'));
    try {
      const common = ['--json', '--skip-git-repo-check', '-C', cwd];
      if (req.model) common.push('-m', req.model);
      if (req.effort) common.push('-c', `model_reasoning_effort=${req.effort}`);
      let schemaArgs: string[] = [];
      if (req.jsonSchema) { const p = join(tmp, 'schema.json'); writeFileSync(p, JSON.stringify(strictSchema(req.jsonSchema))); schemaArgs = ['--output-schema', p]; }
      const args = req.resume && req.sessionId
        ? ['exec', 'resume', ...common, ...schemaArgs, req.sessionId, '-']
        : ['exec', '-s', 'read-only', ...common, ...schemaArgs, '-'];
      // Codex has no separate system channel in exec mode: the role rules lead the first message.
      const stdin = req.resume ? req.prompt : `${req.system}\n\n---\n\n${req.prompt}`;
      const t0 = Date.now();
      let sessionId = req.sessionId; let last = ''; let failure = ''; let tokens = 0;
      const r = await runProcess(bin, args, {
        cwd, env: home.env, stdin, timeoutMs: req.timeoutMs ?? 30 * 60_000, signal,
        onStdoutLine: (line) => {
          let e: Record<string, any>; try { e = JSON.parse(line); } catch { return; }
          if (e.type === 'thread.started') { sessionId = e.thread_id; req.onEvent?.({ type: 'session', sessionId: e.thread_id, model: req.model }); }
          else if (e.type === 'item.completed' && e.item?.type === 'agent_message') { last = String(e.item.text ?? ''); req.onEvent?.({ type: 'text', text: last }); }
          else if (e.type === 'turn.completed') { const u = e.usage ?? {}; tokens += (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.reasoning_output_tokens ?? 0); }
          else if (e.type === 'turn.failed' || e.type === 'error') failure = String(e.error?.message ?? e.message ?? 'codex error');
        },
      });
      if (r.aborted) throw new ProviderError('CANCELLED', 'cancelled');
      if (r.timedOut) throw new ProviderError('TIMEOUT', `codex timed out after ${req.timeoutMs} ms`);
      if (failure) {
        const lim = detectUsageLimit(failure);
        if (lim.limited) { this.usage = { state: 'limited', detail: failure, resetsAt: lim.resetsAt, observedAt: new Date().toISOString() }; throw new ProviderError('USAGE_LIMIT', failure, { resetsAt: lim.resetsAt }); }
        if (/log ?in|auth|401|unauthori/i.test(failure)) throw new ProviderError('AUTH', failure, { remedy: 'Run `codex login`.' });
        throw new ProviderError('TRANSIENT', failure);
      }
      if (r.code !== 0 && !last) throw new ProviderError('TRANSIENT', `codex exited ${r.code}: ${r.stderr.slice(-1500)}`);
      this.usage = { ...this.usage, state: this.usage.state === 'limited' ? 'ok' : this.usage.state === 'unknown' ? 'ok' : this.usage.state, observedAt: new Date().toISOString() };
      let json: unknown;
      if (req.jsonSchema) { try { json = JSON.parse(last); } catch { /* engine validates and reports */ } }
      return { text: last, json, sessionId, reportedModel: req.model, tokens, costUsd: 0, durationMs: Date.now() - t0, provenance: 'live-call', usage: this.usage };
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
}

/** OpenAI structured outputs require every object to list all properties as required and forbid extras. */
export function strictSchema(s: any): any {
  if (Array.isArray(s)) return s.map(strictSchema);
  if (!s || typeof s !== 'object') return s;
  const out: any = {};
  for (const [k, v] of Object.entries(s)) out[k] = k === 'properties' ? Object.fromEntries(Object.entries(v as object).map(([pk, pv]) => [pk, strictSchema(pv)])) : strictSchema(v);
  if (out.type === 'object' && out.properties) { out.required = Object.keys(out.properties); out.additionalProperties = false; }
  return out;
}
