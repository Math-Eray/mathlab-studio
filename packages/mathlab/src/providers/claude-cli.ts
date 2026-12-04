/**
 * Anthropic provider over the UNMODIFIED official Claude Code CLI, signed in by the user
 * (`claude auth login`). MathLab never reads, copies or forwards the subscription credential.
 *
 * Isolation (verified 2026-11-30): `--setting-sources project` + `--strict-mcp-config` +
 * `--system-prompt <role>` + `--tools ""` in an empty per-research directory keeps the user's
 * personal CLAUDE.md, MCP servers and tools out of research context (~0.9k vs ~56k input tokens).
 * `--bare` is deliberately NOT used: it disables OAuth, i.e. subscription mode.
 */
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { discoverClaudeModels } from './cli-discovery.ts';
import { BaseProvider, ProviderError, detectUsageLimit, type ExecuteRequest, type ExecuteResult, type HealthReport, type ModelInfo, type ProviderCapabilities } from './types.ts';
import { commonBinDirs, ensureDir, mathlabHome, resolveBinary, runProcess } from '../util/system.ts';

const POLICY = {
  allowed: true,
  note: 'Personal, individual use of `claude -p` on a Pro/Max plan draws from the plan limits (Anthropic help centre, update 2026-10-07). Not to be exposed to other users; products must use API keys.',
  sources: ['https://support.claude.com/en/articles/15036540', 'https://code.claude.com/docs/en/legal-and-compliance'],
};

export class ClaudeCliProvider extends BaseProvider {
  readonly id = 'claude-cli';
  private bin: string | null = null;
  private modelCache: ModelInfo[] | null = null;

  private async binary(): Promise<string> {
    this.bin ??= await resolveBinary(['claude'], [process.env.MATHLAB_CLAUDE_BIN ?? '', ...commonBinDirs().map((d) => join(d, 'claude'))]);
    if (!this.bin) throw new ProviderError('NOT_INSTALLED', 'Claude Code CLI not found', { remedy: 'Install Claude Code (https://claude.com/claude-code) and run `claude auth login` in a terminal.' });
    return this.bin;
  }
  async authenticate() { return { instructions: 'Sign in with the official CLI in your own terminal. MathLab never handles the credential.', command: 'claude auth login' }; }
  async check_authentication() {
    const r = await runProcess(await this.binary(), ['auth', 'status'], { timeoutMs: 15_000 });
    try {
      const j = JSON.parse(r.stdout) as { loggedIn?: boolean; authMethod?: string; subscriptionType?: string };
      return { authenticated: !!j.loggedIn, detail: j.loggedIn ? `signed in (${j.authMethod}, plan: ${j.subscriptionType ?? 'unknown'})` : 'not signed in' };
    } catch { return { authenticated: false, detail: r.stderr.trim() || 'could not parse `claude auth status`' }; }
  }
  async discover_models(): Promise<ModelInfo[]> {
    if (this.modelCache) return this.modelCache;
    const cwd = ensureDir(join(mathlabHome(), 'sandbox', 'claude-probe'));
    const models: ModelInfo[] = await discoverClaudeModels(await this.binary(), { cwd }).catch(() => []);
    // Explicit target ids are not always in the alias list; keep them selectable and let the CLI validate.
    for (const id of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']) if (!models.some((m) => m.id === id)) models.push({ id, efforts: ['low', 'medium', 'high', 'xhigh', 'max'], source: 'configured' });
    this.modelCache = models;
    return models;
  }
  async discover_capabilities(): Promise<ProviderCapabilities> {
    const models = await this.discover_models().catch(() => []);
    return {
      provider: this.id, vendor: 'anthropic', billing: 'subscription', authentication_type: 'official-cli-login',
      available_models: models, supported_reasoning_levels: ['low', 'medium', 'high', 'xhigh', 'max'],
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
      return { ok: a.authenticated, installed: true, authenticated: a.authenticated, detail: a.detail, version: v.stdout.trim(), checkedAt };
    } catch (e) { return { ok: false, installed: false, authenticated: false, detail: (e as Error).message, checkedAt }; }
  }
  async create_session() { return { sessionId: randomUUID() }; }

  protected async executeOnce(req: ExecuteRequest, signal: AbortSignal): Promise<ExecuteResult> {
    const bin = await this.binary();
    const cwd = ensureDir(join(mathlabHome(), 'sandbox', 'claude', req.researchId ?? 'adhoc'));
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--setting-sources', 'project', '--strict-mcp-config', '--system-prompt', req.system, '--tools', ''];
    if (req.model) args.push('--model', req.model);
    if (req.effort) args.push('--effort', req.effort);
    if (req.jsonSchema) args.push('--json-schema', JSON.stringify(req.jsonSchema));
    if (req.sessionId) args.push(req.resume ? '--resume' : '--session-id', req.sessionId);
    const t0 = Date.now();
    let result: Record<string, unknown> | undefined; let reportedModel: string | undefined; let sessionId = req.sessionId; let text = '';
    const r = await runProcess(bin, args, {
      cwd, stdin: req.prompt, timeoutMs: req.timeoutMs ?? 30 * 60_000, signal,
      onStdoutLine: (line) => {
        let e: Record<string, any>; try { e = JSON.parse(line); } catch { return; }
        if (e.type === 'system' && e.subtype === 'init') { reportedModel = e.model; sessionId = e.session_id; req.onEvent?.({ type: 'session', sessionId: e.session_id, model: e.model }); }
        else if (e.type === 'assistant') {
          for (const b of e.message?.content ?? []) if (b.type === 'text' && b.text) { text += b.text; req.onEvent?.({ type: 'text', text: b.text }); }
          if (e.message?.model) reportedModel = e.message.model;
        } else if (e.type === 'rate_limit_event') {
          const i = e.rate_limit_info ?? {};
          const now = new Date().toISOString();
          const st: 'ok' | 'warning' | 'limited' = i.status === 'allowed' ? 'ok' : i.status === 'allowed_warning' ? 'warning' : 'limited';
          const resetsAt = i.resetsAt ? new Date(i.resetsAt * 1000).toISOString() : undefined;
          const rawKey = String(i.rateLimitType ?? 'five_hour').toLowerCase();
          const winKey = /week|7d|seven/.test(rawKey) ? 'seven_day' : /5h|five/.test(rawKey) ? 'five_hour' : rawKey;
          const windows = { ...(this.usage.windows ?? {}), [winKey]: { state: st, utilization: typeof i.utilization === 'number' ? i.utilization : undefined, resetsAt, observedAt: now } };
          this.usage = { state: st, utilization: i.utilization, window: winKey, resetsAt, windows, observedAt: now };
          req.onEvent?.({ type: 'usage', status: this.usage });
        } else if (e.type === 'result') result = e;
      },
    });
    if (r.aborted) throw new ProviderError('CANCELLED', 'cancelled');
    if (r.timedOut) throw new ProviderError('TIMEOUT', `claude timed out after ${req.timeoutMs} ms`);
    if (!result) {
      const msg = (r.stderr || r.stdout).slice(-2000);
      const lim = detectUsageLimit(msg);
      if (lim.limited) throw new ProviderError('USAGE_LIMIT', msg.trim(), { resetsAt: lim.resetsAt });
      if (/not logged in|login|authenticat/i.test(msg)) throw new ProviderError('AUTH', msg.trim(), { remedy: 'Run `claude auth login`.' });
      throw new ProviderError('TRANSIENT', `claude exited ${r.code} without a result: ${msg.trim()}`);
    }
    if (result.is_error) {
      const msg = String(result.result ?? result.subtype ?? 'error');
      const lim = detectUsageLimit(msg);
      if (lim.limited) { this.usage = { state: 'limited', detail: msg, resetsAt: lim.resetsAt ?? this.usage.resetsAt, observedAt: new Date().toISOString() }; throw new ProviderError('USAGE_LIMIT', msg, { resetsAt: this.usage.resetsAt }); }
      throw new ProviderError('TRANSIENT', `claude error: ${msg}`);
    }
    const usage = (result.usage ?? {}) as Record<string, number>;
    const tokens = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.output_tokens ?? 0);
    return {
      text: String(result.result ?? text), json: result.structured_output, sessionId: String(result.session_id ?? sessionId ?? ''), reportedModel,
      tokens, costUsd: 0, listPriceUsd: Number(result.total_cost_usd ?? 0), durationMs: Date.now() - t0, provenance: 'live-call', usage: this.usage,
    };
  }
}
