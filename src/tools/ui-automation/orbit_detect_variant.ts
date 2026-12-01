import path from 'node:path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { DetectVariantUseCase, serialiseDetectionResult } from '../../testorbit/application/detect-variant.js';
import { isPlatform, toScreenId } from '../../testorbit/domain/types.js';
import type { Platform } from '../../testorbit/domain/types.js';
import { TestOrbitError } from '../../testorbit/domain/errors.js';
import { dumpNodesToCore, readHierarchyDumpFile } from '../../testorbit/infrastructure/hierarchy-provider.js';
import type { HierarchyProvider } from '../../testorbit/infrastructure/hierarchy-provider.js';
import { createHierarchyProvider } from '../../testorbit/infrastructure/hierarchy-provider-factory.js';
import { fetchWdaWindowSize } from '../../testorbit/infrastructure/ios-hierarchy-provider.js';
import { VariantStore } from '../../testorbit/infrastructure/variant-store.js';
import { dumpHierarchyWithRetry, getScreenSize, resolveTargetAndBackend } from './_shared.js';
import { withErrorHandling, textResult } from '../../utils/response.js';
import type { ToolModule } from '../types.js';

export const toolName = 'orbit_detect_variant';
export const workflow = 'ui-automation';

/**
 * Build the live hierarchy provider for the platform (B1 factory).
 * Android wraps the connected target's backend; iOS talks to
 * WebDriverAgent (`wdaUrl`, display from `/window/size`); Flutter
 * reads a Patrol dump (`patrolDump`). Web has no provider and fails
 * loudly here instead of degrading to Android.
 */
async function liveProvider(
  platform: Platform,
  args: { targetId?: string; wdaUrl?: string; patrolDump?: string },
): Promise<HierarchyProvider> {
  if (platform === 'android') {
    const { target, backend } = await resolveTargetAndBackend(args.targetId);
    return createHierarchyProvider('android', {
      android: {
        dumpXml: () => dumpHierarchyWithRetry(backend, target.id),
        getDisplay: () => getScreenSize(target.id),
        screenshot: () => backend.screenshot(target.id).then((shot) => shot.data),
      },
    });
  }
  if (platform === 'ios') {
    const baseUrl = args.wdaUrl ?? 'http://127.0.0.1:8100';
    const display = await fetchWdaWindowSize(baseUrl);
    return createHierarchyProvider('ios', { ios: { baseUrl, display } });
  }
  if (platform === 'flutter') {
    return createHierarchyProvider('flutter', {
      ...(args.patrolDump !== undefined ? { flutter: { dumpFile: args.patrolDump } } : {}),
    });
  }
  return createHierarchyProvider(platform, {});
}

export function register(server: McpServer) {
  return server.registerTool(toolName, {
    title: 'Detect Variant',
    description:
      'Identify the current screen and variant from a fresh hierarchy dump: dump the live hierarchy (or read a hierarchy dump file), run test-orbit variant detection against the learned screens, and return the identified (screen, variant) with match evidence and diff, or unknown with evidence. Takes a hierarchy dump file or a screenId plus a fresh live dump.',
    inputSchema: {
      screenId: z.string().min(1).max(80).optional(),
      platform: z.string().optional(),
      projectPath: z.string().optional(),
      targetId: z.string().optional(),
      hierarchyFile: z.string().optional(),
      wdaUrl: z.string().optional().describe('WebDriverAgent base URL for iOS, e.g. http://127.0.0.1:8100.'),
      patrolDump: z.string().optional().describe('Patrol semantics dump JSON path for Flutter.'),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, withErrorHandling(async (args: {
    screenId?: string; platform?: string; projectPath?: string; targetId?: string; hierarchyFile?: string;
    wdaUrl?: string; patrolDump?: string;
  }) => {
    const platform = args.platform ?? 'android';
    if (!isPlatform(platform)) {
      throw new TestOrbitError(
        'INVALID_PLATFORM',
        `Unsupported platform "${platform}": expected one of android, ios, flutter, web.`,
        'Pass a supported platform.',
        { platform },
      );
    }
    const projectRoot = path.resolve(args.projectPath ?? process.cwd());
    const store = new VariantStore(projectRoot, platform);
    const useCase = new DetectVariantUseCase(store);
    let nodes;
    let display;
    if (args.hierarchyFile !== undefined) {
      const dump = readHierarchyDumpFile(path.resolve(args.hierarchyFile));
      nodes = dumpNodesToCore(dump);
      display = dump.display;
    } else {
      const provider = await liveProvider(platform, args);
      nodes = await provider.dumpHierarchy();
      display = await provider.displaySize();
    }
    const screenId = args.screenId !== undefined ? toScreenId(args.screenId) : undefined;
    const result = useCase.detect({
      projectRoot,
      platform,
      nodes,
      display,
      ...(screenId !== undefined ? { screenId } : {}),
    });
    const serialised = serialiseDetectionResult(result);
    let text = JSON.stringify(serialised, null, 2);
    if (result.kind === 'unknown' && screenId !== undefined) {
      text += `\n\nLearn it as a new variant: orbit learn --screen ${screenId} --variantId <variant-name> --platform ${platform}`;
    }
    if (result.kind === 'ambiguous') {
      text += `\n\nAmbiguous match: ${result.candidates.join(', ')} — learn the combined state with orbit learn.`;
    }
    return textResult(text, serialised as unknown as Record<string, unknown>);
  }));
}

const detectVariant: ToolModule = { toolName, workflow, register };

export default detectVariant;
