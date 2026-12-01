/**
 * Skill Library (spec §17). Built-in skills live in packages/mathlab/skills/<slug>/; user-installed
 * skills in ~/.mathlab/skills/<slug>/. A skill is procedural guidance text plus metadata. It NEVER
 * grants permissions: `permissions` in a user skill is ignored and reported, and tool use stays
 * decided by the orchestrator.
 */
import { existsSync, readdirSync, readFileSync, mkdirSync, cpSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mathlabHome } from './util/system.ts';

export interface Skill { slug: string; name: string; domains: string[]; body: string; source: 'builtin' | 'user'; ignoredPermissions: string[]; toolRequirements: string[] }

const BUILTIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'skills');
const userDir = () => join(mathlabHome(), 'skills');

function parse(dir: string, source: Skill['source']): Skill | null {
  const md = join(dir, 'SKILL.md');
  if (!existsSync(md)) return null;
  const text = readFileSync(md, 'utf8');
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  const field = (k: string) => fm ? new RegExp(`^${k}:\\s*(.*)$`, 'm').exec(fm[1]!)?.[1]?.trim() : undefined;
  const list = (k: string) => (field(k) ?? '').replace(/^\[|\]$/g, '').split(',').map((x) => x.trim()).filter(Boolean);
  return { slug: field('slug') ?? basename(dir), name: field('name') ?? basename(dir), domains: list('applicable_domains'), toolRequirements: list('tool_requirements'), body: fm ? text.slice(fm[0].length) : text, source, ignoredPermissions: source === 'user' ? list('permissions') : [] };
}

export function listSkills(): Skill[] {
  const out: Skill[] = [];
  for (const [root, src] of [[BUILTIN, 'builtin'], [userDir(), 'user']] as const) {
    if (!existsSync(root)) continue;
    for (const d of readdirSync(root, { withFileTypes: true })) if (d.isDirectory()) { const s = parse(join(root, d.name), src); if (s) out.push(s); }
  }
  return out;
}

/** Match by planner suggestions (names) and by domain keywords in the statement/plan. */
export function matchSkills(text: string, suggested: string[] = [], limit = 4): Skill[] {
  const t = text.toLowerCase(); const sug = suggested.map((s) => s.toLowerCase());
  return listSkills()
    .map((s) => ({ s, score: (sug.some((x) => x.includes(s.name.toLowerCase()) || s.name.toLowerCase().includes(x) || x.includes(s.slug)) ? 10 : 0) + s.domains.filter((d) => t.includes(d.toLowerCase())).length }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.s);
}

/** Install a skill folder into the user library. Permissions declared by the skill are not granted. */
export function installSkill(fromDir: string): Skill {
  const s = parse(fromDir, 'user');
  if (!s) throw new Error('not a skill folder (missing SKILL.md)');
  const dest = join(userDir(), s.slug.replace(/[^a-z0-9-]/gi, '-'));
  mkdirSync(userDir(), { recursive: true });
  cpSync(fromDir, dest, { recursive: true, errorOnExist: false });
  return parse(dest, 'user')!;
}
