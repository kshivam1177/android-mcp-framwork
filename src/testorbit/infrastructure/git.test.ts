import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gitHeadSha } from './git.js';

describe('gitHeadSha (n3)', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-orbit-git-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('returns null outside a git repo', () => {
    expect(gitHeadSha(dir)).toBeNull();
  });

  it('returns the 40-hex HEAD sha inside a repo', () => {
    execFileSync('git', ['init', '-q'], { cwd: dir });
    fs.writeFileSync(path.join(dir, 'file.txt'), 'hello', 'utf8');
    execFileSync('git', ['add', '.'], { cwd: dir });
    execFileSync(
      'git',
      ['-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-qm', 'init'],
      { cwd: dir },
    );
    const sha = gitHeadSha(dir);
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    expect(sha).toBe(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim());
  });
});
