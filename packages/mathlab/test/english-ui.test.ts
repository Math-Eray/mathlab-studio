/** The interface is English-only: no CJK text in the web UI sources or in messages the engine shows to the user. */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const CJK = /[　-〿一-鿿＀-￯]/;
const ROOT = join(import.meta.dirname, '..', '..');
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : /\.(tsx?|css|html|swift)$/.test(n) ? [p] : []; });
// These modules READ the user's existing research repository and email replies, which may be written in Chinese;
// their patterns recognise that input and never display it.
const INPUT_PARSERS = ['github/github.ts', 'recovery/discover.ts', 'recovery/recover.ts', 'providers/muse-email.ts'];

describe('English-only interface', () => {
  it('web UI sources contain no Chinese text', () => {
    const hits = files(join(ROOT, 'mathlab-web', 'src')).filter((f) => CJK.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
  it('engine and macOS app contain no Chinese text outside the input parsers', () => {
    const src = [...files(join(ROOT, 'mathlab', 'src')), ...files(join(ROOT, 'mathlab', 'macos'))];
    const hits = src.filter((f) => !INPUT_PARSERS.some((p) => f.endsWith(p)) && CJK.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
  it('the input parsers use Chinese only inside regular expressions', () => {
    for (const p of INPUT_PARSERS) {
      const lines = readFileSync(join(ROOT, 'mathlab', 'src', p), 'utf8').split('\n').filter((l) => CJK.test(l));
      for (const l of lines) expect(l.replace(/\/(?:\\.|[^/\n])+\/[a-z]*/g, '')).not.toMatch(CJK);
    }
  });
});
