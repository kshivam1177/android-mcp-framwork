/**
 * Shared `--loading-indicators <file>` flag parsing (m6, n5) — used
 * by the `convert` and `copy` CLI dispatches. Reads the JSON file
 * and validates it with the shared loading-indicators schema.
 */
import fs from 'node:fs';
import { parseLoadingIndicators } from '../application/maestro-export.js';
import type { LoadingIndicator } from '../application/maestro-export.js';
import { TestOrbitError } from '../domain/errors.js';

/**
 * Read + parse a `--loading-indicators <file>` flag.
 *
 * @param flags - Parsed CLI flags.
 * @returns The validated indicators, or undefined when the flag is absent.
 * @throws TestOrbitError when the file cannot be read or is invalid.
 */
export function loadingIndicatorsFromFlags(
  flags: ReadonlyMap<string, string>,
): Record<string, LoadingIndicator> | undefined {
  const indicatorsFile = flags.get('loading-indicators');
  if (indicatorsFile === undefined) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(indicatorsFile, 'utf8')) as unknown;
  } catch (error) {
    throw new TestOrbitError(
      'INVALID_LOADING_INDICATORS',
      `Could not read loading-indicators file "${indicatorsFile}": ${error instanceof Error ? error.message : String(error)}`,
      'Pass a JSON file like { "checkout": { "elementId": "checkout.spinner" } }.',
      { file: indicatorsFile },
    );
  }
  return parseLoadingIndicators(parsed);
}
