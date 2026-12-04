import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, defaultRouter, mockSlots } from './testkit.ts';
import { MuseEmailProvider, stripQuoted, acceptReply } from '../src/providers/muse-email.ts';
import { pollEmailHandoffs } from '../src/email/watcher.ts';
import type { MailTransport, OutgoingMail, IncomingMail } from '../src/email/transport.ts';
import { AntigravityCliProvider } from '../src/providers/antigravity-cli.ts';

class FakeMail implements MailTransport {
  readonly kind = 'test' as const;
  sent: OutgoingMail[] = []; inbox: IncomingMail[] = [];
  async send(m: OutgoingMail) { this.sent.push(m); return { messageId: `m${this.sent.length}` }; }
  async search(token: string, opts: { from: string }) { return this.inbox.filter((m) => m.subject.includes(token) && m.from.includes(opts.from)); }
  async check() { return { ok: true, detail: 'fake' }; }
}
const MUSE = 'ray-muse@muse.ai'; const ME = 'me@example.com';
// Shape taken from the real Muse reply of 2026-12-01 (prose accessStatus, null identifiers).
const litReply = { records: [{ title: 'On sums of odd numbers', authors: ['A. Author'], doi: null, arxivId: null, accessStatus: 'Open access; full text of the relevant section read', evidence: 'Section 2.5' }], summary: 'classical' };

describe('Muse email bridge', () => {
  it('emails the request from the user to Muse, waits, imports the reply and auto-resumes', async () => {
    const mail = new FakeMail();
    const slots = [...mockSlots(), { slot: 'literature', role: 'literature' as const, provider: 'muse-email', billing: 'manual' as const }];
    const { engine, registry, home } = setup(defaultRouter, { slots });
    registry.register(new MuseEmailProvider((rid) => join(home, 'research-projects', rid, 'handoff'), () => ({ enabled: true, museAddress: MUSE, userAddress: ME, transport: 'gmail' }), mail));
    const id = engine.create({ title: 'odd sums', statement: 'For all n ≥ 1, the sum of the first n odd numbers is n².' }, { slots });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({ from: ME, to: MUSE });
    const handoff = engine.working(id).waiting!.handoffs![0]!;
    expect(mail.sent[0]!.subject).toContain(handoff.handoffId);
    // Spoofed sender and failed DKIM are ignored.
    mail.inbox.push({ id: '1', from: 'attacker@evil.test', subject: `Re: [MathLab ${handoff.handoffId}] research request`, date: new Date().toISOString(), text: JSON.stringify({ records: [] }), attachments: [], auth: 'pass' });
    mail.inbox.push({ id: '2', from: MUSE, subject: `Re: [MathLab ${handoff.handoffId}] research request`, date: new Date().toISOString(), text: '{"records":[]}', attachments: [], auth: 'fail' });
    expect((await pollEmailHandoffs(engine, { resume: false }))[0]!.imported).toBe(false);
    // Genuine reply with our request quoted below it.
    mail.inbox.push({ id: '3', from: MUSE, subject: `Re: [MathLab ${handoff.handoffId}] research request`, date: new Date().toISOString(), text: `${JSON.stringify(litReply)}\n\nOn Mon, Dec 1, 2026 at 10:00 AM <${ME}> wrote:\n> REQUIRED JSON SCHEMA {"type":"object"}`, attachments: [], auth: 'pass' });
    const res = await pollEmailHandoffs(engine, { resume: false });
    expect(res[0]!.imported).toBe(true);
    expect(await engine.resume(id)).toBe('WAITING_FOR_HUMAN');
    expect(engine.working(id).waiting?.kind).toBe('approval');
    const lit = engine.store.all<any>("SELECT * FROM literature WHERE research_id = ? AND source = 'muse-handoff'", id);
    expect(lit.map((l) => l.title)).toContain('On sums of odd numbers');
    expect(lit[0].verification).toBe('UNVERIFIED'); // never trusted until resolved
    expect(lit[0].access_status).toBe('FULL_TEXT');
    expect(mail.sent).toHaveLength(1); // no duplicate email on resume
  });

  it('falls back to manual handoff when the bridge is off', async () => {
    const slots = [...mockSlots(), { slot: 'literature', role: 'literature' as const, provider: 'muse-email', billing: 'manual' as const }];
    const { engine } = setup(defaultRouter, { slots });
    const id = engine.create({ title: 't', statement: 'For all n ≥ 1, the sum of the first n odd numbers is n².' }, { slots });
    expect(await engine.run(id)).toBe('WAITING_FOR_HUMAN');
    const h = engine.working(id).waiting!.handoffs![0]!;
    expect(existsSync(h.promptPath)).toBe(true);
    expect(readFileSync(h.promptPath, 'utf8')).toMatch(/Muse/);
  });

  it('a configured Gmail bridge without an app password falls back to manual handoff instead of failing', async () => {
    delete process.env.MATHLAB_EMAIL_APP_PASSWORD;
    const p = new MuseEmailProvider(() => '/tmp/mathlab-test-handoff', () => ({ enabled: true, museAddress: MUSE, userAddress: ME, transport: 'gmail' }));
    if (await (await import('../src/util/system.ts')).hasSecret('email_app_password')) return; // a real password is stored on this machine
    expect(await p.readyTransport()).toBeNull();
    expect((await p.health_check()).detail).toMatch(/not ready/);
  });

  it('default roster: a single Gemini Neon high prover, GPT Sol high formalizer and Claude Opus high', async () => {
    const { defaultSlots } = await import('../src/providers/registry.ts');
    const d = defaultSlots();
    expect(d.filter((x) => x.role === 'solver')).toMatchObject([{ provider: 'antigravity-cli', model: 'gemini-4-neon-high' }]);
    expect(d.find((x) => x.slot === 'formalizer')).toMatchObject({ model: 'gpt-6.2-sol', effort: 'high' });
    expect(d.find((x) => x.slot === 'reviewer:claude')).toMatchObject({ model: 'claude-opus-5-5', effort: 'high' });
    expect(d.filter((x) => x.role === 'literature' || x.role === 'novelty').every((x) => x.provider === 'muse-email')).toBe(true);
  });

  it('quote stripping and reply acceptance rules', () => {
    expect(stripQuoted('{"a":1}\n\nOn Tue, Dec 1 at 9:00, Ray <r@x> wrote:\n> {"schema":true}')).toBe('{"a":1}');
    expect(stripQuoted('ok\n> quoted\nmore')).toBe('ok\nmore');
    const now = new Date().toISOString();
    expect(acceptReply({ id: '1', from: 'RAY-MUSE@muse.ai', subject: '', date: now, text: '', attachments: [], auth: 'unchecked' }, MUSE, now)).toBe(true);
    expect(acceptReply({ id: '1', from: MUSE, subject: '', date: '2020-01-01T00:00:00Z', text: '', attachments: [], auth: 'pass' }, MUSE, now)).toBe(false);
  });
});

describe('Antigravity provider policy gate', () => {
  it('refuses to run without an explicit risk acknowledgement', async () => {
    const p = new AntigravityCliProvider(() => undefined);
    await expect(p.execute({ system: 's', prompt: 'p' })).rejects.toMatchObject({ kind: 'POLICY' });
    expect((await p.discover_capabilities()).automation_policy.allowed).toBe(false);
  });
});

describe('user-chosen models per study', () => {
  it('changes slots only when not running and records the change', async () => {
    const { setup, defaultRouter, mockSlots } = await import('./testkit.ts');
    const { engine, store } = setup(defaultRouter);
    const id = engine.create({ title: 't', statement: 's' }, { slots: mockSlots() });
    const next = mockSlots().map((s) => (s.slot === 'solver:gpt' ? { ...s, effort: 'high' } : s));
    engine.updateSlots(id, next);
    expect(engine.config(id).slots.find((s) => s.slot === 'solver:gpt')?.effort).toBe('high');
    expect(store.all("SELECT * FROM events WHERE research_id = ? AND type = 'config.slots_changed'", id).length).toBe(1);
  });
});
