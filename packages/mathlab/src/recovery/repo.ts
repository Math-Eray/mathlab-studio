/**
 * Read-only repository cache for research recovery. A separate clone from the GitHub-sync working clone, so reading a
 * repository never touches the branch MathLab writes to. Authentication is whatever `gh`/`git` already have.
 * Repository content is untrusted research data: it is parsed, hashed and quoted, never executed here.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { commonBinDirs, mathlabHome, resolveBinary, runProcess } from '../util/system.ts';

export interface RepoRef { repo: string; branch?: string; remoteUrl?: string }
export interface RepoSnapshot { repo: string; branch: string; dir: string; commit: string; commitDate: string; offline: boolean; remoteUrl: string }

export const repoCacheDir = (repo: string): string => join(mathlabHome(), 'github-cache', repo.replace(/[^A-Za-z0-9_.-]+/g, '-'));
const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
export const git = (cwd: string, args: string[], timeoutMs = 300_000) => runProcess('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd, timeoutMs, env });

/** Clone or fetch `repo`, then check out `branch` (default: the remote's default branch) detached. Offline → last copy. */
export async function syncRepo(ref: RepoRef, dir = repoCacheDir(ref.repo)): Promise<RepoSnapshot> {
  const remoteUrl = ref.remoteUrl ?? `https://github.com/${ref.repo}.git`;
  let offline = false;
  if (!existsSync(join(dir, '.git'))) {
    mkdirSync(dirname(dir), { recursive: true });
    const r = await runProcess('git', ['-c', 'core.hooksPath=/dev/null', 'clone', '-q', '--no-checkout', remoteUrl, dir], { timeoutMs: 900_000, env });
    if (r.code !== 0) throw new Error(`could not clone ${ref.repo}: ${r.stderr.trim().slice(-300)}`);
  } else {
    const f = await git(dir, ['fetch', '-q', '--prune', 'origin']);
    if (f.code !== 0) offline = true;
  }
  let branch = ref.branch;
  if (!branch) branch = (await git(dir, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])).stdout.trim().replace(/^origin\//, '') || 'main';
  const co = await git(dir, ['checkout', '-q', '-f', '--detach', `origin/${branch}`]);
  if (co.code !== 0) throw new Error(`branch ${branch} not found in ${ref.repo}`);
  const commit = (await git(dir, ['rev-parse', 'HEAD'])).stdout.trim();
  const commitDate = (await git(dir, ['log', '-1', '--format=%cI'])).stdout.trim();
  return { repo: ref.repo, branch, dir, commit, commitDate, offline, remoteUrl };
}

export async function remoteBranches(dir: string): Promise<string[]> {
  const r = await git(dir, ['branch', '-r', '--format=%(refname:short)']);
  return r.stdout.split('\n').map((s) => s.trim().replace(/^origin\//, '')).filter((b) => b && b !== 'origin' && b !== 'HEAD');
}

/** Last commit date touching any of `paths` (repository-relative). */
export async function lastTouched(dir: string, paths: string[]): Promise<string | null> {
  if (!paths.length) return null;
  const r = await git(dir, ['log', '-1', '--format=%cI', '--', ...paths.slice(0, 200)]);
  return r.stdout.trim() || null;
}

/** Repositories the signed-in gh user can read (owner, collaborator, organisation member). */
export async function authorizedRepos(): Promise<Array<{ repo: string; private: boolean; defaultBranch: string; pushedAt: string; description: string | null }>> {
  const gh = await resolveBinary(['gh'], commonBinDirs().map((d) => join(d, 'gh')));
  if (!gh) throw new Error('GitHub CLI (gh) not installed — install it and run `gh auth login`.');
  const r = await runProcess(gh, ['api', '--paginate', 'user/repos?per_page=100&affiliation=owner,collaborator,organization_member&sort=pushed', '--jq', '.[] | {repo: .full_name, private: .private, defaultBranch: .default_branch, pushedAt: .pushed_at, description: .description}'], { timeoutMs: 60_000 });
  if (r.code !== 0) throw new Error(`gh: ${r.stderr.trim().slice(0, 200) || 'not signed in — run `gh auth login`'}`);
  return r.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
