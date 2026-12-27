# 0026. The module graph in `vibejs check`

- Status: Accepted
- Date: 2026-12-27

## Context

The server validates its modules, controllers and providers when it starts. A route without a handler, a provider that no module registers and an export that does not exist type-check, and show up only when the app starts or a test builds the whole app. A module that nobody imports never shows up: its routes give 404, and its own tests pass, because they build the module themselves. A coding agent continues when `vibejs check` is clean.

`vibejs di` and `vibejs routes` already load the app module and scan it without constructing anything.

## Decision

- `vibejs check` has a step `app`. It loads `server/src/app.module.ts` as `vibejs di` does and calls `inspect()`. Every error is an error of the check. Without that file the step is `skipped`.
- The scan does not know what a class injects, because `inject()` runs in the constructor. The step reads it from the source: a Vite plugin adds to each class, and to each `useFactory` function, a function that returns the tokens of the `inject()` calls that run whenever it is built. `inspect()` takes these tokens as an argument and looks them up in the scope of each provider, as the container does. Only calls that run for certain count. An optional token, a condition, a loop, a `try` block, code after a possible `return` and a call inside another function do not.
- The error points at the class, the method or the `inject()` call that it names. A load error points at the first line of the project in its stack.
- A class with `@Controller()` or `@Module()` under `server/` that the scan does not reach is an error, VIBE8505, unless other code uses its name. Imports, exports and test code are not a use. `// vibe-allow VIBE8505: reason` turns the error off.

- The scan itself, so also a start and a test, rejects three mistakes that the types do not show: a handler with the name of another route of its contract (VIBE9310), a module that needs `forRoot()` and is imported without it (VIBE9311), and two global modules that export the same token (VIBE9312). A module says that it needs `forRoot()` with `static readonly requiresForRoot = true`; one that is empty without it needs no such field.

## Consequences

- The check runs the top-level code of the server files, so that code must not need an environment variable. Modules take such settings as a function that runs when the provider is built.
- The step takes about 0.4 seconds on `examples/todo`.
- One graph error is reported at a time, like at startup.
- Not found: a token that a helper function injects, `import * as server` with `server.inject()`, factories written as methods or declared outside `useFactory`, classes of compiled packages, and an unreached module whose name some other code mentions. Also not found: swapped handlers whose names are not route names, and two imported modules that are not global and export the same token.

## Alternatives considered

- **Creating the app.** It finds everything, but it opens databases and needs the whole environment.
- **Reading the graph from the source alone.** It runs no app code, but cannot follow `forRoot()`, spreads and conditions, so it would have to guess.
- **A warning for an unreached module.** A warning does not change the exit code, so it is as easy to miss as the mistake.
