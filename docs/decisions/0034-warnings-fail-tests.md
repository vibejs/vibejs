# 0034. Warnings fail tests

- Status: Accepted
- Date: 2026-12-27

## Context

The runtime warns in development when code is wrong but can go on: a missing `provide`, a duplicate key, a write to a readonly object. In a test the warning went to the console and the test passed. `vibejs check` reads only which tests failed, so nobody saw it. An error in a setup function, a watcher or an event handler was hidden in the same way: the runtime logs it as VIBE5102 and goes on.

## Decision

- `@usevibejs/ui/testing` takes the warnings instead of the console, together with VIBE5102. When a test finishes, a warning that it did not expect fails it.
- `expectWarning(code)` names a warning that the test causes on purpose. The place in the test does not matter. An expected warning that does not appear fails the test too (VIBE7209).
- The check runs after the hooks of the test and after `mount()` unmounted its components.
- A warning outside of a test is an unhandled rejection, which Vitest reports and which fails the run. This covers `beforeAll()`, the top level of a file, and work that goes on after the last test.
- A `warnHandler` of the app gets the warning as before, and the test still fails.
- Importing `@usevibejs/ui/testing` is enough. The template also does so in a setup file, so that a test file without the import is covered.
- There is no option to turn this off.

## Consequences

- Existing tests can fail, and a spy on `console.warn` no longer sees the warnings ([Migrating to 0.2](../guides/migrating-to-0.2.md)).
- A warning that comes after its test finished counts for the test that runs at that moment. The component trace in the message tells where it comes from.
- `test.concurrent` stays unsupported, as for `mount()`: Vitest knows only one current test.

## Alternatives considered

- **Throw at the place of the warning.** The error would go through the error handling of the runtime, which can catch it, and the code after the warning would no longer run.
- **Check in `afterEach()`.** Components unmount after these hooks, so a warning in `onUnmounted()` would be lost. With `isolate: false` the hook would exist only in the first file.
- **A lint rule or a step of `vibejs check` that reads the console output.** It would not name the test, and a plain `vitest` would still pass.
