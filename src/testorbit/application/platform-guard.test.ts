import { describe, expect, it } from 'vitest';
import { assertRunnablePlatform } from './platform-guard.js';

describe('assertRunnablePlatform (m5)', () => {
  it('allows android, ios, and flutter', () => {
    for (const platform of ['android', 'ios', 'flutter'] as const) {
      expect(() => assertRunnablePlatform(platform)).not.toThrow();
    }
  });

  it('rejects web with a clear Playwright error', () => {
    expect(() => assertRunnablePlatform('web')).toThrow(/Playwright path does not exist/);
    try {
      assertRunnablePlatform('web');
      expect.unreachable();
    } catch (error) {
      expect(error).toMatchObject({ code: 'PLATFORM_NOT_SUPPORTED' });
    }
  });
});
