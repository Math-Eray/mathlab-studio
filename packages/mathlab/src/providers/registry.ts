/**
 * Provider registry + run-mode enforcement (spec §3.5–3.6).
 *  - Subscription mode: only subscription or manual providers may serve a slot.
 *  - Hybrid mode: each slot's billing is whatever the USER set on it.
 *  - API mode: only API providers.
 * There is no automatic fallback of any kind: an unavailable slot pauses its node.
 */
import { productionParams, type StrategyParams } from '../evolution/release.ts';
type StrategyDefaults = Omit<StrategyParams, 'solverStrategy' | 'maxLemmaAttempts'>;
import { join } from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { ClaudeCliProvider } from './claude-cli.ts';
import { CodexCliProvider } from './codex-cli.ts';
import { GeminiApiProvider, OpenAICompatibleProvider } from './api-providers.ts';
import { ManualHandoffProvider } from './handoff.ts';
import { AntigravityCliProvider } from './antigravity-cli.ts';
import { MuseEmailProvider, type MuseEmailSettings } from './muse-email.ts';
import { ProviderError, type Provider } from './types.ts';
import { ensureDir, mathlabHome } from '../util/system.ts';
import type { AgentSlot } from '../types.ts';

export interface MathlabSettings {
  workspaceRoot: string;
  runMode: 'subscription' | 'hybrid' | 'api';
  /** Recorded only when the user explicitly accepted the Antigravity consumer-plan policy risk. */
  antigravityPolicyAcknowledgedAt?: string;
  antigravityPolicyAcknowledgement?: string;
  museEmail?: MuseEmailSettings;
  defaultSlots: AgentSlot[];
  /** Used for new studies. `escalate` (default): one solver at a time, the next one only when it is stuck. */
  solverStrategy?: 'parallel' | 'escalate';
  /** Final-reviewer slots that must all PASS (default: Claude only). Unset in a study = original triple rule. */
  finalReviewers?: string[];
  /** GitHub research synchronization (repository must be confirmed by the user before anything is written). */
  githubSync?: Partial<import('../github/sync.ts').SyncConfig>;
}

export function settingsPath(): string { return join(mathlabHome(), 'settings.json'); }
export function defaultSlots(): AgentSlot[] {
  // User defaults (2026-12-01): Gemini 4 Neon (high) leads the solving work; GPT-6.2 Sol (high) is the
  // independent second solver and Lean formalizer; Claude Opus 5.5 (high) plans, reviews and writes;
  // Muse is reached by email. Effort for Gemini is encoded in the agy model id.
  const gemini = { provider: 'antigravity-cli', model: 'gemini-4-neon-high', billing: 'subscription' as const };
  const gpt = { provider: 'codex-cli', model: 'gpt-6.2-sol', effort: 'high', billing: 'subscription' as const };
  const claude = { provider: 'claude-cli', model: 'claude-opus-5-5', effort: 'high', billing: 'subscription' as const };
  return [
    { slot: 'planner', role: 'planner', ...claude },
    { slot: 'solver:gemini', role: 'solver', ...gemini },
    { slot: 'solver:gpt', role: 'solver', ...gpt },
    { slot: 'reviewer:claude', role: 'reviewer', ...claude },
    { slot: 'repairer:gemini', role: 'repairer', ...gemini },
    { slot: 'formalizer', role: 'formalizer', ...gpt },
    { slot: 'writer', role: 'writer', ...claude },
    { slot: 'final:gpt', role: 'final-reviewer', ...gpt },
    { slot: 'final:gemini', role: 'final-reviewer', ...gemini },
    { slot: 'final:claude', role: 'final-reviewer', ...claude },
    // Optional second final reviewer (used only when the final-review setting includes it).
    { slot: 'final:muse', role: 'final-reviewer', provider: 'muse-email', billing: 'manual' },
    { slot: 'literature', role: 'literature', provider: 'muse-email', billing: 'manual' },
    { slot: 'novelty', role: 'novelty', provider: 'muse-email', billing: 'manual' },
  ];
}
export function loadSettings(): MathlabSettings {
  // User preference (2026-12-01): one solver at a time with escalation; final review by Claude only (Muse optional).
  const base: MathlabSettings = { workspaceRoot: join(mathlabHome(), 'research-projects'), runMode: 'subscription', defaultSlots: defaultSlots(), solverStrategy: 'escalate', finalReviewers: ['final:claude'] };
  if (!existsSync(settingsPath())) return base;
  try { return { ...base, ...JSON.parse(readFileSync(settingsPath(), 'utf8')) }; } catch { return base; }
}
/**
 * Solver/final-review policy for a new study: the request's own choice, else the Settings default.
 * A final-review list that names a slot missing from the study's roster is dropped (the study then uses
 * the original triple rule) rather than blocking a study at its last step.
 */
export function policyFrom(b: { solverStrategy?: 'parallel' | 'escalate'; finalReviewers?: string[]; slots?: unknown }, s: MathlabSettings, strategy: StrategyParams = productionParams()): StrategyDefaults & { solverStrategy?: 'parallel' | 'escalate'; finalReviewers?: string[] } {
  const slots = (Array.isArray(b.slots) ? b.slots : s.defaultSlots) as Array<{ slot?: unknown; role?: unknown }>;
  const finals = new Set(slots.filter((x) => x.role === 'final-reviewer').map((x) => String(x.slot)));
  const fr = b.finalReviewers ?? s.finalReviewers;
  // Phase 5b: a released (human-approved) strategy supplies defaults below the request and above Settings.
  const { maxLemmaAttempts: _m, solverStrategy: st, ...rest } = strategy;
  return { ...rest, solverStrategy: b.solverStrategy ?? st ?? s.solverStrategy, finalReviewers: fr && fr.every((x) => finals.has(x)) ? fr : undefined };
}
export function saveSettings(s: MathlabSettings): void { ensureDir(mathlabHome()); writeFileSync(settingsPath(), JSON.stringify(s, null, 2)); }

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
    this.register(new AntigravityCliProvider(() => this.settings.antigravityPolicyAcknowledgedAt));
    this.register(new MuseEmailProvider(handoffDir, () => this.settings.museEmail));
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
