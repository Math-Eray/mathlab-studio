// Diagnose: list messages mentioning the token (any sender), with sender, subject and auth results.
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { readSecret } from '../src/util/system.ts';
import { loadSettings } from '../src/providers/registry.ts';
const me = loadSettings().museEmail?.userAddress ?? '';
const token = process.argv[2] ?? '2cfe6f17e5b1';
const c = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: me, pass: (await readSecret('email_app_password'))! }, logger: false });
await c.connect();
for (const box of ['INBOX', '[Gmail]/All Mail']) {
  const lock = await c.getMailboxLock(box);
  try {
    const bySubject = (await c.search({ subject: token }, { uid: true })) || [];
    const byMuse = (await c.search({ from: 'muse.ai', since: new Date(Date.now() - 86_400_000) }, { uid: true })) || [];
    const uids = [...new Set([...bySubject, ...byMuse])].slice(-8);
    console.log(`\n== ${box}: subject-token hits ${bySubject.length}, from muse.ai (24h) ${byMuse.length}`);
    for await (const m of c.fetch(uids, { source: true, uid: true }, { uid: true })) {
      const p = await simpleParser(m.source as Buffer);
      const auth = [p.headers.get('authentication-results')].flat().map(String).join(' ');
      console.log(`- uid ${m.uid} | from: ${p.from?.text} | subject: ${p.subject} | date: ${p.date?.toISOString()}`);
      console.log(`  auth: ${auth.replace(/\s+/g, ' ').slice(0, 300)}`);
      console.log(`  attachments: ${(p.attachments ?? []).map((a) => a.filename).join(', ') || 'none'} | body starts: ${(p.text ?? '').replace(/\s+/g, ' ').slice(0, 160)}`);
    }
  } finally { lock.release(); }
}
await c.logout();
