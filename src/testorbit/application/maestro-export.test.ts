/**
 * Maestro export tests (C2) — selector mapping, the assertion
 * emission rule in YAML form, and flow building.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildMaestroCommands, buildMaestroFlow, maestroSelectorFor, parseLoadingIndicators, variantAssertionCommands } from './maestro-export.js';
import type { SelectorResolver } from './maestro-export.js';
import { parseTestCase } from '../domain/testcase-schemas.js';
import type { TestCase } from '../domain/testcase-schemas.js';
import { toElementId, toScreenId } from '../domain/types.js';
import { VariantStore } from '../infrastructure/variant-store.js';
import type { ScreenData } from '../infrastructure/variant-store.js';
import { writeFixtureScreenTree } from '../test-fixtures/variants.js';

describe('maestroSelectorFor', () => {
  it('prefers resourceId, then contentDesc, and fails loudly otherwise', () => {
    expect(maestroSelectorFor({ resourceId: 'com.shop.app:id/pay' }, toElementId('checkout.pay'))).toEqual({
      id: 'com.shop.app:id/pay',
    });
    expect(maestroSelectorFor({ contentDesc: 'Back' }, toElementId('checkout.back'))).toEqual({ text: 'Back' });
    expect(() => maestroSelectorFor({ className: 'android.widget.Button' }, toElementId('checkout.pay'))).toThrow(
      /cannot be mapped to a Maestro selector/,
    );
  });
});

describe('variantAssertionCommands', () => {
  let projectRoot: string;

  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'test-orbit-export-'));
    writeFixtureScreenTree(projectRoot, 'android', toScreenId('login'));
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it('asserts the unique required element of the variant', () => {
    const screens = new VariantStore(projectRoot, 'android').loadAllScreens();
    const commands = variantAssertionCommands(screens, 'login', 'login.password');
    expect(commands).toEqual([{ assertVisible: { id: 'com.shop.app:id/username' } }]);
  });

  it('fails loudly for an unlearned variant', () => {
    const screens = new VariantStore(projectRoot, 'android').loadAllScreens();
    expect(() => variantAssertionCommands(screens, 'login', 'login.nope')).toThrow(/no such variant/);
  });
});

/** Temp project with the login screen learned and a one-step login test case. */
function buildLoginFlowFixture(): {
  projectRoot: string;
  testCase: TestCase;
  screens: readonly ScreenData[];
  resolveSelector: SelectorResolver;
} {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'test-orbit-export-'));
  writeFixtureScreenTree(projectRoot, 'android', toScreenId('login'));
  const store = new VariantStore(projectRoot, 'android');
  const screens = store.loadAllScreens();
  const testCase = parseTestCase(
    {
      schemaVersion: 2,
      id: 'login-flow',
      goal: 'Log in',
      setup: { clearAppData: true, launchApp: true, disableAnimations: true },
      teardown: { clearAppData: true },
      provenance: { model: 'unknown', promptHash: 'unknown' },
      steps: [
        {
          index: 1,
          screen: 'login',
          variant: 'login.password',
          action: 'tap',
          elementId: 'login.submit',
          timeoutMs: 3000,
          assert: { kind: 'variant-present', variant: 'login.password' },
        },
      ],
    },
    'login-flow.json',
  );
  const resolveSelector = (elementId: ReturnType<typeof toElementId>) => {
    const element = screens.flatMap((screen) => screen.baseElements).find((item) => item.id === elementId);
    if (element === undefined) throw new Error('missing element');
    return element.selector;
  };
  return { projectRoot, testCase, screens, resolveSelector };
}

describe('buildMaestroFlow', () => {
  it('builds a validated flow with setup and teardown', () => {
    const { projectRoot, testCase, screens, resolveSelector } = buildLoginFlowFixture();
    try {
      const flow = buildMaestroFlow(testCase, screens, resolveSelector, { appId: 'com.shop.app' });
      expect(flow.config.appId).toBe('com.shop.app');
      expect(flow.config.onFlowComplete).toEqual([{ clearState: null }]);
      expect(flow.commands[0]).toEqual({ launchApp: { clearState: true, appId: 'com.shop.app' } });
      expect(flow.commands).toContainEqual({ tapOn: { id: 'com.shop.app:id/submit' } });
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('asserts the first step variant right after launchApp, then scrolls to find before tapping (m1, M3)', () => {
    const { projectRoot, testCase, screens, resolveSelector } = buildLoginFlowFixture();
    try {
      const commands = buildMaestroCommands(testCase, screens, resolveSelector, { appId: 'com.shop.app' });
      // launchApp, then the first step's own-variant assert (m1), then
      // bounded scroll-to-find, then the tap, then the step assert.
      expect(commands[0]).toEqual({ launchApp: { clearState: true, appId: 'com.shop.app' } });
      expect(commands[1]).toEqual({ assertVisible: { id: 'com.shop.app:id/username' } });
      expect(commands[2]).toEqual({
        scrollUntilVisible: { element: { id: 'com.shop.app:id/submit' }, direction: 'DOWN', maxScrolls: 8 },
      });
      expect(commands[3]).toEqual({ tapOn: { id: 'com.shop.app:id/submit' } });
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});

describe('parseLoadingIndicators (m6)', () => {
  it('parses a valid map, branding element ids', () => {
    expect(
      parseLoadingIndicators({
        checkout: { elementId: 'checkout.spinner' },
        login: { text: 'Loading…' },
      }),
    ).toEqual({
      checkout: { elementId: 'checkout.spinner' },
      login: { text: 'Loading…' },
    });
  });

  it('rejects a non-object, a non-object entry, and a non-string elementId', () => {
    for (const bad of [[], 'checkout', { checkout: 'spinner' }, { checkout: { elementId: 42 } }, { checkout: { extra: 1 } }]) {
      expect(() => parseLoadingIndicators(bad)).toThrow(/Invalid loading indicators/);
    }
    try {
      parseLoadingIndicators({ checkout: 'spinner' });
      expect.unreachable();
    } catch (error) {
      expect(error).toMatchObject({ code: 'INVALID_LOADING_INDICATORS' });
    }
  });
});
