/**
 * `orbit convert` CLI tests — a fixture v1 recording converts via
 * the command and writes JSON + YAML.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runConvertCommand } from './convert.js';
import { toScreenId, toTestId } from '../../domain/types.js';
import { writeFixtureScreenTree } from '../../test-fixtures/variants.js';

/** Write the fixture recording with the given tap actions. */
function writeRecording(projectRoot: string, actions: Record<string, unknown>[]): void {
  const recordingsDir = path.join(projectRoot, '.test-orbit', 'android', 'recordings');
  fs.mkdirSync(recordingsDir, { recursive: true });
  fs.writeFileSync(
    path.join(recordingsDir, 'login-flow.json'),
    JSON.stringify({
      schemaVersion: 1,
      flowId: 'login-flow',
      deviceId: 'emulator-5554',
      startedAt: '2026-11-13T00:00:00.000Z',
      stoppedAt: '2026-11-13T00:01:00.000Z',
      durationMs: 1000,
      actions,
      screenshots: {},
    }),
    'utf8',
  );
}

/** One tap action for the fixture recording. */
function tapAction(id: string, resourceId: string, second: number): Record<string, unknown> {
  return {
    id,
    type: 'tap',
    timestamp: `2026-11-13T00:00:0${second}.000Z`,
    durationMs: 100,
    selector: { resourceId },
  };
}

describe('runConvertCommand', () => {
  let projectRoot: string;
  let output: string;

  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'test-orbit-cli-convert-'));
    output = '';
    writeFixtureScreenTree(projectRoot, 'android', toScreenId('login'));
    writeRecording(projectRoot, [tapAction('tap-1', 'com.shop.app:id/submit', 1)]);
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it('converts the recording and prints the output paths', async () => {
    const code = await runConvertCommand({
      projectRoot,
      platform: 'android',
      flowId: 'login-flow',
      testId: toTestId('login-flow'),
      appId: 'com.shop.app',
      write: (text) => {
        output += text;
      },
    });
    expect(code).toBe(0);
    expect(output).toContain('login-flow.yaml');
    expect(fs.existsSync(path.join(projectRoot, '.test-orbit', 'android', 'tests', 'login-flow.yaml'))).toBe(true);
  });

  it('emits the loading pair when loadingIndicators are passed (m6)', async () => {
    writeFixtureScreenTree(projectRoot, 'android', toScreenId('checkout'));
    writeRecording(projectRoot, [
      tapAction('tap-1', 'com.shop.app:id/submit', 1),
      tapAction('tap-2', 'com.shop.app:id/cod_option', 2),
    ]);
    const code = await runConvertCommand({
      projectRoot,
      platform: 'android',
      flowId: 'login-flow',
      testId: toTestId('login-flow'),
      appId: 'com.shop.app',
      loadingIndicators: { checkout: { text: 'Loading…' } },
      write: (text) => {
        output += text;
      },
    });
    expect(code).toBe(0);
    const yaml = fs.readFileSync(path.join(projectRoot, '.test-orbit', 'android', 'tests', 'login-flow.yaml'), 'utf8');
    expect(yaml).toContain('assertNotVisible');
    expect(yaml).toContain('Loading…');
  });
});
