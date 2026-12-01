/**
 * Best-effort git reads (n3) — converter provenance only. Nothing
 * here ever throws: a missing git binary, a non-repo directory, or a
 * timeout all yield null, and the provenance simply omits the field.
 */
import { execFileSync } from 'node:child_process';

/**
 * Current HEAD sha of the repo at `projectRoot`.
 *
 * @param projectRoot - Directory to resolve the repo from.
 * @returns The 40-hex HEAD sha, or null when it cannot be read.
 */
export function gitHeadSha(projectRoot: string): string | null {
  try {
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: projectRoot,
      timeout: 5000,
      stdio: 'pipe',
      encoding: 'utf8',
    }).trim();
    return /^[0-9a-f]{40}$/.test(sha) ? sha : null;
  } catch {
    return null;
  }
}
