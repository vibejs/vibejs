# 0036. `vibejs check` and the template refuse checks that check nothing

- Status: Accepted
- Date: 2026-12-27

## Context

`vibejs check` was green in cases where it had not checked something:

- A test with `skip` or `todo` counted as neither passed nor failed.
- oxlint and oxfmt do not read `.vibe` files, so nobody linted or formatted the scripts in them, and the output did not say so.
- The lint config of the template had only the `correctness` rules. An `any`, a `@ts-ignore` or a promise that nobody awaits passed.
- `server/src/main.ts` read `process.env.PORT` directly. A wrong value became `NaN`, and the server listened on a random port.

## Decision

- A test that did not run is the error VIBE8305. `// vibe-allow VIBE8305: reason` before the test is an exception. It is not an error when the test does run, because `skipIf()` depends on the machine. Vitest runs with `--allowOnly=false`, so `only` fails.
- oxlint and oxfmt get a copy of each script of a `.vibe` file, with the configs of the project. Findings point to the `.vibe` file. A finding about a variable without a use is dropped when the template has the name. `--fix` formats the scripts and does not apply lint fixes to them.
- The template and the examples lint with types (`oxlint-tsgolint`) and turn on `no-explicit-any`, `ban-ts-comment`, `no-floating-promises`, `no-misused-promises` and `switch-exhaustiveness-check`. `no-misused-promises` accepts an async function where a `void` one is expected, because vibe.js reports the errors of async listeners and hooks.
- `node/no-process-env` is an error in `server/src` and `contracts/src`, except in tests. `main.ts` reads `PORT` through `defineConfig()` (C7).
- `vibejs generate resource` writes the id of a record as a branded type, so the server cannot pass the id of one record for another.

## Consequences

- An app with skipped tests or unformatted scripts in `.vibe` files fails the check after the update ([Migrating to 0.2](../guides/migrating-to-0.2.md)). The lint config of an existing app does not change.
- The template installs one more development package of about 22 MB.
- The templates in `.vibe` files are still not formatted, and oxlint does not see them.
- The client of the UI takes the input type of a schema, which is `string` for a branded id. The brand protects only the code of the server.
