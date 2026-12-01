import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { parseUiHierarchy } from '../../automation/uiHierarchy.js';
import { validateRecordingId } from '../../automation/recorder.js';
import { matchesStableSelector } from '../../testorbit/core/matcher.js';
import type { TestOrbitRecordedAction, TestOrbitRecordingDocument } from '../../testorbit/domain/recording-schemas.js';
import { TestOrbitError } from '../../testorbit/domain/errors.js';
import type { StableSelector } from '../../testorbit/domain/types.js';
import { readRecordingFile, resolveRecordingPath } from '../../testorbit/infrastructure/recording-reader.js';
import { withErrorHandling, textResult } from '../../utils/response.js';
import { resolveTargetAndBackend, getScreenSize } from './_shared.js';
import type { UiNode } from '../../types.js';
import type { ToolModule } from '../types.js';

export const toolName = 'orbit_replay_recording';
export const workflow = 'ui-automation';

const MAX_RECORDING_BYTES = 2 * 1024 * 1024;

/**
 * Narrow a recorded selector to stable fields only (B5): the v1 shape
 * may still carry `text`, which must never match — text is not a
 * stable selector.
 */
export function stableSelectorOfRecorded(selector: NonNullable<TestOrbitRecordedAction['selector']>): StableSelector {
  const stable: StableSelector = {};
  if (selector.resourceId !== undefined) stable.resourceId = selector.resourceId;
  if (selector.contentDesc !== undefined) stable.contentDesc = selector.contentDesc;
  if (selector.className !== undefined) stable.className = selector.className;
  return stable;
}

async function readRecording(projectRoot: string, flowId: string): Promise<TestOrbitRecordingDocument> {
  const safeId = validateRecordingId(flowId);
  const file = resolveRecordingPath(projectRoot, 'android', safeId);
  const size = fsSync.statSync(file).size;
  if (size > MAX_RECORDING_BYTES) {
    throw new TestOrbitError(
      'RECORDING_INVALID',
      `Recording exceeds the ${MAX_RECORDING_BYTES}-byte safety limit.`,
      'Re-record a shorter flow, or split it into two recordings.',
      { flowId: safeId },
    );
  }
  const { document: value } = readRecordingFile(file);
  if (value.flowId !== safeId || !Array.isArray(value.actions) || value.actions.length < 1 || value.actions.length > 500) {
    throw new TestOrbitError(
      'RECORDING_INVALID',
      'Invalid recording format: expected a matching flowId and 1-500 actions.',
      'Re-record the flow, or fix the recording JSON by hand.',
      { flowId: safeId },
    );
  }
  for (const action of value.actions) {
    if (!action || !['tap', 'long_press', 'swipe', 'type_text', 'key_press'].includes(action.type)) {
      throw new TestOrbitError(
        'RECORDING_INVALID',
        'Recording contains an unsupported action type.',
        'Re-record the flow with a supported action, or convert it with orbit convert.',
        { flowId: safeId },
      );
    }
    if (typeof action.id !== 'string' || typeof action.durationMs !== 'number') {
      throw new TestOrbitError(
        'RECORDING_INVALID',
        'Recording contains a malformed action.',
        'Re-record the flow, or fix the recording JSON by hand.',
        { flowId: safeId },
      );
    }
  }
  return value;
}

/**
 * Require a selector on an element-targeted action: tap/long-press
 * replay has no coordinate fallback, so an action without one fails
 * loudly instead of tapping saved coordinates.
 */
export function requireActionSelector(action: TestOrbitRecordedAction): NonNullable<TestOrbitRecordedAction['selector']> {
  if (action.selector === undefined) {
    throw new TestOrbitError(
      'SELECTOR_REQUIRED',
      `Action "${action.id}" (${action.type}) has no selector; coordinate fallback was removed — replay needs a stable selector.`,
      'Re-record the flow so the action carries a stable selector, or convert it with orbit convert.',
      { actionId: action.id, actionType: action.type },
    );
  }
  return action.selector;
}

export async function findSelectorNode(backend: Awaited<ReturnType<typeof resolveTargetAndBackend>>['backend'], targetId: string, selector: NonNullable<TestOrbitRecordedAction['selector']>): Promise<UiNode> {
  const stable = stableSelectorOfRecorded(selector);
  if (Object.keys(stable).length === 0) {
    throw new TestOrbitError(
      'SELECTOR_REQUIRED',
      'Action has a selector with no stable fields (no resourceId, contentDesc, or className); it cannot be matched.',
      'Re-record the flow so the action carries a stable selector, or convert it with orbit convert.',
      { targetId },
    );
  }
  const nodes = parseUiHierarchy(await backend.dumpHierarchy(targetId));
  const matches = nodes.filter((node) => matchesStableSelector(node, stable));
  if (matches.length !== 1) {
    throw new TestOrbitError(
      'SELECTOR_AMBIGUOUS',
      `Selector matched ${matches.length} UI elements; refusing ambiguous replay.`,
      'Re-learn the screen so the element carries a unique stable selector, then re-record the flow.',
      { targetId, matches: String(matches.length) },
    );
  }
  const match = matches[0];
  if (match === undefined) {
    throw new TestOrbitError(
      'SELECTOR_AMBIGUOUS',
      'Selector matched no UI elements.',
      'Drive the app to the recorded screen state, or re-learn the screen and re-record the flow.',
      { targetId },
    );
  }
  return match;
}

export function register(server: McpServer) {
  return server.registerTool(toolName, {
    title: 'Replay UI Recording',
    description: 'Replay a saved orbit_start_recording/orbit_stop_recording flow. Tap and long-press actions require a stable selector — an action with no selector fails loudly instead of falling back to saved coordinates; matching uses the shared stable-selector rule (resourceId, contentDesc, className — never text). Stops on first failure by default and saves a timestamped report plus failure screenshot/hierarchy evidence.',
    inputSchema: {
      flowId: z.string().min(1).max(80).regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/),
      targetId: z.string().optional().describe('Optional target override; defaults to the currently selected Android device.'),
      projectPath: z.string().optional(),
      continueOnFailure: z.boolean().optional().default(false),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  }, withErrorHandling(async (args: { flowId: string; targetId?: string; projectPath?: string; continueOnFailure?: boolean }) => {
    const projectRoot = path.resolve(args.projectPath ?? process.cwd());
    const recording = await readRecording(projectRoot, args.flowId);
    const { target, backend } = await resolveTargetAndBackend(args.targetId);
    const startedAt = new Date();
    const started = Date.now();
    const reportSteps: Array<{ id: string; type: string; status: 'passed' | 'failed'; durationMs: number; message?: string }> = [];
    const evidenceDir = path.join(projectRoot, '.test-orbit', 'recording-evidence', recording.flowId, 'replays');
    await fs.mkdir(evidenceDir, { recursive: true });

    for (const action of recording.actions) {
      const stepStart = Date.now();
      try {
        switch (action.type) {
          case 'tap':
          case 'long_press': {
            const node = await findSelectorNode(backend, target.id, requireActionSelector(action));
            const coordinates = { x: node.centerX, y: node.centerY };
            if (action.type === 'tap') await backend.tap(target.id, coordinates.x, coordinates.y);
            else await backend.longPress(target.id, coordinates.x, coordinates.y, action.durationMs);
            break;
          }
          case 'swipe': {
            let swipe = action.swipe;
            if (action.normalizedSwipe) {
              const size = await getScreenSize(target.id);
              swipe = {
                startX: Math.round(action.normalizedSwipe.startX * size.width),
                startY: Math.round(action.normalizedSwipe.startY * size.height),
                endX: Math.round(action.normalizedSwipe.endX * size.width),
                endY: Math.round(action.normalizedSwipe.endY * size.height),
              };
            }
            if (!swipe) {
              throw new TestOrbitError(
                'ACTION_INVALID',
                `Swipe action "${action.id}" has no coordinates.`,
                'Re-record the flow so the swipe carries coordinates.',
                { actionId: action.id, actionType: 'swipe' },
              );
            }
            await backend.swipe(target.id, swipe.startX, swipe.startY, swipe.endX, swipe.endY, action.durationMs);
            break;
          }
          case 'type_text':
            if (action.redacted || action.text === undefined) {
              throw new TestOrbitError(
                'ACTION_INVALID',
                `Typed text for action "${action.id}" was redacted or omitted; replace it in the recording JSON before replay.`,
                'Edit the recording JSON to restore the typed text.',
                { actionId: action.id, actionType: 'type_text' },
              );
            }
            if (action.selector) {
              const node = await findSelectorNode(backend, target.id, action.selector);
              await backend.tap(target.id, node.centerX, node.centerY);
            }
            await backend.typeText(target.id, action.text);
            break;
          case 'key_press':
            if (!action.keyCode) {
              throw new TestOrbitError(
                'ACTION_INVALID',
                `Key action "${action.id}" has no keyCode.`,
                'Re-record the flow so the key action carries a keyCode.',
                { actionId: action.id, actionType: 'key_press' },
              );
            }
            await backend.keyEvent(target.id, action.keyCode);
            break;
        }
        reportSteps.push({ id: action.id, type: action.type, status: 'passed', durationMs: Date.now() - stepStart });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        reportSteps.push({ id: action.id, type: action.type, status: 'failed', durationMs: Date.now() - stepStart, message });
        const evidenceBase = path.join(evidenceDir, `${Date.now()}-${action.id.replace(/[^a-zA-Z0-9._-]/g, '_')}`);
        try {
          const screenshot = await backend.screenshot(target.id);
          await fs.writeFile(`${evidenceBase}.png`, screenshot.data);
        } catch { /* report still records the failure if screenshot capture is unavailable */ }
        try {
          const hierarchy = await backend.dumpHierarchy(target.id);
          await fs.writeFile(`${evidenceBase}.xml`, hierarchy, 'utf8');
        } catch { /* hierarchy capture is best effort */ }
        if (!args.continueOnFailure) break;
      }
    }

    const success = reportSteps.length === recording.actions.length && reportSteps.every((step) => step.status === 'passed');
    const date = startedAt.toISOString().slice(0, 10);
    const time = startedAt.toISOString().slice(11, 19).replace(/:/g, '');
    const runId = randomUUID().slice(0, 8);
    const reportDir = path.join(projectRoot, '.test-orbit', 'test-reports', date, `${time}-replay-${runId}`);
    await fs.mkdir(reportDir, { recursive: true });
    const report = {
      schemaVersion: 1,
      flowId: recording.flowId,
      deviceId: target.id,
      recordedDeviceId: recording.deviceId,
      success,
      startedAt: startedAt.toISOString(),
      durationMs: Date.now() - started,
      steps: reportSteps,
      evidenceDirectory: path.relative(projectRoot, evidenceDir).split(path.sep).join('/'),
    };
    const reportPath = path.join(reportDir, 'replay-report.json');
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    return textResult(`Replay ${success ? 'passed' : 'failed'} for "${recording.flowId}" (${reportSteps.filter((step) => step.status === 'passed').length}/${recording.actions.length} steps passed). Report: ${path.relative(projectRoot, reportPath)}`, {
      ...report,
      reportPath: path.relative(projectRoot, reportPath).split(path.sep).join('/'),
    });
  }));
}

const mod: ToolModule = { toolName, workflow, register };
export default mod;
