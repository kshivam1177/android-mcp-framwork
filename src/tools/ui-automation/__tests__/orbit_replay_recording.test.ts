import { describe, expect, it } from 'vitest';
import { findSelectorNode, requireActionSelector, stableSelectorOfRecorded } from '../orbit_replay_recording.js';
import { TestOrbitError } from '../../../testorbit/domain/errors.js';
import type { TestOrbitRecordedAction } from '../../../testorbit/domain/recording-schemas.js';

const XML = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example.app" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,2400]">
<node index="0" text="Pay now" resource-id="com.shop.app:id/pay_now" class="android.widget.Button" package="com.shop.app" content-desc="Pay now" checkable="false" checked="false" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[10,20][110,70]"></node>
<node index="1" text="Pay now" resource-id="com.shop.app:id/pay_later" class="android.widget.Button" package="com.shop.app" content-desc="Pay later" checkable="false" checked="false" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[10,90][110,140]"></node>
</node>
</hierarchy>`;

/** Fake backend returning one canned hierarchy XML dump. */
function xmlBackend(xml: string): { dumpHierarchy: (targetId: string) => Promise<string> } {
  return { dumpHierarchy: async () => xml };
}

describe('stableSelectorOfRecorded', () => {
  it('drops text and keeps only stable fields', () => {
    expect(
      stableSelectorOfRecorded({ resourceId: 'com.shop.app:id/pay_now', text: 'Pay now', contentDesc: 'Pay now' }),
    ).toEqual({ resourceId: 'com.shop.app:id/pay_now', contentDesc: 'Pay now' });
  });

  it('yields an empty selector when only text is present', () => {
    expect(stableSelectorOfRecorded({ text: 'Pay now' })).toEqual({});
  });
});

describe('requireActionSelector', () => {
  it('fails loudly for a tap with no selector instead of falling back to coordinates', () => {
    const action = {
      id: 'a1',
      type: 'tap',
      timestamp: '2026-01-01T00:00:00.000Z',
      durationMs: 1,
      coordinates: { x: 50, y: 50 },
      normalizedCoordinates: { x: 0.05, y: 0.02 },
    } as TestOrbitRecordedAction;
    expect(() => requireActionSelector(action)).toThrow(TestOrbitError);
    expect(() => requireActionSelector(action)).toThrow(/no selector/);
  });

  it('returns the selector when one is present', () => {
    const action = {
      id: 'a1',
      type: 'tap',
      timestamp: '2026-01-01T00:00:00.000Z',
      durationMs: 1,
      selector: { resourceId: 'com.shop.app:id/pay_now' },
    } as TestOrbitRecordedAction;
    expect(requireActionSelector(action)).toEqual({ resourceId: 'com.shop.app:id/pay_now' });
  });
});

describe('findSelectorNode', () => {
  it('matches on stable fields and ignores text', async () => {
    const backend = xmlBackend(XML) as unknown as Parameters<typeof findSelectorNode>[0];
    const node = await findSelectorNode(backend, 'device-1', { text: 'Pay now', resourceId: 'com.shop.app:id/pay_now' });
    expect(node.resourceId).toBe('com.shop.app:id/pay_now');
  });

  it('refuses a selector with no stable fields', async () => {
    const backend = xmlBackend(XML) as unknown as Parameters<typeof findSelectorNode>[0];
    await expect(findSelectorNode(backend, 'device-1', { text: 'Pay now' })).rejects.toMatchObject({
      code: 'SELECTOR_REQUIRED',
    });
  });

  it('refuses an ambiguous selector naming both matches', async () => {
    const backend = xmlBackend(XML) as unknown as Parameters<typeof findSelectorNode>[0];
    await expect(
      findSelectorNode(backend, 'device-1', { className: 'android.widget.Button' }),
    ).rejects.toMatchObject({ code: 'SELECTOR_AMBIGUOUS' });
  });

  it('refuses a selector that matches nothing', async () => {
    const backend = xmlBackend(XML) as unknown as Parameters<typeof findSelectorNode>[0];
    await expect(
      findSelectorNode(backend, 'device-1', { resourceId: 'com.shop.app:id/nope' }),
    ).rejects.toMatchObject({ code: 'SELECTOR_AMBIGUOUS' });
  });
});
