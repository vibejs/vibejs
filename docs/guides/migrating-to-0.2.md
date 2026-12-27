---
title: Migrating to 0.2
description: The breaking changes of vibe.js 0.2 and the new rules of vibejs check, with the code to change.
---

# Migrating to 0.2

Update all `@usevibejs/*` packages together, then run `pnpm vibejs check`. It reports each place that this page describes.

## useAsync opens API results

`useAsync()` used to put the whole result of an API call into `data`, so a failed request was in `data` and `error` stayed empty. Now `data` holds the response data, and `error` holds the HTTP or network failure ([Data loading](../ui/data.md#failures)).

Before:

```txt
const { data } = useAsync((signal) => api.todos.list(undefined, { signal }));

<ul v-if="data?.ok">
  <li v-for="todo in data.data" :key="todo.id">{{ todo.title }}</li>
</ul>
<p v-else-if="data">{{ data.error.code }}</p>
```

After:

```txt
const { data: todos, error } = useAsync((signal) => api.todos.list(undefined, { signal }));

<p v-if="error">{{ error.code }}</p>
<ul v-else-if="todos">
  <li v-for="todo in todos" :key="todo.id">{{ todo.title }}</li>
</ul>
```

- Replace `data.value?.ok` with a check of `error` or `data`, and `data.value.data` with `data.value`. TypeScript reports each place that still reads `ok`.
- After a failure `data` is `undefined`.
- A function that needs the `response` of a call, for example a header, reads the result itself and returns what the page needs. When it sees a failure, it throws, or shows it and returns nothing.
- Nothing changes for a function that does not return an API result, such as one that calls `fetch`.

The calls of the client itself are the same: `await api.todos.create(…)` still resolves to `{ ok, data }` or `{ ok, error }`.

## Every route declares its access

A route definition has a new required field, `access`. It says who may call the route: `'public'`, or a name such as `'user'` that a guard grants. Without it, TypeScript reports the route and the server does not start ([VIBE9308](/errors/VIBE9308)).

1. Decide for each contract who may call its routes. The CLI package has a script that adds the field to every route without one, and the field [`invalidates`](#every-change-names-the-reads-that-it-makes-stale). Its first argument is the access, then come the files:

   ```sh
   node node_modules/@usevibejs/cli/dist/codemods/route-access.js public contracts/src/health.contract.ts
   node node_modules/@usevibejs/cli/dist/codemods/route-access.js user contracts/src/todos.contract.ts contracts/src/users.contract.ts
   ```

   It changes calls of `get`, `post`, `put`, `patch` and `del` from `@usevibejs/contract`, also in tests, and never a field that is there. Correct single routes by hand, and format the files afterwards. TypeScript reports what it could not change, such as a definition in a variable.

2. Add the name to the guard that protects those routes:

   ```ts
   import type { CanActivate, RequestContext } from '@usevibejs/server';
   // ---cut---
   export class SessionGuard implements CanActivate {
     static readonly access = 'user';

     canActivate(ctx: RequestContext): boolean {
       return ctx.cookies.get('session') !== undefined;
     }
   }
   ```

   A guard that grants more than one access has a list: `static readonly access = ['user', 'admin']`. A guard that does not check the caller, such as a rate limit, gets no field. For a guard class that a library returns, extend it: `class UserGuard extends createAuthGuard(auth) { static readonly access = 'user'; }`.

3. Run `vibejs check`. It reports every route that is not public and has no guard for its access ([VIBE9309](/errors/VIBE9309)). Add the name to its guard, add the missing guard, or declare the route `'public'` when everyone may call it.

A test that builds single modules needs the guards of the app too. Pass `...appOptions` to `Test.createTestingModule()`.

`vibejs generate resource` needs `--access` as well, for example `vibejs g resource users --access user`.

See [Access](../server/contracts.md#access) for the rules.

## Every change names the reads that it makes stale

A `post`, `put`, `patch` or `del` route has a new required field, `invalidates`. It lists the GET routes whose data is old after a successful call: `['list', 'get']` for routes of the same contract, `[projects.get]` for a route of another one, `[]` when no read shows the change. Without it, TypeScript reports the route, and `defineContract()` throws ([VIBE9006](/errors/VIBE9006)).

1. Run the script of the [last section](#every-route-declares-its-access). It adds an empty list with a comment to each of these routes. For routes that already have `access`, its first argument changes nothing:

   ```sh
   node node_modules/@usevibejs/cli/dist/codemods/route-access.js user contracts/src/todos.contract.ts
   ```

2. Decide for each list and remove the comment. `git grep "TODO: name the GET routes"` finds what is left. An empty list is valid, so nothing else reports it.

3. Remove `refresh()` calls that load data after a change. `useAsync()` now does this itself when its function passes the `signal` to the call. A call that stays does no harm: the data loads once.

4. Pass the `signal` in every `useAsync()`. A call without it warns [VIBE7302](/errors/VIBE7302) in development and is not loaded again.

The calls of the client have two new properties, `route` and `onStale`, so an object that a test builds by hand no longer has the type of the client. Create the real client with a fake `fetch` instead.

See [Stale reads](../server/contracts.md#stale-reads) for the rules.

## Skipped tests and scripts in .vibe files

`vibejs check` reports two things that it used to pass over:

- A test with `skip`, `todo` or a true `skipIf()` is the error [VIBE8305](/errors/VIBE8305), and `only` fails the run. Fix or delete the test, or say why it cannot run on the line before it: `// vibe-allow VIBE8305: needs Windows`.
- oxlint and oxfmt now read the scripts in `.vibe` files. `vibejs check --fix` formats them. The templates in these files are still not formatted.

New apps also have a stricter lint config, which reports `any`, `@ts-ignore`, a promise that nobody awaits and `process.env` outside `defineConfig()`. To use it in your app, copy the `options`, `rules` and `overrides` of `.oxlintrc.json` from a new app, add `"node"` to its `plugins`, and install `oxlint-tsgolint`.

## v-html takes only trusted HTML

`v-html`, `:innerHTML` and `:srcdoc` used to take every `string`, so the text of a user could run as code. Now they take the type `TrustedHtml`, and TypeScript reports each place that passes a `string` ([Trusted HTML](../ui/template-syntax.md#trusted-html)).

Before:

```txt
const html = computed(() => renderMarkdown(props.text));
```

After:

```txt
const html = computed(() => trustHtml(DOMPurify.sanitize(renderMarkdown(props.text))));
```

- For markup that is part of your code, `trustHtml('<b>New</b>')` is enough. A static `srcdoc="…"` needs nothing.
- Change a prop that takes ready HTML from `string` to `TrustedHtml`.
- When the value is only text, use `{{ text }}` instead.

A bound URL that starts with `javascript:` is no longer set. It is reported as [VIBE5403](/errors/VIBE5403).

## inject() throws without a provider

`inject(key)` used to return `undefined` and to warn when nothing provides the key. Now it throws [VIBE5206](/errors/VIBE5206), and its type no longer contains `undefined` ([Defaults](../ui/provide-inject.md#defaults)). Outside a setup it throws [VIBE5205](/errors/VIBE5205).

Before:

```txt
const api = inject(API)!;
const theme = inject(ThemeKey);
```

After:

```txt
const api = inject(API);
const theme = inject(ThemeKey, null);
```

- Remove the `!` after `inject(key)`. It does no harm, but it has no use.
- Where the code handles a missing value, pass `null`, `undefined` or another default as the second argument. `vibejs check` does not find these places: search for `inject(` with one argument.
- A test that mounts a component without the value that it injects must provide it.

## Warnings fail tests

A warning of the runtime used to be printed while the test passed. Now it fails the test, and so does an error in a component that nothing handles ([Warnings](../ui/testing.md#warnings)).

- Fix the cause: give each item its own `:key`, declare the event, or handle the error.
- When the test gives `useAsync()` a fake API client ([VIBE7302](/errors/VIBE7302)), create the real client with a fake `fetch`.
- When the test causes the warning on purpose, call `expectWarning('VIBE5402')` in it. This replaces a spy on `console.warn`, which no longer sees the warnings.
- Add a file `ui/test-setup.ts` with `import '@usevibejs/ui/testing';`, and `setupFiles: ['ui/test-setup.ts']` to the `ui` project in `vitest.config.ts`. Without it, only the test files that import `@usevibejs/ui/testing` are covered.

## The contract has a lock file

`vibejs check` compares the API contract with `contracts.lock.json` and fails when they differ ([Contract changes](./ai-agents.md#contract-changes)). An app from 0.1 has no such file, so the check fails with [VIBE8507](/errors/VIBE8507) until you write it.

1. Do this last, when every route has its `access` and `invalidates`. The first file is the start of the comparison, so it says nothing about changes before it.
2. Run `vibejs contract accept` and read the file once. Each route with `"access": "public"` is open to everyone.
3. Commit `contracts.lock.json`. Add it to `ignorePatterns` in `.oxfmtrc.json` when you run oxfmt yourself; `vibejs check` leaves it alone.

## New rules in vibejs check

`vibejs check` has a step `rules`, which reports code that fails without a message. Each finding is an error, so an app that passed the check with 0.1 can fail now:

| Code                         | Reports                                                                 |
| ---------------------------- | ----------------------------------------------------------------------- |
| [VIBE8701](/errors/VIBE8701) | The result of an API call that nothing reads.                           |
| [VIBE8702](/errors/VIBE8702) | A `useAsync()` whose `error` nothing reads.                             |
| [VIBE8703](/errors/VIBE8703) | A link to a page that the app does not have.                            |
| [VIBE8704](/errors/VIBE8704) | A ref, prop or route value that setup copies once.                      |
| [VIBE8705](/errors/VIBE8705) | An error code that a route declares and its handler never answers with. |
| [VIBE8706](/errors/VIBE8706) | A plugin, guard, middleware or module that nothing uses.                |
| [VIBE8707](/errors/VIBE8707) | A form submit that loads the page again.                                |
| [VIBE8708](/errors/VIBE8708) | A ref object in a condition instead of its value.                       |
| [VIBE8709](/errors/VIBE8709) | An API result whose failure nobody sees.                                |
| [VIBE8710](/errors/VIBE8710) | State at module level that all visitors of a server render share.       |
| [VIBE8711](/errors/VIBE8711) | A change inside a value that nothing tracks.                            |
| [VIBE8712](/errors/VIBE8712) | Another field of a record where its id is expected.                     |

Fix the code, or keep it with a comment that gives the reason, such as `// vibe-allow VIBE8701: a failure changes nothing` ([Rules](./ai-agents.md#rules)). The step needs a stable TypeScript 7.1 or later.
