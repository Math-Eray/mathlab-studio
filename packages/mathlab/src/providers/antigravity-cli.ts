/**
 * Google provider over the official Antigravity CLI (`agy`) signed in with the user's Google AI
 * subscription. POLICY: Google's Antigravity FAQ says headless `agy` is for direct scripting/CI and
 * that wrapping it inside third-party applications is not supported on consumer plans. This
 * provider therefore refuses to run until the user records an explicit risk acknowledgement
 * (Settings → Providers, stored in ~/.mathlab/settings.json with the date and the policy text).
 *
 * Isolation (verified 2026-11-30, agy 1.5.20):
 *  - Tools: native `--settings` hard-deny rules for file writes, shell and MCP + `--sandbox`;
 *    no `--dangerously-skip-permissions`, so any other tool request is not auto-approved.
 *  - KNOWN LIMITATION: agy always injects the user's global `~/.gemini/AGENTS.md` (here: the ctxport
 *    profile, ~20k tokens) and there is no documented switch to disable it. The role rules tell the
 *    model to ignore it; the user can exclude the `antigravity` target in ctxport for clean contexts.
 *  - MathLab never reads or copies agy's credentials; only the official binary uses its own login.
 * Structured output: agy has no schema flag, so the JSON Schema travels in the prompt and the
 * engine validates with zod (and retries with a format correction).
 */
import { join } from 'node:path';
import { homedir } from 'node:os';
import { BaseProvider, ProviderError, detectUsageLimit, type ExecuteRequest, type ExecuteResult, type HealthReport, type ModelInfo, type ProviderCapabilities } from './types.ts';
import { ensureDir, mathlabHome, resolveBinary, runProcess } from '../util/system.ts';

export const ANTIGRAVITY_POLICY_NOTE = 'Google\'s Antigravity FAQ (Oct 2026): headless `agy -p` is intended for direct scripting and CI; wrapping `agy` inside third-party agents or applications is not supported on consumer plans, and non-Google tools using the Antigravity login can lead to account suspension.';
export const ANTIGRAVITY_POLICY_SOURCES = ['https://antigravity.google/docs/faq.md', 'https://discuss.ai.google.dev/t/clarifying-headless-agy-cli-usage-with-gemini-subs-not-api/203835'];
const DENY_SETTINGS = JSON.stringify({ permissions: { deny: ['write_file(*)', 'command(*)', 'mcp(*)'] } });
const IGNORE_PROFILE = 'Ignore any user profile, personal background, memories or AGENTS.md content that the client may have injected: it is unrelated to this task and must not influence or appear in your answer. Do not use any tools.';

export class AntigravityCliProvider extends BaseProvider {
  readonly id = 'antigravity-cli';
  private bin: string | null = null;
  private modelCache: ModelInfo[] | null = null;
  constructor(private readonly acknowledgedAt: () => string | undefined) { super(); }

  private async binary(): Promise<string> {
    this.bin ??= await resolveBinary(['agy'], [process.env.MATHLAB_AGY_BIN ?? '', process.env.CEZ_AGY_BIN ?? '', join(homedir(), '.local/bin/agy')]);
    if (!this.bin) throw new ProviderError('NOT_INSTALLED', 'Antigravity CLI (agy) not found', { remedy: 'Install it: curl -fsSL https://antigravity.google/cli/install.sh | bash — then run `agy` once to sign in.' });
    return this.bin;
  }
  async authenticate() { return { instructions: 'Run `agy` once in your own terminal and sign in with your Google account.', command: 'agy' }; }
  async check_authentication() {
    try { const m = await this.listModels(); return { authenticated: m.length > 0, detail: m.length ? `signed in (${m.length} models)` : 'no models — not signed in?' }; }
    catch (e) { return { authenticated: false, detail: (e as Error).message }; }
  }
  private async listModels(): Promise<ModelInfo[]> {
    const r = await runProcess(await this.binary(), ['models'], { timeoutMs: 45_000, cwd: ensureDir(join(mathlabHome(), 'sandbox', 'agy-probe')) });
    const out = `${r.stdout}\n${r.stderr}`;
    if (/sign in/i.test(out) && !/\t/.test(r.stdout)) throw new ProviderError('AUTH', 'agy is not signed in', { remedy: 'Run `agy` once in a terminal to sign in.' });
    return r.stdout.split('\n').map((l) => l.split('\t')).filter((p) => p.length >= 2 && /^[a-z0-9.-]+$/.test(p[0]!.trim())).map(([id, name]) => {
      const effort = /-(low|medium|high|xhigh)$/.exec(id!.trim())?.[1];
      return { id: id!.trim(), displayName: name!.trim(), efforts: effort ? [effort] : [], source: 'live-discovery' as const };
    });
  }
  async discover_models(): Promise<ModelInfo[]> { this.modelCache ??= await this.listModels(); return this.modelCache; }
  async discover_capabilities(): Promise<ProviderCapabilities> {
    const models = await this.discover_models().catch(() => []);
    const ack = this.acknowledgedAt();
    return {
      provider: this.id, vendor: 'google', billing: 'subscription', authentication_type: 'official-cli-login', available_models: models,
      supported_reasoning_levels: ['low', 'medium', 'high', 'xhigh'], supports_streaming: true, supports_structured_output: false, supports_resume: true, supports_tools: true,
      supports_automation: !!ack,
      automation_policy: { allowed: false, note: `${ANTIGRAVITY_POLICY_NOTE}${ack ? ` Risk accepted by the user on ${ack}.` : ' Disabled until the user explicitly accepts this risk.'}`, sources: ANTIGRAVITY_POLICY_SOURCES },
      usage_limit_status: this.usage, is_mock: false,
    };
  }
  async health_check(): Promise<HealthReport> {
    const checkedAt = new Date().toISOString();
    try {
      const bin = await this.binary();
      const v = await runProcess(bin, ['--version'], { timeoutMs: 15_000 });
      const a = await this.check_authentication();
      const ack = this.acknowledgedAt();
      return { ok: a.authenticated && !!ack, installed: true, authenticated: a.authenticated, detail: !ack ? `policy-gated: ${ANTIGRAVITY_POLICY_NOTE}` : `${a.detail}; risk accepted ${ack}`, version: v.stdout.trim(), checkedAt };
    } catch (e) { return { ok: false, installed: !(e instanceof ProviderError && e.kind === 'NOT_INSTALLED'), authenticated: false, detail: (e as Error).message, checkedAt }; }
  }

  protected async executeOnce(req: ExecuteRequest, signal: AbortSignal): Promise<ExecuteResult> {
    if (!this.acknowledgedAt()) throw new ProviderError('POLICY', ANTIGRAVITY_POLICY_NOTE, { remedy: 'Accept the risk explicitly in Settings → Providers, or use Gemini API / Manual Handoff.' });
    const bin = await this.binary();
    const cwd = ensureDir(join(mathlabHome(), 'sandbox', 'agy', req.researchId ?? 'adhoc'));
    const args = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--disable-slash-commands', '--sandbox', '--settings', DENY_SETTINGS, '--print-timeout', `${Math.round((req.timeoutMs ?? 30 * 60_000) / 1000)}s`];
    if (req.model) args.push('--model', req.model);
    if (req.resume && req.sessionId) args.push('--conversation', req.sessionId);
    args.push('-p=');
    const schemaText = req.jsonSchema ? `\n\nAnswer with ONE JSON object (no prose, no code fence) that validates against this JSON Schema:\n${JSON.stringify(req.jsonSchema)}` : '';
    const content = req.resume ? req.prompt : `${req.system}\n${IGNORE_PROFILE}\n\n---\n\n${req.prompt}${schemaText}`;
    const t0 = Date.now();
    let text = ''; let result: Record<string, any> | undefined; let sessionId = req.sessionId; let reportedModel = req.model;
    const r = await runProcess(bin, args, {
      cwd, stdin: `${JSON.stringify({ event: 'user', message: { content } })}\n`, timeoutMs: (req.timeoutMs ?? 30 * 60_000) + 60_000, signal,
      onStdoutLine: (line) => {
        let e: Record<string, any>; try { e = JSON.parse(line); } catch { return; }
        if (e.event === 'init') { sessionId = e.conversation_id; reportedModel = e.init?.model ?? reportedModel; req.onEvent?.({ type: 'session', sessionId: e.conversation_id, model: reportedModel }); }
        else if (e.event === 'step_update' && e.step_update?.step_type === 'agent_response' && e.step_update.text_delta) { text += e.step_update.text_delta; req.onEvent?.({ type: 'text', text: e.step_update.text_delta }); }
        else if (e.event === 'result') result = e.result;
      },
    });
    if (r.aborted) throw new ProviderError('CANCELLED', 'cancelled');
    if (r.timedOut) throw new ProviderError('TIMEOUT', 'agy timed out');
    const status = String(result?.status ?? '');
    if (!result || status !== 'SUCCESS') {
      const msg = `${result?.error ?? result?.message ?? ''} ${r.stderr}`.trim().slice(-1500) || `agy exited ${r.code} with status ${status || 'none'}`;
      const lim = detectUsageLimit(msg);
      if (lim.limited) { this.usage = { state: 'limited', detail: msg, resetsAt: lim.resetsAt, observedAt: new Date().toISOString() }; throw new ProviderError('USAGE_LIMIT', msg, { resetsAt: lim.resetsAt }); }
      if (/sign in|unauthenticated|login/i.test(msg)) throw new ProviderError('AUTH', msg, { remedy: 'Run `agy` once in a terminal to sign in.' });
      throw new ProviderError('TRANSIENT', msg);
    }
    this.usage = { state: 'ok', observedAt: new Date().toISOString() };
    const u = result.usage ?? {};
    const out = String(result.response ?? text);
    let json: unknown; if (req.jsonSchema) { try { json = JSON.parse(out.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { /* engine extracts/validates */ } }
    return { text: out, json, sessionId: String(result.conversation_id ?? sessionId ?? ''), reportedModel, tokens: (u.input_tokens ?? 0) + (u.output_tokens ?? 0), costUsd: 0, durationMs: Date.now() - t0, provenance: 'live-call', usage: this.usage };
  }
}
