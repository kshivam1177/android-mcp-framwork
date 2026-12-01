import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createHierarchyProvider } from './hierarchy-provider-factory.js';
import { AndroidHierarchyProvider } from './hierarchy-provider.js';
import { FlutterHierarchyProvider } from './flutter-tree-reader.js';
import { WebDriverAgentHierarchyProvider } from './ios-hierarchy-provider.js';
import { TestOrbitError } from '../domain/errors.js';

const XML = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example.app" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,2400]">
<node index="0" text="Pay now" resource-id="com.shop.app:id/pay_now" class="android.widget.Button" package="com.shop.app" content-desc="Pay now" checkable="false" checked="false" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[10,20][110,70]"></node>
</node>
</hierarchy>`;

/** Fixture Patrol semantics dump (same shape as flutter-tree-reader.test.ts). */
const PATROL_TREE = {
  type: 'Scaffold',
  rect: { left: 0, top: 0, right: 390, bottom: 844 },
  flags: { enabled: true },
  children: [
    {
      key: 'pay_now',
      label: 'Pay now',
      rect: { left: 20, top: 700, right: 370, bottom: 750 },
      flags: { button: true, enabled: true },
      children: [],
    },
  ],
};

/** Fixture WDA `/source?format=json` payload. */
const WDA_SOURCE = {
  value: {
    type: 'XCUIElementTypeApplication',
    name: 'ShopApp',
    enabled: true,
    visible: true,
    rect: { x: 0, y: 0, width: 390, height: 844 },
    children: [
      {
        type: 'XCUIElementTypeButton',
        name: 'pay_now',
        label: 'Pay now',
        enabled: true,
        visible: true,
        rect: { x: 20, y: 700, width: 350, height: 50 },
        children: [],
      },
    ],
  },
};

let root: string | undefined;

afterEach(async () => {
  if (root !== undefined) await rm(root, { recursive: true, force: true });
  root = undefined;
});

describe('createHierarchyProvider — builds', () => {
  it('builds the Android provider from a dump source', async () => {
    const provider = createHierarchyProvider('android', {
      android: {
        dumpXml: async () => XML,
        getDisplay: async () => ({ width: 1080, height: 2400 }),
      },
    });
    expect(provider).toBeInstanceOf(AndroidHierarchyProvider);
    const nodes = await provider.dumpHierarchy();
    expect(nodes).toHaveLength(2);
    expect(nodes[1]?.resourceId).toBe('com.shop.app:id/pay_now');
    expect(await provider.displaySize()).toEqual({ width: 1080, height: 2400 });
  });

  it('builds the iOS provider over WDA from a base URL + display', async () => {
    const provider = createHierarchyProvider('ios', {
      ios: {
        baseUrl: 'http://127.0.0.1:8100',
        display: { width: 390, height: 844 },
      },
    });
    expect(provider).toBeInstanceOf(WebDriverAgentHierarchyProvider);
    expect(await provider.displaySize()).toEqual({ width: 390, height: 844 });
    // The factory-built provider talks to live WDA; the same class with
    // an injected fetch proves the dump path against fixture JSON.
    const stubbed = new WebDriverAgentHierarchyProvider(
      'http://127.0.0.1:8100',
      { width: 390, height: 844 },
      async () => WDA_SOURCE,
    );
    const nodes = await stubbed.dumpHierarchy();
    expect(nodes.find((node) => node.resourceId === 'pay_now')?.clickable).toBe(true);
  });

  it('builds the Flutter provider from a Patrol dump file', async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'amf-factory-'));
    const dumpFile = path.join(root, 'tree.json');
    await writeFile(dumpFile, JSON.stringify(PATROL_TREE), 'utf8');
    const provider = createHierarchyProvider('flutter', { flutter: { dumpFile } });
    expect(provider).toBeInstanceOf(FlutterHierarchyProvider);
    const nodes = await provider.dumpHierarchy();
    expect(nodes.find((node) => node.resourceId === 'pay_now')?.clickable).toBe(true);
    expect(await provider.displaySize()).toEqual({ width: 390, height: 844 });
  });
});

describe('createHierarchyProvider — loud failures', () => {
  it('fails loudly when the Android dump source is missing', () => {
    expect(() => createHierarchyProvider('android', {})).toThrow(TestOrbitError);
    expect(() => createHierarchyProvider('android', {})).toThrow(/no dump source/);
  });

  it('fails loudly when the iOS source is missing, naming what is needed', () => {
    expect(() => createHierarchyProvider('ios', {})).toThrow(TestOrbitError);
    expect(() => createHierarchyProvider('ios', {})).toThrow(/not wired for platform "ios"/);
    expect(() => createHierarchyProvider('ios', {})).toThrow(/WebDriverAgent/);
  });

  it('fails loudly when the Flutter dump file is missing, naming what is needed', () => {
    expect(() => createHierarchyProvider('flutter', {})).toThrow(TestOrbitError);
    expect(() => createHierarchyProvider('flutter', {})).toThrow(/not wired for platform "flutter"/);
    expect(() => createHierarchyProvider('flutter', {})).toThrow(/Patrol/);
  });

  it('fails loudly for web instead of degrading to Android', () => {
    expect(() => createHierarchyProvider('web', {})).toThrow(TestOrbitError);
    expect(() => createHierarchyProvider('web', {})).toThrow(/has no hierarchy provider/);
  });
});
