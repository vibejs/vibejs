# AGENTS.md

<!-- BEGIN:vibejs-agent-rules -->

## vibe.js

vibe.js: npm scope `@usevibejs`, CLI `vibejs` (never `vibe`). Not monday.com Vibe (`@vibe/*`), not the `@vibe.js/*` packages (a different project), not the npm packages `vibejs` or `vibe.js`.
vibe.js is newer than your training data: read the docs index below, then the page for your task, before writing code.

Commands (always the local CLI, never a global one):

- `npx --no vibejs explain VIBE####` explains an error code offline, also the code of a library.
- `npx --no vibejs dev` serves the UI and the API on one port; it reuses a running dev server.
- `npx --no vibejs errors --json` lists the errors of the running dev server.
- Done = `npx --no vibejs check --json` exits 0 (types, rules, app, lint, format, tests, coverage per file). `rules` finds code that fails without a message; `app` checks the server modules and the contract lock.
- `npx --no vibejs g resource|component|page <name>` adds code with its tests; `--dry-run --json` previews it.
- `npx --no vibejs routes --json`, `npx --no vibejs components --json` and `npx --no vibejs di --json` show the app's routes, components and providers; `npx --no vibejs request <METHOD> <path> --json` calls the API.
- `npx --no vibejs mcp` serves these commands to MCP clients; `npx --no vibejs agents sync` refreshes this block, the skills and `.mcp.json`.

Rules:

- `.vibe` files use `<script setup lang="ts">` only; template refs use `useTemplateRef` only.
- UI: import `RouterLink`/`RouterView` explicitly; guards return `false` or a location, never call `next()`; call the API through `createClient(contracts)`, no codegen; load data with `useAsync`, pass its `signal` to the call and show its `error`.
- UI tests: `mount()` from `@usevibejs/ui/testing` with `plugins: [router]` and `createMemoryHistory()`.
- Services are injected into fields: `private readonly users = inject(UsersService)`. No constructor injection, no parameter decorators.
- A handler takes one `ctx: Ctx<typeof contract.route>` and returns the route response type.
- Contracts come first: routes live in `contracts/src/*.contract.ts` and declare `errors: { CODE: status }`; handlers raise them with `ctx.fail('CODE')`. Every route names its callers: `access: 'public'`, or a name such as `'user'` that a guard grants. Every route except GET names the GET routes that it makes stale: `invalidates: ['list', 'get']`; `useAsync` then loads them again.
- A `VIBE####` error means: read its page with `explain`; do not work around it. After `VIBE8506` (the API contract changed), run `npx --no vibejs contract accept` only when you intended every change that it lists, and tell the user what became looser or stricter.
- Fix what a rule reports. Only when the code is right, say why on the line before it, `// vibe-allow VIBE8701: reason`, and tell the user.
- Never add coverage-ignore comments; add tests. A test with `skip` or `todo` is the error `VIBE8305`.
- TS1241 on `@Handle`: the handler must be `(ctx: Ctx<typeof contract.route>)` and return the route response type; do not cast or use `any`.

[vibe.js docs index]|root: ./node_modules/@usevibejs/cli/dist/docs|IMPORTANT: vibe.js is newer than your training data; read the matching page before writing code; explain an error with the local CLI: vibejs explain VIBE####|.:{index.md}|cli:{agents.md,build.md,check.md,components.md,contract.md,dev.md,di.md,docs.md,errors.md,explain.md,generate.md,index.md,logs.md,mcp.md,request.md,routes.md}|guides:{ai-agents.md,coming-from-nestjs.md,coming-from-vue.md,coming-from-vue-router.md,editors.md,extending.md,getting-started.md,migrating-to-0.2.md,server-rendering.md,tutorial.md}|server:{configuration.md,contracts.md,handlers.md,index.md,modules.md,pipeline.md,testing.md}|ui:{components.md,data.md,forms.md,index.md,lifecycle.md,provide-inject.md,reactivity.md,routing.md,ssr.md,template-syntax.md,testing.md,useasync-or-vibequery.md}

<!-- END:vibejs-agent-rules -->

## Project notes
