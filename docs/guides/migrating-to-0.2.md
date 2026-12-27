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

## New rules in vibejs check

`vibejs check` has a step `rules`, which reports code that fails without a message. Each finding is an error, so an app that passed the check with 0.1 can fail now:

| Code                         | Reports                                                                 |
| ---------------------------- | ----------------------------------------------------------------------- |
| [VIBE8701](/errors/VIBE8701) | The result of an API call that nothing reads.                           |
| [VIBE8702](/errors/VIBE8702) | A `useAsync()` whose `error` nothing reads.                             |
| [VIBE8703](/errors/VIBE8703) | A link to a page that the app does not have.                            |
| [VIBE8704](/errors/VIBE8704) | A ref, prop or route value that setup copies once.                      |
| [VIBE8705](/errors/VIBE8705) | An error code that a route declares and its handler never answers with. |
| [VIBE8707](/errors/VIBE8707) | A form submit that loads the page again.                                |
| [VIBE8708](/errors/VIBE8708) | A ref object in a condition instead of its value.                       |
| [VIBE8709](/errors/VIBE8709) | An API result whose failure nobody sees.                                |

Fix the code, or keep it with a comment that gives the reason, such as `// vibe-allow VIBE8701: a failure changes nothing` ([Rules](./ai-agents.md#rules)). The step needs a stable TypeScript 7.1 or later.
