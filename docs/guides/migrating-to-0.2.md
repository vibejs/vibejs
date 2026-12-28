---
title: Migrating to 0.2
description: The breaking changes of vibe.js 0.2 and the new rules of vibejs check, with the code to change.
---

# Migrating to 0.2

Update all `@usevibejs/*` packages of the framework together, TypeScript to 7.1 or later and Vite to 8.3.7 or later. Then follow the sections in this order: add `access` and `invalidates` to the contracts with the [script](#every-route-declares-its-access), fix what `pnpm vibejs check` reports, and write the [lock file](#the-contract-has-a-lock-file) at the end.

`vibejs check` reports most places that this page describes. It cannot report the ones in [Changes that the check does not report](#changes-that-the-check-does-not-report).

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

3. Run `vibejs check`. It reports every route that is not public and has no guard for its access ([VIBE9309](/errors/VIBE9309)). Add the name to its guard, add the missing guard, or declare the route `'public'` when everyone may call it. It also reports a public route that has such a guard on its handler ([VIBE9313](/errors/VIBE9313)): one of the two is wrong.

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

## Packages with .vibe files

A package in `node_modules` that ships `.vibe` files must say so in its `package.json`:

```json
{ "vibejs": { "sfc": true } }
```

Without it, the build fails with [VIBE4903](/errors/VIBE4903), and the type check with [VIBE6003](/errors/VIBE6003). This is a change for the author of the package. An app needs a version of the package that has the field. Files that a tool copied into the app are not affected.

## The app step loads the server

`vibejs check` has a step `app`, which loads `server/src/app.module.ts` ([Module graph](./ai-agents.md#module-graph)). An app that passed the check with 0.1 can fail here:

- Top-level code that needs an environment variable fails on a machine without it ([VIBE8501](/errors/VIBE8501)). Pass such settings [as a function](./extending.md#configurable-modules).
- A controller or module that is not part of the app is [VIBE8505](/errors/VIBE8505). Import it or delete it.
- Three mistakes also stop the server now: a handler method with the name of another route ([VIBE9310](/errors/VIBE9310)), a module that needs `forRoot()` and is imported without it ([VIBE9311](/errors/VIBE9311)), and two global modules that export the same token ([VIBE9312](/errors/VIBE9312)).

## Templates

The compiler or the type check reports these places:

- A template unwraps a ref that it reads from an import. Remove the `.value`: `{{ count.value }}` becomes `{{ count }}`.
- A template that writes to a plain `let` is the error [VIBE2512](/errors/VIBE2512). Hold the value in a `ref()`.
- `v-model.number`, and `v-model` on `<input type="number">`, give `undefined` for a field that is empty or holds no number. They used to give the text. Let the type of the ref allow it, `ref<number>()` or `ref<number | undefined>(0)`, and check the value before you send it.
- A number as a `:style` length, such as `{ width: 100 }`, is a type error. Write the unit: `{ width: '100px' }`.

## Values in a template have a text

`{{ }}`, `v-text` and the template strings of a template take text, numbers, booleans and values with a text of their own. Other values are the type error TS2345, whose last part says what to write:

| Before                              | After                                                        |
| ----------------------------------- | ------------------------------------------------------------ |
| `{{ todo }}`                        | `{{ todo.title }}`                                           |
| `{{ tags }}`                        | `{{ tags.join(', ') }}`                                      |
| `{{ todo.due }}` with a `Date`      | `{{ todo.due.toLocaleDateString('en') }}`                    |
| `{{ count && 'Some' }}`             | `{{ count > 0 ? 'Some' : '' }}`                              |
| ``:to="`/todos/${id}`"``, no id yet | `v-if="id"` on the element, or a default as in `${id ?? ''}` |

`ref()` without a value holds `undefined`, no longer `any`: write `ref<Todo>()`.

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
| [VIBE8722](/errors/VIBE8722) | Code that the page shows as text, as in `title="{{ name }}"`.           |
| [VIBE8723](/errors/VIBE8723) | A handler, a key or an attribute that never works.                      |

Fix the code, or keep it with a comment that gives the reason, such as `// vibe-allow VIBE8701: a failure changes nothing` ([Rules](./ai-agents.md#rules)). The step needs a stable TypeScript 7.1 or later.

## Changes that the check does not report

Search your code for these. Nothing fails before the code runs.

UI:

- `inject(key)` without a default [throws](#inject-throws-without-a-provider) when nothing provides the key.
- A binding whose name is a DOM property sets the property, no longer an attribute: `:hidden="false"` shows the element, and `:innerHTML` sets the content. Write `.attr`, as in `:name.attr="value"`, when you need the attribute.
- A form ignores a submit while the promise of its `submit` handler runs. A handler that may run twice at a time returns no promise: `@submit.prevent="void send()"`.
- A checkbox, radio button or `<select>` with `:checked` or `:value` shows that state again after its `@change` handler. Write `:checked.attr` for a start value that the user changes and only the browser keeps.
- A relative address in a template, such as `<img src="./logo.svg">`, is a file next to the component. For an address that the browser resolves against the page, write a binding: `:src="'./logo.svg'"`.
- `useHead({ title })` replaces the `<title>` of `index.html`. It used to add a second one.
- A rejection in an async event handler or lifecycle hook reaches `onErrorCaptured` and `app.config.errorHandler`. It used to be an unhandled rejection of the page.
- An API call with `''`, `.` or `..` as a path param throws [VIBE9091](/errors/VIBE9091) and sends nothing.

Server rendering:

- `onBeforeMount`, `onMounted`, `onBeforeUnmount` and `onUnmounted` run only in the browser. Stop what setup starts with `onScopeDispose()`, which also runs on the server.
- An error of a component that no `onErrorCaptured` hook handles rejects the render, and the app falls back to the single-page app.
- A rendered page is sent with `Cache-Control: private, no-store`. To cache a page, return your own `cache-control` header from `render()`.

Server:

- `TRACE` requests, and `CONNECT` and `TRACK`, no longer reach middleware, because their body cannot be limited. They still get the answer of the router. A middleware that logs or counts every request does not see them.
- `next()` in middleware no longer rejects when a later middleware throws. It resolves to the problem response. Check the status of the response instead of a `catch`.
- `bodyLimit` applies to every request body, also to one that middleware or a handler reads itself.
- `filename` of an upload is only the last part of the path, and `''` when the client sent no name.
- `app.close()` closes connections that are still busy after `shutdownTimeout`.
