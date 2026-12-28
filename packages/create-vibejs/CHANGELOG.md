# create-vibejs

## 0.2.0

### Minor Changes

- 8a7e7ad: `vibejs check` has a new step, `app`. It loads the server's app module, builds nothing, and reports what would fail when the server starts: a route without a handler, a provider that no module registers, a dependency cycle, a wrong export. It also reports a controller or module that is not part of the app (VIBE8505). The step runs the top-level code of the server files, so read environment variables when a provider is built. `inspect()` takes the tokens that classes inject as an optional third argument. Commands that load the app no longer print its output on stdout or wait for the handles it leaves open.
- 7f94e9d: `vibejs check` has a new step, `rules`, for mistakes that fail without a message. The first rule, VIBE8701, reports the result of an API call that nothing reads. A comment `// vibe-allow VIBE8701: reason` turns one error off. The step needs a stable TypeScript 7.1 or later.
- d489bc5: A new app has 20 more lint rules, `noFallthroughCasesInSwitch`, and `expect.requireAssertions` and `restoreMocks` for Vitest. `JSON.parse()` and `.json()` give `unknown` in it. `vibejs check` names the settings that an older app does not have in a VIBE8713 warning, with the code to add.
- 74681cf: **Breaking:** `vibejs check` compares the API contract with `contracts.lock.json` and fails when they differ (VIBE8506) or when the file is missing (VIBE8507). It says in words what became looser or stricter for callers, such as a removed validation or a route that became public. `vibejs contract accept` writes the file; run it once in an app from 0.1 and commit the result. A schema without a JSON Schema is a warning (VIBE8508). New apps have the file, and the format step skips it. `servedRoutes()` of `@usevibejs/server` gives the route objects of an app.
- 3b06709: **Breaking:** every route says who may call it. A route definition has the required field `access`: `'public'`, or a name such as `'user'`. A route that is not public needs a guard that grants the name with `static access`, on the method, on the controller or in `AppOptions.guards`. The server does not start, and `vibejs check` fails, for a route without `access` (VIBE9308) or without its guard (VIBE9309). `ctx.route.def.access` tells a guard who may call the route. `vibejs routes --json` and the MCP tool `get_routes` show the access, and `vibejs generate resource` needs `--access <public|name>`. The guide "Migrating to 0.2" shows the script that updates contracts.
- b9f9ab2: **Breaking:** a route that changes data names the reads that it makes stale. `post`, `put`, `patch` and `del` routes have the required field `invalidates`: keys of GET routes in the same contract, routes of another contract such as `projects.get`, or `[]`. A missing or wrong list is a type error, and `defineContract()` throws VIBE9006 or VIBE9007. After a successful call, `useAsync()` runs again when its function called one of these routes with its `signal`, so pages no longer need `refresh()` after a change. A call without the signal warns VIBE7302 in development. The client's calls have `route`, and those of GET routes `onStale(listener)`, for query libraries. `vibejs routes --json` and the MCP tool `get_routes` show `invalidates`, and `vibejs generate resource` writes it. The script in the guide "Migrating to 0.2" adds an empty list to decide.
- d83f1d1: New apps lint with types and refuse `any`, `@ts-ignore`, promises that nobody awaits and `process.env` outside `defineConfig()`. `server/src/main.ts` reads `PORT` through `defineConfig()`.
- ea685aa: **Breaking:** a warning of the runtime fails the test in which it appears, and so does an error in a component that nothing handles (VIBE5102). `expectWarning('VIBE5402')` from `@usevibejs/ui/testing` names a warning that a test causes on purpose, and fails the test when it does not appear. A setup file that imports `@usevibejs/ui/testing` covers every test file; the template has one. See "Migrating to 0.2" in the docs.
- e1e7d7b: **Breaking:** `useAsync()` opens the result of an API call. `data` holds only the response data, and `error` holds the HTTP or network failure, which used to be in `data`. Other functions behave as before. See "Migrating to 0.2" in the docs.

  `vibejs check` reports a `useAsync()` whose `error` nothing reads as VIBE8702.

### Patch Changes

- 074afc1: Require Vite 8.3.7 or later, which fixes a remote code execution problem in a dev server that is open to the network (GHSA-p4f5-76q4-ffq7). `@usevibejs/cli` no longer asks for one exact Vite version, so an app can take Vite updates on its own, and new apps start on Vite 8.4.2.
- 3a2a504: Small defects of the server, the contract client and the CLI:

  - A handler, a middleware or an exception filter can return `fetch(upstream)` for a compressed answer: the headers of the encoded body are left out, because `fetch` has decoded it.
  - The client does not send a `null` value in `query`, and a `null` path parameter fails with VIBE9091. Both were sent as the text `null`.
  - `vibejs check` reports a failed test at the line that failed instead of the start of the test, with the whole message, the difference of a value that Vitest cuts, and the place of the throw when it is in another file.
  - A second `vibejs dev` on a slow machine finds the first server instead of deleting its lock and starting a second one.
  - `vibejs dev` logs a call of a server render to another origin, like the production server, and no longer fails when a Vite plugin logs a value that is not a string.
  - The commands that `vibejs generate` suggests keep `--singular`.
  - `create-vibejs --help` prints the usage.

- f8829e6: New apps use the stable TypeScript 7.1.2 instead of a nightly, and `vibejs check` suggests `typescript@latest` when the installed TypeScript is missing or older than 7.1.
- 5154605: Serve a built UI from the API process with `static: { root, spa }`.
- 492d338: New apps use Vite 8.4.5, oxlint 1.99, oxfmt 0.84 and jsdom 31.3.

## 0.1.0

### Minor Changes

- b23d925: Initial release.
