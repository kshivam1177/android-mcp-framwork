import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadTestOrbitConfig, parseTestOrbitConfig } from './config.js';

describe('parseTestOrbitConfig (n1)', () => {
  it('accepts an empty config and a full config', () => {
    expect(parseTestOrbitConfig({})).toEqual({});
    expect(parseTestOrbitConfig({ defaultPlatform: 'ios', appId: 'com.shop.app' })).toEqual({
      defaultPlatform: 'ios',
      appId: 'com.shop.app',
    });
  });

  it('rejects an unknown platform, an unknown field, and an empty appId', () => {
    for (const bad of [{ defaultPlatform: 'windows' }, { surprise: true }, { appId: '' }]) {
      expect(() => parseTestOrbitConfig(bad)).toThrow(/Invalid test-orbit config/);
    }
    try {
      parseTestOrbitConfig({ defaultPlatform: 'windows' });
      expect.unreachable();
    } catch (error) {
      expect(error).toMatchObject({ code: 'INVALID_CONFIG' });
    }
  });
});

describe('loadTestOrbitConfig (n1)', () => {
  let projectRoot: string;

  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'test-orbit-config-'));
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it('returns null when no config file exists', () => {
    expect(loadTestOrbitConfig(projectRoot)).toBeNull();
  });

  it('loads a valid config file', () => {
    const dir = path.join(projectRoot, '.test-orbit');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ defaultPlatform: 'flutter' }), 'utf8');
    expect(loadTestOrbitConfig(projectRoot)).toEqual({ defaultPlatform: 'flutter' });
  });

  it('fails loudly on invalid JSON', () => {
    const dir = path.join(projectRoot, '.test-orbit');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'config.json'), '{ not json', 'utf8');
    expect(() => loadTestOrbitConfig(projectRoot)).toThrow(/Could not read test-orbit config/);
  });
});
