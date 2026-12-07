/**
 * Email transports for the Muse bridge.
 *  - GmailTransport: SMTP (smtp.gmail.com:465) + IMAP (imap.gmail.com:993) with a Google app password
 *    the user stores in the Keychain themselves (secret name `email_app_password`). Replies are
 *    checked for DKIM/SPF pass on the sender's domain.
 *  - MailAppTransport (macOS): drives Mail.app through AppleScript with argv-passed values (no
 *    string interpolation into the script), using accounts already configured in Mail. Mail.app
 *    does not expose authentication results, so the reply is labelled `auth: "unchecked"`.
 */
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { readSecret, runProcess } from '../util/system.ts';

export interface OutgoingMail { from: string; to: string; subject: string; text: string; attachments?: Array<{ filename: string; content: string }> }
export interface IncomingMail { id: string; from: string; subject: string; date: string; text: string; attachments: Array<{ filename: string; content: string }>; auth: 'pass' | 'fail' | 'unchecked' }

export interface MailTransport {
  readonly kind: 'gmail' | 'mail-app' | 'test';
  send(m: OutgoingMail): Promise<{ messageId: string }>;
  /** Messages whose subject contains `token`, newest first. */
  search(token: string, opts: { from: string; sinceDays?: number }): Promise<IncomingMail[]>;
  check(): Promise<{ ok: boolean; detail: string }>;
}

const TEXT_ATTACHMENT = /\.(json|bib|md|txt|tex)$/i;

export class GmailTransport implements MailTransport {
  readonly kind = 'gmail' as const;
  constructor(private readonly user: string) {}
  private async pass(): Promise<string> {
    const p = await readSecret('email_app_password');
    if (!p) throw new Error('No email app password in the Keychain (Settings → Muse email).');
    return p;
  }
  async send(m: OutgoingMail): Promise<{ messageId: string }> {
    const t = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: this.user, pass: await this.pass() } });
    const info = await t.sendMail({ from: m.from, to: m.to, subject: m.subject, text: m.text, attachments: m.attachments?.map((a) => ({ filename: a.filename, content: a.content })) });
    return { messageId: String(info.messageId) };
  }
  private async client(): Promise<ImapFlow> {
    const c = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: this.user, pass: await this.pass() }, logger: false });
    // ImapFlow extends EventEmitter and emits async 'error' events on socket/auth drops;
    // without a listener Node.js crashes the whole server process.
    c.on('error', () => undefined);
    try {
      await c.connect();
      return c;
    } catch (e) {
      try { c.close(); } catch { /* ignore */ }
      throw e;
    }
  }
  async search(token: string, opts: { from: string; sinceDays?: number }): Promise<IncomingMail[]> {
    const c = await this.client();
    const out: IncomingMail[] = [];
    try {
      const lock = await c.getMailboxLock('INBOX');
      try {
        const since = new Date(Date.now() - (opts.sinceDays ?? 14) * 86_400_000);
        const uids = (await c.search({ subject: token, from: opts.from, since }, { uid: true })) || [];
        for await (const msg of c.fetch(uids.slice(-10), { source: true, uid: true }, { uid: true })) {
          const parsed = await simpleParser(msg.source as Buffer);
          const authRes = [parsed.headers.get('authentication-results')].flat().map(String).join(' ').toLowerCase();
          const domain = opts.from.split('@')[1]?.toLowerCase() ?? '';
          const auth = authRes && (new RegExp(`dkim=pass[^;]*header\\.(d|i)=@?${domain.replace('.', '\\.')}`).test(authRes) || new RegExp(`spf=pass[^;]*${domain.replace('.', '\\.')}`).test(authRes)) ? 'pass' : 'fail';
          out.push({
            id: String(msg.uid), from: parsed.from?.value?.[0]?.address ?? '', subject: parsed.subject ?? '', date: (parsed.date ?? new Date()).toISOString(), text: parsed.text ?? '',
            attachments: (parsed.attachments ?? []).filter((a) => TEXT_ATTACHMENT.test(a.filename ?? '') && a.size < 2_000_000).map((a) => ({ filename: a.filename!, content: a.content.toString('utf8') })),
            auth,
          });
        }
      } finally { lock.release(); }
    } finally { await c.logout().catch(() => undefined); }
    return out.reverse();
  }
  async check() {
    try { const c = await this.client(); await c.logout(); return { ok: true, detail: `IMAP/SMTP login OK for ${this.user}` }; }
    catch (e) { return { ok: false, detail: (e as Error).message }; }
  }
}

const SEND_SCRIPT = `on run argv
  set {fromAddr, toAddr, subj, body} to argv
  tell application "Mail"
    set m to make new outgoing message with properties {subject:subj, content:body, visible:false}
    tell m to make new to recipient at end of to recipients with properties {address:toAddr}
    if fromAddr is not "" then set sender of m to fromAddr
    send m
  end tell
  return "sent"
end run`;
const SEARCH_SCRIPT = `on run argv
  set {tok, fromAddr} to argv
  set out to ""
  tell application "Mail"
    set hits to (messages of inbox whose subject contains tok)
    repeat with msg in hits
      if (sender of msg) contains fromAddr then
        set out to out & (id of msg as string) & (ASCII character 30) & (sender of msg) & (ASCII character 30) & (subject of msg) & (ASCII character 30) & ((date received of msg) as «class isot» as string) & (ASCII character 30) & (content of msg) & (ASCII character 29)
      end if
    end repeat
  end tell
  return out
end run`;

export class MailAppTransport implements MailTransport {
  readonly kind = 'mail-app' as const;
  async send(m: OutgoingMail): Promise<{ messageId: string }> {
    const r = await runProcess('/usr/bin/osascript', ['-e', SEND_SCRIPT, m.from, m.to, m.subject, m.text], { timeoutMs: 60_000 });
    if (r.code !== 0) throw new Error(`Mail.app send failed: ${r.stderr.trim()}`);
    return { messageId: `mail-app-${Date.now()}` };
  }
  async search(token: string, opts: { from: string }): Promise<IncomingMail[]> {
    const r = await runProcess('/usr/bin/osascript', ['-e', SEARCH_SCRIPT, token, opts.from], { timeoutMs: 60_000 });
    if (r.code !== 0) throw new Error(`Mail.app search failed: ${r.stderr.trim()}`);
    return r.stdout.split('\u001d').filter((x) => x.trim()).map((rec) => {
      const [id, from, subject, date, text] = rec.split('\u001e');
      return { id: id!.trim(), from: from ?? '', subject: subject ?? '', date: date ?? '', text: text ?? '', attachments: [], auth: 'unchecked' as const };
    }).reverse();
  }
  async check() {
    const r = await runProcess('/usr/bin/osascript', ['-e', 'tell application "Mail" to get name of every account'], { timeoutMs: 30_000 });
    return r.code === 0 ? { ok: true, detail: `Mail.app accounts: ${r.stdout.trim()}` } : { ok: false, detail: r.stderr.trim() || 'Mail.app not accessible (grant Automation permission)' };
  }
}
