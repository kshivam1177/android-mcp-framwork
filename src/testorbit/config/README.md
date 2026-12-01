# `config/` — test-orbit configuration

Holds the single test-orbit config file (`config.ts`,
Zod-validated) from the plan's Part D layout. The config is
optional: it lives at `<projectRoot>/.test-orbit/config.json` and
`loadTestOrbitConfig` returns `null` when no file exists, because
no pilot project has needed one yet: every tool and CLI command
currently takes the platform from `--platform` (or the config's
`defaultPlatform`, when set), and all paths resolve through
`getPlatformDir` in `infrastructure/filesystem.ts`.

## Layer rule

`config/` may import `domain/` and `config/` only. `config.ts`
validates with Zod at the parse boundary like every other
`domain/` schema, and nothing outside `cli/` and `application/`
construction reads it directly.

## How to test it

Co-located tests (`<source>.test.ts`), run with `npm test`.
