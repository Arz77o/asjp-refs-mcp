import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = dirname(fileURLToPath(new URL('../package.json', import.meta.url)));

function readPackageVersion() {
  try {
    const pkg = JSON.parse(readFileSync(join(ROOT_DIR, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function readGitCommitFromRepo() {
  const gitDir = join(ROOT_DIR, '.git');
  const headPath = join(gitDir, 'HEAD');
  if (!existsSync(headPath)) return null;
  try {
    const head = readFileSync(headPath, 'utf8').trim();
    if (!head) return null;
    if (!head.startsWith('ref:')) {
      return /^[0-9a-f]{7,40}$/i.test(head) ? head : null;
    }
    const ref = head.slice(4).trim();
    const refPath = join(gitDir, ref);
    if (existsSync(refPath)) {
      const sha = readFileSync(refPath, 'utf8').trim();
      if (/^[0-9a-f]{7,40}$/i.test(sha)) return sha;
    }
    const packedPath = join(gitDir, 'packed-refs');
    if (existsSync(packedPath)) {
      for (const line of readFileSync(packedPath, 'utf8').split(/\r?\n/)) {
        if (!line || line.startsWith('#') || line.startsWith('^')) continue;
        const [sha, name] = line.trim().split(/\s+/);
        if (name === ref && /^[0-9a-f]{7,40}$/i.test(sha)) return sha;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function getBuildInfo() {
  const version = readPackageVersion();
  const git_commit =
    process.env.RENDER_GIT_COMMIT ||
    process.env.GIT_COMMIT ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.SOURCE_VERSION ||
    readGitCommitFromRepo() ||
    null;
  const shortCommit = git_commit ? String(git_commit).trim().slice(0, 7) : null;
  const build_id = process.env.BUILD_ID || (shortCommit ? `${version}+${shortCommit}` : version);
  return {
    version,
    git_commit,
    build_id,
    started_at: new Date().toISOString(),
  };
}

export const BUILD_INFO = getBuildInfo();
