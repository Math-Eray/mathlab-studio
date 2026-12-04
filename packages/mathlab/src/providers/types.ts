/**
 * Unified Model Gateway contract (spec §3.5). Every provider — subscription CLI, official API,
 * manual handoff, or (tests only) mock — implements this interface. Capability claims are
 * verified at runtime by `health_check()` / `discover_models()`, never assumed.
 */
export type AuthType = 'official-cli-login' | 'api-key' | 'manual' | 'none';
export type Billing = 'subscription' | 'api' | 'manual';

export interface ModelInfo { id: string; displayName?: string; efforts: string[]; defaultEffort?: string; source: 'live-discovery' | 'cache' | 'configured' }

export interface AutomationPolicy {
  /** Whether unattended automation through this path is allowed by the vendor's terms as we understand them. */
  allowed: boolean;
  note: string;
  sources: string[];
}

export interface QuotaWindowStatus {
  state: 'ok' | 'warning' | 'limited';
  utilization?: number;
  resetsAt?: string;
  observedAt: string;
}

export interface UsageStatus {
  state: 'ok' | 'warning' | 'limited' | 'unknown';
  detail?: string;
  resetsAt?: string;
  utilization?: number;
  window?: string;
  windows?: Record<string, QuotaWindowStatus>;
  observedAt?: string;
}

export interface ProviderCapabilities {
  provider: string;
  vendor: 'openai' | 'anthropic' | 'google' | 'meta' | 'local';
  billing: Billing;
  authentication_type: AuthType;
  available_models: ModelInfo[];
  supported_reasoning_levels: string[];
  supports_streaming: boolean;
  supports_structured_output: boolean;
  supports_resume: boolean;
  supports_tools: boolean;
  supports_automation: boolean;
  automation_policy: AutomationPolicy;
  usage_limit_status: UsageStatus;
  is_mock: boolean;
}

export interface ExecuteRequest {
  /** Role/system rules. Delivered through the provider's own system channel when it has one. */
  system: string;
  prompt: string;
  /** JSON Schema the answer must satisfy (provider-native structured output when available). */
  jsonSchema?: Record<string, unknown>;
  model?: string;
  effort?: string;
  sessionId?: string;
  resume?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  onEvent?: (e: ProviderEvent) => void;
  /** Free-form tag for logs/handoffs (node + slot). */
  tag?: string;
  researchId?: string;
}

export type ProviderEvent =
  | { type: 'text'; text: string }
  | { type: 'status'; message: string }
  | { type: 'usage'; status: UsageStatus }
  | { type: 'session'; sessionId: string; model?: string };

export interface ExecuteResult {
  text: string;
  json?: unknown;
  sessionId?: string;
  /** Model id the provider REPORTED for this call (not the one we asked for). */
  reportedModel?: string;
  tokens: number;
  /** USD actually billed (API mode) — 0 on subscription. */
  costUsd: number;
  /** List-price equivalent reported by the CLI on subscription (informational, not billed). */
  listPriceUsd?: number;
  durationMs: number;
  provenance: 'live-call' | 'manual-handoff' | 'mock' | 'derived'; // derived: assembled by the program (e.g. a merged candidate), no model call
  usage?: UsageStatus;
}

export type ProviderErrorKind = 'AUTH' | 'USAGE_LIMIT' | 'POLICY' | 'NOT_INSTALLED' | 'TIMEOUT' | 'CANCELLED' | 'INVALID_OUTPUT' | 'TRANSIENT' | 'HANDOFF_PENDING' | 'CONFIG' | 'UNKNOWN';

export class ProviderError extends Error {
  constructor(readonly kind: ProviderErrorKind, message: string, readonly extra: { resetsAt?: string; handoffId?: string; retryable?: boolean; remedy?: string } = {}) {
    super(message);
  }
  get retryable(): boolean { return this.extra.retryable ?? (this.kind === 'TRANSIENT' || this.kind === 'TIMEOUT' || this.kind === 'INVALID_OUTPUT'); }
}

export interface HealthReport { ok: boolean; installed: boolean; authenticated: boolean; detail: string; version?: string; checkedAt: string }

export interface Provider {
  readonly id: string;
  authenticate(): Promise<{ instructions: string; command?: string }>;
  check_authentication(): Promise<{ authenticated: boolean; detail: string }>;
  discover_models(): Promise<ModelInfo[]>;
  discover_capabilities(): Promise<ProviderCapabilities>;
  get_available_reasoning_levels(model?: string): Promise<string[]>;
  create_session(): Promise<{ sessionId?: string }>;
  execute(req: ExecuteRequest): Promise<ExecuteResult>;
  stream(req: ExecuteRequest): AsyncIterable<ProviderEvent | { type: 'result'; result: ExecuteResult }>;
  resume(sessionId: string, req: ExecuteRequest): Promise<ExecuteResult>;
  cancel(): Promise<void>;
  get_usage(): Promise<UsageStatus>;
  health_check(): Promise<HealthReport>;
}

/** Shared helpers so each provider only writes what is specific to it. */
export abstract class BaseProvider implements Provider {
  abstract readonly id: string;
  protected usage: UsageStatus = { state: 'unknown' };
  protected controllers = new Set<AbortController>();
  abstract authenticate(): Promise<{ instructions: string; command?: string }>;
  abstract check_authentication(): Promise<{ authenticated: boolean; detail: string }>;
  abstract discover_models(): Promise<ModelInfo[]>;
  abstract discover_capabilities(): Promise<ProviderCapabilities>;
  abstract health_check(): Promise<HealthReport>;
  protected abstract executeOnce(req: ExecuteRequest, signal: AbortSignal): Promise<ExecuteResult>;

  async get_available_reasoning_levels(model?: string): Promise<string[]> {
    const models = await this.discover_models();
    const m = model ? models.find((x) => x.id === model) : models[0];
    return m?.efforts ?? [];
  }
  async create_session(): Promise<{ sessionId?: string }> { return {}; }
  async execute(req: ExecuteRequest): Promise<ExecuteResult> {
    const ctl = new AbortController();
    const onAbort = () => ctl.abort();
    req.signal?.addEventListener('abort', onAbort, { once: true });
    this.controllers.add(ctl);
    try { return await this.executeOnce(req, ctl.signal); } finally { this.controllers.delete(ctl); req.signal?.removeEventListener('abort', onAbort); }
  }
  async *stream(req: ExecuteRequest): AsyncIterable<ProviderEvent | { type: 'result'; result: ExecuteResult }> {
    const queue: ProviderEvent[] = []; let wake: (() => void) | null = null; let done = false; let result: ExecuteResult | undefined; let error: unknown;
    const p = this.execute({ ...req, onEvent: (e) => { req.onEvent?.(e); queue.push(e); wake?.(); } }).then((r) => { result = r; }, (e) => { error = e; }).finally(() => { done = true; wake?.(); });
    while (!done || queue.length) {
      if (queue.length) { yield queue.shift()!; continue; }
      await new Promise<void>((r) => { wake = r; }); wake = null;
    }
    await p;
    if (error) throw error;
    yield { type: 'result', result: result! };
  }
  async resume(sessionId: string, req: ExecuteRequest): Promise<ExecuteResult> { return this.execute({ ...req, sessionId, resume: true }); }
  async cancel(): Promise<void> { for (const c of this.controllers) c.abort(); }
  async get_usage(): Promise<UsageStatus> { return this.usage; }
}

/** Heuristic detection of usage-limit messages across vendors. */
export function detectUsageLimit(text: string): { limited: boolean; resetsAt?: string } {
  const t = text.toLowerCase();
  const limited = /usage limit|rate limit|limit reached|quota|too many requests|resource_exhausted|hit your .*limit|out of (credits|usage)/.test(t);
  const m = /try again at ([^.\n]+?)(?:\.|$)/i.exec(text) ?? /resets? (?:at|on) ([^.\n]+)/i.exec(text);
  return { limited, resetsAt: m?.[1]?.trim() };
}
