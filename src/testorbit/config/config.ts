/**
 * test-orbit project config (Part D layout stub, n1) — the single
 * optional project-level config file, Zod-validated at the parse
 * boundary like every other `domain/` schema.
 *
 * Location: `<projectRoot>/.test-orbit/config.json`. Absent by
 * default: every tool and CLI command takes the platform from
 * `--platform` and all paths resolve through `getPlatformDir`, so a
 * missing file is not an error — `loadTestOrbitConfig` returns null.
 *
 * Layer rule: this module may import `domain/` and `config/` only.
 * Nothing outside `cli/` and `application/` construction reads it
 * directly.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { TestOrbitError } from '../domain/errors.js';
import { PlatformSchema } from '../domain/types.js';

/** Project-level test-orbit config (all fields optional). */
export const TestOrbitConfigSchema = z
  .object({
    /** Default platform when a command is run without `--platform`. */
    defaultPlatform: PlatformSchema.optional(),
    /** Default Maestro app id when no `--app-id` is passed. */
    appId: z.string().min(1).optional(),
  })
  .strict();

export type TestOrbitConfig = z.infer<typeof TestOrbitConfigSchema>;

/**
 * Parse and validate a config value.
 *
 * @param value - Unknown JSON value from the config file.
 * @returns The validated config.
 * @throws TestOrbitError (`INVALID_CONFIG`) on a bad shape.
 */
export function parseTestOrbitConfig(value: unknown): TestOrbitConfig {
  const parsed = TestOrbitConfigSchema.safeParse(value);
  if (!parsed.success) {
    throw new TestOrbitError(
      'INVALID_CONFIG',
      `Invalid test-orbit config: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
      'Fix .test-orbit/config.json: only defaultPlatform (android | ios | flutter | web) and appId are allowed.',
      {},
    );
  }
  return parsed.data;
}

/**
 * Load the project config, if one exists.
 *
 * @param projectRoot - Project root holding `.test-orbit/`.
 * @returns The config, or null when no config file exists.
 * @throws TestOrbitError when the file exists but is unreadable or invalid.
 */
export function loadTestOrbitConfig(projectRoot: string): TestOrbitConfig | null {
  const configPath = path.join(projectRoot, '.test-orbit', 'config.json');
  if (!fs.existsSync(configPath)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as unknown;
  } catch (error) {
    throw new TestOrbitError(
      'INVALID_CONFIG',
      `Could not read test-orbit config at ${configPath}: ${error instanceof Error ? error.message : String(error)}`,
      'Fix or delete .test-orbit/config.json.',
      { configPath },
    );
  }
  return parseTestOrbitConfig(parsed);
}
