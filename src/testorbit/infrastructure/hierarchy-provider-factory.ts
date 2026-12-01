/**
 * Hierarchy provider factory (B1) — the ONE place that knows how to
 * build a live hierarchy provider for each platform.
 *
 * Android wraps a caller-supplied uiautomator dump; iOS talks to
 * WebDriverAgent directly (display size from WDA `/window/size`, see
 * `fetchWdaWindowSize`); Flutter reads a Patrol semantics dump file.
 * Web has no provider: the Playwright path does not exist yet, so the
 * factory fails loudly instead of returning an Android provider for a
 * web target. A platform whose source is missing also fails loudly
 * naming what is needed — callers must never silently fall back to
 * Android.
 *
 * Live checks pending: iOS/Flutter providers are proved against
 * fixture JSON only (no Mac, WDA, or Patrol on this VM) — the paths
 * are correct and unit-tested, and must be checked live on a device.
 */
import { TestOrbitError } from '../domain/errors.js';
import type { Platform } from '../domain/types.js';
import type { DisplaySize } from '../core/screen-identity.js';
import { AndroidHierarchyProvider } from './hierarchy-provider.js';
import type { HierarchyProvider } from './hierarchy-provider.js';
import { FlutterHierarchyProvider } from './flutter-tree-reader.js';
import { WebDriverAgentHierarchyProvider } from './ios-hierarchy-provider.js';

/** Per-platform source a caller supplies to build a live provider. */
export interface ProviderSource {
  /** Android: uiautomator XML dump + display-size lookup + optional screenshot capture. */
  android?: {
    dumpXml: () => Promise<string>;
    getDisplay: () => Promise<DisplaySize>;
    screenshot?: () => Promise<Buffer>;
  };
  /** iOS: WebDriverAgent base URL + display size (from `/window/size`). */
  ios?: { baseUrl: string; display: DisplaySize };
  /** Flutter: path to a Patrol semantics dump JSON file. */
  flutter?: { dumpFile: string };
}

/**
 * Build a live hierarchy provider for one platform.
 *
 * @param platform - Target platform.
 * @param source - The platform's source (see `ProviderSource`).
 * @returns The provider for the platform.
 * @throws TestOrbitError when the platform has no provider (web) or
 *   its source was not supplied.
 */
export function createHierarchyProvider(platform: Platform, source: ProviderSource): HierarchyProvider {
  if (platform === 'android') {
    if (source.android === undefined) {
      throw new TestOrbitError(
        'PROVIDER_NOT_CONFIGURED',
        'Cannot build an Android hierarchy provider: no dump source was supplied.',
        'Pass the connected target so the uiautomator dump can be read.',
        { platform },
      );
    }
    return new AndroidHierarchyProvider(source.android.dumpXml, source.android.getDisplay, source.android.screenshot);
  }
  if (platform === 'ios') {
    if (source.ios === undefined) {
      throw new TestOrbitError(
        'PROVIDER_NOT_CONFIGURED',
        'screen detection is not wired for platform "ios": no WebDriverAgent source (base URL + display size) was supplied.',
        'Pass a WebDriverAgent base URL (e.g. --wda-url http://127.0.0.1:8100) so the iOS tree can be read.',
        { platform },
      );
    }
    return new WebDriverAgentHierarchyProvider(source.ios.baseUrl, source.ios.display);
  }
  if (platform === 'flutter') {
    if (source.flutter === undefined) {
      throw new TestOrbitError(
        'PROVIDER_NOT_CONFIGURED',
        'screen detection is not wired for platform "flutter": no Patrol semantics dump file was supplied.',
        'Pass --patrol-dump <path> to a Patrol semantics dump JSON file (from the test-orbit_tree_dump_test.dart harness).',
        { platform },
      );
    }
    return new FlutterHierarchyProvider(source.flutter.dumpFile);
  }
  throw new TestOrbitError(
    'PLATFORM_NOT_SUPPORTED',
    'Platform "web" has no hierarchy provider: the Playwright path does not exist yet.',
    'Web is not supported by the test-orbit Runner yet; use android, ios, or flutter.',
    { platform },
  );
}
