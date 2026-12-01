/**
 * Provider registry + run-mode enforcement (spec §3.5–3.6).
 *  - Subscription mode: only subscription or manual providers may serve a slot.
 *  - Hybrid mode: each slot's billing is whatever the USER set on it.
 *  - API mode: only API providers.
 * There is no automatic fallback of any kind: an unavailable slot pauses its node.
 */
import { join } from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRunner } from '../../../cezar/src/core/runner-factory.ts';
import { ClaudeCliProvider } from './claude-cli.ts';
import { CodexCliProvider } from './codex-cli.ts';
import { GeminiApiProvider, OpenAICompatibleProvider } from './api-providers.ts';
import { ManualHandoffProvider } from './handoff.ts';
import { BaseProvider, ProviderError, type ExecuteRequest, type ExecuteResult, type HealthReport, type ModelInfo, type Provider, type ProviderCapabilities } from './types.ts';
import { ensureDir, mathlabHome, resolveBinary } from '../util/system.ts';
import type { AgentSlot } from '../types.ts';

export interface MathlabSettings {
  workspaceRoot: string;
  runMode: 'subscription' | 'hybrid' | 'api';
  /** Recorded only when the user explicitly accepted the Antigravity consumer-plan policy risk. */
  antigravityPolicyAcknowledgedAt?: string;
  defaultSlots: AgentSlot[];
}

export function settingsPath(): string { return join(mathlabHome(), 'settings.json'); }
export function defaultSlots(): AgentSlot[] {
  return [
    { slot: 'planner', role: 'planner', provider: 'claude-cli', model: 'claude-opus-5-5', effort: 'high', billing: 'subscription' },
    { slot: 'solver:gpt', role: 'solver', provider: 'codex-cli', model: 'gpt-6.2-sol', effort: 'max', billing: 'subscription' },
    { slot: 'solver:gemini', role: 'solver', provider: 'gemini-handoff', billing: 'manual' },
    { slot: 'reviewer:claude', role: 'reviewer', provider: 'claude-cli', model: 'claude-opus-5-5', effort: 'max', billing: 'subscription' },
    { slot: 'repairer:gpt', role: 'repairer', provider: 'codex-cli', model: 'gpt-6.2-sol', effort: 'xhigh', billing: 'subscription' },
    { slot: 'formalizer', role: 'formalizer', provider: 'codex-cli', model: 'gpt-6.2-sol', effort: 'high', billing: 'subscription' },
    { slot: 'writer', role: 'writer', provider: 'claude-cli', model: 'claude-opus-5-5', effort: 'medium', billing: 'subscription' },
    { slot: 'final:gpt', role: 'final-reviewer', provider: 'codex-cli', model: 'gpt-6.2-sol', effort: 'max', billing: 'subscription' },
    { slot: 'final:gemini', role: 'final-reviewer', provider: 'gemini-handoff', billing: 'manual' },
    { slot: 'final:claude', role: 'final-reviewer', provider: 'claude-cli', model: 'claude-opus-5-5', effort: 'max', billing: 'subscription' },
    { slot: 'literature', role: 'literature', provider: 'muse-handoff', billing: 'manual' },
    { slot: 'novelty', role: 'novelty', provider: 'muse-handoff', billing: 'manual' },
  ];
}
export function loadSettings(): MathlabSettings {
  const base: MathlabSettings = { workspaceRoot: join(mathlabHome(), 'research-projects'), runMode: 'subscription', defaultSlots: defaultSlots() };
  if (!existsSync(settingsPath())) return base;
  try { return { ...base, ...JSON.parse(readFileSync(settingsPath(), 'utf8')) }; } catch { return base; }
}
export function saveSettings(s: MathlabSettings): void { ensureDir(mathlabHome()); writeFileSync(settingsPath(), JSON.stringify(s, null, 2)); }

/** Google Antigravity CLI via cezar's AntigravityRunner — disabled unless the user acknowledged the policy. */
class AntigravityGatedProvider extends BaseProvider {
  readonly id = 'antigravity-cli';
  static readonly POLICY_NOTE = 'Google\'s Antigravity FAQ (Oct 2026) says headless `agy` is for your own scripts/CI and that wrapping it inside third-party agents or applications is not supported on consumer plans; misuse can lead to account suspension.';
  constructor(private readonly settings: () => MathlabSettings) { super(); }
  async authenticate() { return { instructions: 'Install the Antigravity CLI and sign in with `agy` in your own terminal.', command: 'agy' }; }
  async check_authentication() { return { authenticated: false, detail: 'not checked: provider is policy-gated' }; }
  async discover_models(): Promise<ModelInfo[]> { return []; }
  async discover_capabilities(): Promise<ProviderCapabilities> {
    return { provider: this.id, vendor: 'google', billing: 'subscription', authentication_type: 'official-cli-login', available_models: [], supported_reasoning_levels: [], supports_streaming: true, supports_structured_output: false, supports_resume: true, supports_tools: true, supports_automation: false, automation_policy: { allowed: false, note: AntigravityGatedProvider.POLICY_NOTE, sources: ['https://discuss.ai.google.dev/t/clarifying-headless-agy-cli-usage-with-gemini-subs-not-api/203835'] }, usage_limit_status: this.usage, is_mock: false };
  }
  async health_check(): Promise<HealthReport> {
    const bin = await resolveBinary(['agy'], [process.env.CEZ_AGY_BIN ?? '']);
    const ack = !!this.settings().antigravityPolicyAcknowledgedAt;
    return { ok: !!bin && ack, installed: !!bin, authenticated: false, detail: !ack ? `BLOCKED by policy: ${AntigravityGatedProvider.POLICY_NOTE}` : bin ? 'acknowledged by user' : 'agy not installed', checkedAt: new Date().toISOString() };
  }
  protected async executeOnce(req: ExecuteRequest): Promise<ExecuteResult> {
    if (!this.settings().antigravityPolicyAcknowledgedAt) throw new ProviderError('POLICY', AntigravityGatedProvider.POLICY_NOTE, { remedy: 'Use Gemini API mode or Manual Handoff.' });
    const cwd = ensureDir(join(mathlabHome(), 'sandbox', 'agy', req.researchId ?? 'adhoc'));
    const t0 = Date.now();
    const r = await createRunner('antigravity').run({ userPrompt: `${req.system}\n\n---\n\n${req.prompt}`, cwd, allowedTools: [], model: req.model, timeoutMs: req.timeoutMs, globalInstructions: false } as never);
    return { text: r.text, sessionId: r.sessionId, reportedModel: req.model, tokens: r.tokensUsed, costUsd: 0, durationMs: Date.now() - t0, provenance: 'live-call' };
  }
}

export class ProviderRegistry {
  private readonly providers = new Map<string, Provider>();
  constructor(private settings: MathlabSettings = loadSettings(), opts: { workspaceRoot?: string } = {}) {
    const root = opts.workspaceRoot ?? settings.workspaceRoot;
    const handoffDir = (rid: string) => join(root, rid, 'handoff');
    this.register(new ClaudeCliProvider());
    this.register(new CodexCliProvider());
    this.register(new GeminiApiProvider());
    this.register(new OpenAICompatibleProvider('openai-api', { baseUrl: 'https://api.openai.com/v1', secretName: 'openai_api_key', vendor: 'openai', keyUrl: 'https://platform.openai.com/api-keys', terms: 'https://openai.com/policies/terms-of-use' }));
    this.register(new OpenAICompatibleProvider('meta-model-api', { baseUrl: 'https://api.meta.ai/v1', secretName: 'meta_api_key', vendor: 'meta', keyUrl: 'https://dev.meta.ai', terms: 'https://developer.meta.com/ai/' }));
    this.register(new ManualHandoffProvider({ id: 'gemini-handoff', label: 'Gemini (your Google AI Pro account, run by you)', vendor: 'google', instructions: 'Open the Gemini app or Antigravity yourself, start a fresh chat, choose the strongest model your plan offers (e.g. Gemini 4 Neon with the highest thinking level), paste the prompt, then import the answer in MathLab and report the exact model name shown.' }, handoffDir));
    this.register(new ManualHandoffProvider({ id: 'muse-handoff', label: 'Muse (your personal Muse agent, run by you)', vendor: 'meta', instructions: 'Open Muse yourself, start a fresh task, paste the prompt, then import the literature report (JSON, Markdown, PDF or BibTeX) in MathLab.' }, handoffDir));
    this.register(new AntigravityGatedProvider(() => this.settings));
  }
  register(p: Provider): void { this.providers.set(p.id, p); }
  get(id: string): Provider {
    const p = this.providers.get(id);
    if (!p) throw new ProviderError('CONFIG', `unknown provider ${id}`);
    return p;
  }
  list(): Provider[] { return [...this.providers.values()]; }
  updateSettings(s: MathlabSettings): void { this.settings = s; }

  /** Enforce the run mode for one slot. Throws POLICY — never substitutes another provider. */
  async assertSlotAllowed(slot: AgentSlot, runMode: 'subscription' | 'hybrid' | 'api'): Promise<Provider> {
    const p = this.get(slot.provider);
    const caps = await p.discover_capabilities();
    if (caps.is_mock && process.env.MATHLAB_TEST !== '1') throw new ProviderError('POLICY', `mock provider ${p.id} cannot be used outside tests`);
    if (runMode === 'subscription' && caps.billing === 'api') throw new ProviderError('POLICY', `slot ${slot.slot} uses paid API provider ${p.id} but the research runs in Subscription Mode`, { remedy: 'Switch the research to Hybrid/API mode explicitly, or assign a subscription/manual provider.' });
    if (runMode === 'api' && caps.billing !== 'api' && !caps.is_mock) throw new ProviderError('POLICY', `slot ${slot.slot} must use an API provider in API Mode`);
    if (runMode === 'hybrid' && caps.billing === 'api' && slot.billing !== 'api') throw new ProviderError('POLICY', `slot ${slot.slot} was not explicitly set to API billing`);
    return p;
  }
}
