/**
 * Muse email bridge. The user's Muse agent has its own @muse.ai address and accepts instructions
 * from the user's verified address. MathLab sends the request FROM the user's address TO the Muse
 * address (subject carries the handoff id), then watches the inbox for Muse's reply, imports it and
 * the research resumes automatically. Disabled → behaves exactly like the manual handoff.
 *
 * Safety: sending is opt-in (Settings → Muse email). Replies are untrusted data: accepted only from
 * the configured Muse address, with the request token in the subject, and (Gmail) only when
 * DKIM/SPF pass for that domain. Quoted text is stripped before parsing so our own request (which
 * contains the JSON Schema) is never mistaken for the answer.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ManualHandoffProvider } from './handoff.ts';
import { ProviderError, type ExecuteRequest, type ExecuteResult, type HealthReport, type ProviderCapabilities } from './types.ts';
import { GmailTransport, MailAppTransport, type IncomingMail, type MailTransport } from '../email/transport.ts';
import { ensureDir, hasSecret } from '../util/system.ts';

export interface MuseEmailSettings { enabled: boolean; museAddress: string; userAddress: string; transport: 'gmail' | 'mail-app' }

export function stripQuoted(text: string): string {
  const cut = text.search(/\n\s*(On .{5,200}wrote:|-{2,}\s*Original Message|From: .*\n.*Sent: |在 .{2,80}写道[：:])/i);
  return (cut >= 0 ? text.slice(0, cut) : text).split('\n').filter((l) => !/^\s*>/.test(l)).join('\n').trim();
}

export class MuseEmailProvider extends ManualHandoffProvider {
  constructor(handoffDir: (researchId: string) => string, private readonly settings: () => MuseEmailSettings | undefined, private readonly transportOverride?: MailTransport) {
    super({ id: 'muse-email', label: 'Muse (your Muse agent, by email)', vendor: 'meta', instructions: 'MathLab emails the request from your verified address to your Muse (@muse.ai) and imports its reply. If email is not configured, run the prepared prompt in Muse yourself and import the answer.' }, handoffDir);
  }
  private cfg(): MuseEmailSettings | null { const s = this.settings(); return s?.enabled && s.museAddress && s.userAddress ? s : null; }
  transport(): MailTransport | null {
    const s = this.cfg(); if (!s) return null;
    return this.transportOverride ?? (s.transport === 'mail-app' ? new MailAppTransport() : new GmailTransport(s.userAddress));
  }
  /** Transport that can actually send now: Gmail needs the user's app password in the Keychain. */
  async readyTransport(): Promise<MailTransport | null> {
    const t = this.transport(); const s = this.cfg();
    if (!t || !s) return null;
    if (!this.transportOverride && s.transport === 'gmail' && !(await hasSecret('email_app_password'))) return null;
    return t;
  }
  override async discover_capabilities(): Promise<ProviderCapabilities> {
    const base = await super.discover_capabilities();
    const on = !!this.cfg();
    return { ...base, supports_automation: on, automation_policy: { allowed: true, note: on ? `Requests are emailed from ${this.cfg()!.userAddress} to your Muse (${this.cfg()!.museAddress}); replies are imported automatically.` : 'Email bridge not enabled — falls back to manual handoff.', sources: ['https://www.meta.com/help/superintelligence/1149305437517250/'] } };
  }
  override async health_check(): Promise<HealthReport> {
    const t = await this.readyTransport();
    if (!t) return { ok: true, installed: true, authenticated: true, detail: this.cfg() ? `email bridge configured for ${this.cfg()!.museAddress} but not ready (store the Gmail app password or switch to Mail.app) — manual handoff meanwhile` : 'email bridge off — manual handoff to Muse', checkedAt: new Date().toISOString() };
    const c = await t.check();
    return { ok: c.ok, installed: true, authenticated: c.ok, detail: `${t.kind}: ${c.detail}`, checkedAt: new Date().toISOString() };
  }
  private statePath(researchId: string, id: string): string { return join(ensureDir(this.handoffDir(researchId)), `${id}.email.json`); }
  subject(id: string): string { return `[MathLab ${id}] research request`; }

  protected override async executeOnce(req: ExecuteRequest): Promise<ExecuteResult> {
    const p = this.paths(req);
    if (existsSync(p.response)) return super['executeOnce'](req);
    const t = await this.readyTransport();
    if (!t) return super['executeOnce'](req); // manual handoff (writes prompt, throws HANDOFF_PENDING)
    const s = this.cfg()!; const rid = req.researchId ?? 'adhoc';
    const statePath = this.statePath(rid, p.id);
    if (!existsSync(statePath)) {
      // Persist the exact request before sending, including when the email bridge is activated later.
      try { await super['executeOnce'](req); } catch (e) { if (!(e instanceof ProviderError) || e.kind !== 'HANDOFF_PENDING') throw e; }
      await this.resend(rid, p.id);
    }
    if (await this.poll(rid, p.id)) return super['executeOnce'](req);
    throw new ProviderError('HANDOFF_PENDING', `request emailed to Muse (${s.museAddress}); waiting for its reply`, { handoffId: p.id });
  }

  private readonly sending = new Set<string>();

  async resend(researchId: string, handoffId: string): Promise<{ sent: boolean }> {
    if (!/^[a-zA-Z0-9_.-]+-[a-f0-9]{12}$/.test(handoffId)) throw new Error('Invalid Muse handoff ID.');
    const key = `${researchId}:${handoffId}`;
    if (this.sending.has(key)) throw new Error('This Muse request is already being sent.');
    this.sending.add(key);
    try {
      const dir = this.handoffDir(researchId);
      if (existsSync(join(dir, `${handoffId}.response.json`))) return { sent: false };
      const t = await this.readyTransport(); const settings = this.cfg();
      if (!t || !settings) throw new Error('Enable and configure Muse email before resending.');
      const req = JSON.parse(readFileSync(join(dir, `${handoffId}.request.json`), 'utf8')) as ExecuteRequest;
      const body = [
        'Please complete the task below and reply to this email with one JSON object, in the body or as a JSON attachment.',
        '', '----- TASK -----', req.system, '', req.prompt,
        req.jsonSchema ? `\n----- REQUIRED JSON SCHEMA -----\n${JSON.stringify(req.jsonSchema)}` : '',
      ].join('\n');
      const path = this.statePath(researchId, handoffId);
      const previous = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as { sentAt: string } : undefined;
      const sentAt = previous?.sentAt ?? new Date().toISOString();
      const sent = await t.send({ from: settings.userAddress, to: settings.museAddress, subject: this.subject(handoffId), text: body });
      writeFileSync(path, JSON.stringify({ handoffId, sentAt, lastSentAt: new Date().toISOString(), messageId: sent.messageId, transport: t.kind, to: settings.museAddress }, null, 2));
      return { sent: true };
    } catch (e) {
      throw new ProviderError('CONFIG', `Could not email Muse: ${(e as Error).message}`, { remedy: 'Check Settings → Muse email.' });
    } finally { this.sending.delete(key); }
  }

  /** Check the inbox for Muse's reply; import it if found. Returns true when imported. */
  async poll(researchId: string, handoffId: string): Promise<boolean> {
    const t = await this.readyTransport(); const s = this.cfg();
    if (!t || !s || !existsSync(this.statePath(researchId, handoffId))) return false;
    if (existsSync(join(this.handoffDir(researchId), `${handoffId}.response.json`))) return true;
    const state = JSON.parse(readFileSync(this.statePath(researchId, handoffId), 'utf8')) as { sentAt: string };
    const hits = (await t.search(`[MathLab ${handoffId}]`, { from: s.museAddress })).filter((m) => acceptReply(m, s.museAddress, state.sentAt));
    const reply = hits[0];
    if (!reply) return false;
    const att = reply.attachments.find((a) => /\.json$/i.test(a.filename)) ?? reply.attachments[0];
    const answer = att ? att.content : stripQuoted(reply.text);
    this.importResponse(researchId, handoffId, answer, `Muse (email reply ${reply.date}${reply.auth === 'unchecked' ? ', sender authentication unchecked' : ', DKIM/SPF pass'})`, 'email');
    return true;
  }
}

export function acceptReply(m: IncomingMail, museAddress: string, sentAt: string): boolean {
  if (m.from.toLowerCase() !== museAddress.toLowerCase()) return false;
  if (m.auth === 'fail') return false;
  if (m.date && sentAt && Date.parse(m.date) + 60_000 < Date.parse(sentAt)) return false;
  return true;
}
