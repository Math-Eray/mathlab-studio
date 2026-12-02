/**
 * Reproducibility check of an exported research package (Directive §13 layer 8, §17): every file listed in
 * manifest.sha256 must exist with that hash, no unlisted file may be present, and the evidence ledger's root hash must
 * match its content. Hashes show the package was not altered after export; they do not show its mathematics is right.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../util/core.ts';
import { verifyLedger, type EvidenceLedger } from './evidence.ts';

export function verifyPackage(dir: string): { ok: boolean; checked: number; problems: string[] } {
  const problems: string[] = [];
  const listPath = join(dir, 'manifest.sha256');
  if (!existsSync(listPath)) return { ok: false, checked: 0, problems: ['manifest.sha256 is missing'] };
  const listed = new Map(readFileSync(listPath, 'utf8').split('\n').filter(Boolean).map((l) => { const [h, ...f] = l.split('  '); return [f.join('  '), h!] as const; }));
  for (const [file, hash] of listed) {
    const p = join(dir, file);
    if (!existsSync(p)) problems.push(`missing: ${file}`);
    else if (sha256(readFileSync(p)) !== hash) problems.push(`changed: ${file}`);
  }
  const present = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => join(d.parentPath ?? (d as { path: string }).path, d.name).slice(dir.length + 1));
  for (const f of present) if (!listed.has(f) && f !== 'manifest.sha256' && f !== 'manifest.json') problems.push(`unlisted: ${f}`);
  if (listed.has('evidence-ledger.json') && existsSync(join(dir, 'evidence-ledger.json'))) {
    for (const p of verifyLedger(JSON.parse(readFileSync(join(dir, 'evidence-ledger.json'), 'utf8')) as EvidenceLedger)) problems.push(`evidence ledger: ${p}`);
  } else problems.push('evidence-ledger.json is missing (package exported before MathLab 2.0 Phase 4a?)');
  return { ok: problems.length === 0, checked: listed.size, problems };
}
