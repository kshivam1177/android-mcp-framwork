/**
 * Platform guard shared by convert, copy, and run (m5): `web` has no
 * Playwright path yet, so all three reject it loudly instead of
 * writing files or starting a runner that cannot work.
 */
import { TestOrbitError } from '../domain/errors.js';
import type { Platform } from '../domain/types.js';

/**
 * Reject `web` until the Playwright path exists.
 *
 * @param platform - Requested platform.
 * @throws TestOrbitError (`PLATFORM_NOT_SUPPORTED`) for `web`.
 */
export function assertRunnablePlatform(platform: Platform): void {
  if (platform !== 'web') return;
  throw new TestOrbitError(
    'PLATFORM_NOT_SUPPORTED',
    'platform "web" is not supported yet: the Playwright path does not exist.',
    'Convert, copy, and run support android, ios, and flutter only. Web support needs the Playwright path first.',
    { platform },
  );
}
