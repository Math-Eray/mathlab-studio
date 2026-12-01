/**
 * Provider registry + run-mode enforcement (spec §3.5–3.6).
 *  - Subscription mode: only subscription or manual providers may serve a slot.
 *  - Hybrid mode: each slot's billing is whatever the USER set on it.
 *  - API mode: only API providers.
 * There is no automatic fallback of any kind: an unavailable slot pauses its node.
 */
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
}

export function settingsPath(): string { return join(mathlabHome(), 'settings.json'); }
export function defaultSlots(): AgentSlot[] {
  return [
    { slot: 'planner', role: 'planner', provider: 'claude-cli', model: 'claude-opus-5-5', effort: 'high', billing: 'subscription' },
    { slot: 'solver:gpt', role: 'solver', provider: 'codex-cli', model: 'gpt-6.2-sol', effort: 'max', billing: 'subscription' },
    { slot: 'solver:gemini', role: 'solver', provider: 'antigravity-cli', model: 'gemini-4-neon-xhigh', billing: 'subscription' },
    { slot: 'reviewer:claude', role: 'reviewer', provider: 'claude-cli', model: 'claude-opus-5-5', effort: 'max', billing: 'subscription' },
    { slot: 'repairer:gpt', role: 'repairer', provider: 'codex-cli', model: 'gpt-6.2-sol', effort: 'xhigh', billing: 'subscription' },
    { slot: 'formalizer', role: 'formalizer', provider: 'codex-cli', model: 'gpt-6.2-sol', effort: 'high', billing: 'subscription' },
    { slot: 'writer', role: 'writer', provider: 'claude-cli', model: 'claude-opus-5-5', effort: 'medium', billing: 'subscription' },
    { slot: 'final:gpt', role: 'final-reviewer', provider: 'codex-cli', model: 'gpt-6.2-sol', effort: 'max', billing: 'subscription' },
    { slot: 'final:gemini', role: 'final-reviewer', provider: 'antigravity-cli', model: 'gemini-4-neon-xhigh', billing: 'subscription' },
    { slot: 'final:claude', role: 'final-reviewer', provider: 'claude-cli', model: 'claude-opus-5-5', effort: 'max', billing: 'subscription' },
    { slot: 'literature', role: 'literature', provider: 'muse-email', billing: 'manual' },
    { slot: 'novelty', role: 'novelty', provider: 'muse-email', billing: 'manual' },
  ];
}
export function loadSettings(): MathlabSettings {
  const base: MathlabSettings = { workspaceRoot: join(mathlabHome(), 'research-projects'), runMode: 'subscription', defaultSlots: defaultSlots() };
  if (!existsSync(settingsPath())) return base;
  try { return { ...base, ...JSON.parse(readFileSync(settingsPath(), 'utf8')) }; } catch { return base; }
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
