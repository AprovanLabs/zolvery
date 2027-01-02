// The commit a build is made from.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (file: string) => {
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    return '';
  }
};
const isCommit = (s: string | undefined): s is string => !!s && /^[0-9a-f]{40}$/.test(s);

/** Reads the files of `.git` directly. The image build has no git and only these files. */
function fromFiles(git: string): string | undefined {
  const head = read(join(git, 'HEAD'));
  if (isCommit(head)) return head;
  const ref = /^ref: (refs\/[\w./-]+)$/.exec(head)?.[1];
  if (!ref || ref.includes('..')) return undefined;
  const loose = read(join(git, ref));
  if (isCommit(loose)) return loose;
  for (const line of read(join(git, 'packed-refs')).split('\n')) {
    const [commit, name] = line.split(' ');
    if (name === ref && isCommit(commit)) return commit;
  }
  return undefined;
}

/** Asks git, for worktrees and other layouts. */
function fromGit(root: string): string | undefined {
  try {
    const out = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return isCommit(out) ? out : undefined;
  } catch {
    return undefined;
  }
}

/** The first 12 characters of the commit checked out at `root`, or null when unknown. */
export function commitAt(root: string): string | null {
  const git = join(root, '.git');
  // Outside a checkout git would answer for an enclosing repository.
  if (!existsSync(git)) return null;
  return (fromFiles(git) ?? fromGit(root))?.slice(0, 12) ?? null;
}
