# Rules of vibejs check

## VIBE8701: Ignored API result

> The result of `{call}` is never read, so a failed request goes unnoticed.

A call of the typed client never throws for an HTTP or network failure. It resolves to `{ ok: true, data }` or `{ ok: false, error }`, so a `try`/`catch` around it catches nothing, and code that does not read the result continues as if the request had succeeded. `vibejs check` reports a call whose result nothing reads: a bare `await`, `void`, an event handler in a template, an unused variable, a `then()` callback without a parameter, a test for truthiness (`if (await call())` is always true), and calls inside `Promise.all()`.

A result counts as read when a property of it is used, or when it is returned, stored or passed to other code. A result of which only the success is used is reported as VIBE8709. A function of the project that returns the result unread is checked where it is called.

### Fix

- Read the result and show the failure: `const r = await {call}; if (!r.ok) error.value = r.error.code;`.
- With several calls, check each result: `const failed = (await Promise.all(calls)).find((r) => !r.ok);`.
- When the failure does not matter, say why on the line before: `// vibe-allow VIBE8701: reason`.

### Example

```ts
async function toggle(id: string) {
  const r = await api.todos.toggle({ params: { id } });
  error.value = r.ok ? undefined : r.error.code;
}
```

## VIBE8702: Failure of useAsync that nobody sees

> Nothing reads the `error` of `{call}`, so a failed request looks like one that is still running.

`useAsync()` puts the data of a request into `data` and a failure into `error`: a failed call of the typed client, or what the function threw. A component that shows only `data` or `loading` stays empty after a failure, and the user cannot tell why.

`vibejs check` reports a `useAsync()` whose `error` nothing reads, in the script or the template. A `console` call alone does not count, because no user reads the console of the browser. When a function of the project returns the whole object, the rule checks the code that calls it.

It reports nothing when the object is passed on as a whole, when another file can read it, and when the function given to `useAsync()` handles its failures itself: it has a `catch`, or it reads the result of its API calls without throwing.

### Fix

- Take `error` from `{call}` and show it, as in `<p v-if="error">Loading failed</p>`.
- Return `error` next to `data` when `{call}` is in a composable.
- When the user does not need to know, say why on the line before: `// vibe-allow VIBE8702: reason`.

### Example

```vue
<script setup lang="ts">
import { inject, useAsync } from '@usevibejs/ui';
import { API } from '../api.ts';

const api = inject(API);
const { data: todos, error } = useAsync((signal) => api.todos.list(undefined, { signal }));
</script>

<template>
  <p v-if="error">{{ error.code }}</p>
  <ul v-else-if="todos">
    <li v-for="todo in todos" :key="todo.id">{{ todo.title }}</li>
  </ul>
  <p v-else>Loading…</p>
</template>
```

## VIBE8703: Address that does not work

> {what}.

The router accepts every string as a path. A path that no route matches shows nothing, or the page of a catch-all route such as `/:pathMatch(.*)*`, so a misspelled link looks right until someone follows it.

`vibejs check` compares the links with the routes in `ui/src/routes.ts`. It reads the `to` of a `RouterLink`, `router.push()`, `replace()` and `resolve()`, the location that a guard returns, `redirect`, and every other value whose type is a location of the router. It follows constants, `computed()`, lists of links and types that are a union of literals. A part that the code does not tell, such as `id` in `` `/todos/${id}` ``, matches everything. In a `redirect`, where the types accept any name, it also checks the route name and its params.

A path without a `/` at the start, such as `to="new"`, does not start at the page that is open: the router reads it as `/new`.

It checks the `href` of an `<a>` too, except for a path that the router does not serve: a file (its last part has a `.`), a path in `ui/public`, a path under `basePath`, a path that the code in `server/src` names, and a link with `download`. When `createWebHistory()` has a base, it does not check `<a>`.

An `<a href>` to a page of the app, and `location.href = '/todos'` in a component, load the whole app again. An `<a>` with `target`, `rel` or a click handler is not reported, and neither is a function that signs somebody in or out or changes the language: there the app has to start again.

Three checks need no route:

- the `src` of a picture, a video or a sound must be a file in `ui/public`, or next to the component when it is relative, such as `../assets/logo.svg`,
- text in a query, `` `/search?q=${text}` ``, needs `encodeURIComponent()`. Values whose names say that they are safe, such as `id` or `page`, are allowed,
- `route.query.q as string` hides that the value is a list when the address has the key twice.

A catch-all route counts as the not-found page when its param is `pathMatch`, `catchAll` or `notFound`, when its name or component says so, or when it redirects. Another catch-all route, such as `/:slug(.*)*` for pages from a CMS, makes every link valid, and so does a route whose path is not a literal. When `createRouter()` gets more than the `routes` of the file, no link is checked.

### Fix

- {fix}.
- Add the route with `vibejs g page <name>`.
- Link by name instead of by path, so that the types check the link.
- When something else serves the path, say what on the line before: `// vibe-allow VIBE8703: reason`.

### Example

```vue
<script setup lang="ts">
import { RouterLink } from '@usevibejs/ui/router';

defineProps<{ id: string }>();
</script>

<template>
  <RouterLink to="/">Todos</RouterLink>
  <RouterLink :to="{ name: 'todo', params: { id } }">Open</RouterLink>
</template>
```

## VIBE8704: Value read once in setup

> `{read}` is read once, when the component is set up, so this value does not follow later changes.

`<script setup>` and the body of a composable run once per component. A ref, a prop or the route that they read gives its value at that moment. When the value goes into the template or into a function that runs later, the page keeps the first value: `const id = route.params.id` still has the old id after a navigation from `/todos/1` to `/todos/2`.

`vibejs check` reports the read when the value, or a value made from it,

- is shown in the template,
- is used in a function that runs later: an event handler, `computed()`, `watch()`, the function of `useAsync()` or of another composable,
- is returned by a composable or given to `provide()`,
- is an option of a composable that takes a ref or a getter, such as the key of a query.

It does not report a value that is meant to be the first one: the argument of `ref()`, `reactive()` or a composable that takes a plain value, an option or a constant whose name starts with `initial`, `default`, `original`, `previous` or `old`, and a value that a function compares with the current one. A function given to `onMounted()` or `onUnmounted()` is not reported either.

### Fix

- Wrap it in `computed()`, and read it with `.value` in the script.
- Read the source where the value is needed, in the function or in the template.
- Give a composable the ref itself or a getter.
- To keep the first value on purpose, say so in the name, such as `initialName`.

### Example

```vue
<script setup lang="ts">
import { computed } from '@usevibejs/ui';

const props = defineProps<{ user: { name: string } }>();
const name = computed(() => props.user.name.trim());
</script>

<template>
  <p>{{ name }}</p>
</template>
```

## VIBE8705: Declared error that never comes

> The route of {handler} declares the error `{error}`, but the handler {problem}.

A route declares each error code that it can answer with, and the client handles those codes. `vibejs check` looks for the code in the handler, in the functions and services that it calls, in the error classes that they create, and in the guards, interceptors and filters around it. When the code is in none of them, the failure is not handled, or the client gets something else: an error that is not an `HttpError` and that no filter turns into one is a 500 `INTERNAL_ERROR`. The same holds for a `new HttpError()` with a status that the contract does not declare for the code.

Nothing is reported when the check cannot read all of that code, for example because it calls a function through an interface.

### Fix

- Answer with the code where the failure happens: `return item ?? ctx.fail('{error}')`.
- When a service throws its own error class, add a filter that turns it into `new HttpError(status, '{error}')`, with the status from the contract, and apply it with `@UseFilters()` or in the `filters` of `appOptions`.
- When the route cannot fail that way, remove `{error}` from its `errors`.
- When the check is wrong, say why on the line before `@Handle()`: `// vibe-allow VIBE8705: reason`.

### Example

```ts
@Handle(todos.remove)
remove(ctx: Ctx<typeof todos.remove>): void {
  if (!this.todos.remove(ctx.params.id)) ctx.fail('TODO_NOT_FOUND');
}
```

## VIBE8706: Plugin, guard or module that nothing uses

> The {kind} `{name}` is created but never attached, so the app runs without it.

A plugin works only after `app.use()`, a middleware only in the options of the server, a guard only on a route or for the whole app, and a module only in the `imports` of another one. Without that step the code is complete, its own tests pass, and the app has no login check, no CORS headers or no routes of that module.

`vibejs check` knows these things by their types: plugins, server middleware, navigation guards, guards, interceptors, exception filters and modules. It reports

- a call whose result is one of them and that nothing takes, such as `cors({ origin });` on a line of its own, also `UseGuards(AuthGuard);` without the `@`,
- a variable, a function or a class that nothing uses,
- an export that no other file of the project names, not counting test files. A function that returns such a thing counts too,
- a guard, an interceptor or a filter that is only in `providers` or `exports`: a module can then inject it, but it checks no request,
- a method of a server class that is named like a lifecycle hook, such as `onModuleStart()`, but is none of the four that the server calls.

It reports nothing when the package of the file has `exports` in its `package.json`, because another package can use it, when some file imports the whole module as `* as name` or with `import()`, for a default export, and for a call that also gets the app or keeps its result by itself.

### Fix

- Attach it: {attach}.
- Remove `{name}` when the app does not need it.
- When something outside of the project uses it, say what on the line before: `// vibe-allow VIBE8706: reason`.

### Example

```ts
import { cors, type AppOptions } from '@usevibejs/server';

export const appOptions: AppOptions = {
  basePath: '/api',
  middleware: [cors({ origin: 'https://example.com' })],
};
```

## VIBE8707: Form that reloads the page

> Nothing prevents the submit after `@{event}`, so the browser loads the page again and the input is lost.

The browser answers the submit of a form by loading the address in `action`, or the same page when there is none. In an app with a client router that restarts the app: the state and the input are gone, often before the request of the handler is sent. The `.prevent` modifier stops it.

`vibejs check` reports a `<form>` with a `@submit` handler that does not take the event, and a `<button>` with a `@click` handler in a form without a `@submit` handler, because a button without `type="button"` submits its form. It reports neither when a handler takes the event, as `submit` of `@usevibejs/form` does, because the handler can prevent the submit itself. A form with an `action` or with `method="dialog"` is not reported.

### Fix

- Add the modifier: `@{event}.prevent`.
- Give a button that must not submit the form `type="button"`.
- When the handler prevents the submit itself, give it the event, as in `@{event}="save($event)"`.
- When the browser must send the form, set its `action`.

### Example

```vue
<script setup lang="ts">
import { ref } from '@usevibejs/ui';

const title = ref('');
function add() {
  title.value = '';
}
</script>

<template>
  <form @submit.prevent="add">
    <input v-model="title" />
    <button>Add</button>
  </form>
</template>
```

## VIBE8708: Ref object in a condition

> `{expression}` is a ref object, not its value, so a condition on it always has the same result.

A ref is an object, so it is always truthy and never `null` or `undefined`. A template reads a top-level ref by its value, but not a ref inside another object: after `const users = useAsync(load)`, `v-if="users.loading"` tests the ref and is always true. In a script every ref needs `.value`.

`vibejs check` reports a ref in `v-if`, `v-else-if`, `v-show` and the object of a `:class`, in `if`, `while` and `for`, with `!`, `&&`, `||`, `??` and `?:`, in a comparison with `null` or `undefined`, in `Boolean()` and in the callback of an array method such as `filter()`. A value that is not always a ref, such as `Ref<boolean> | undefined`, is not reported.

### Fix

- Read the value: `{expression}.value`.
- In a template, destructure the object in `<script setup>` and use the ref by its name, as in the example below.

### Example

```vue
<script setup lang="ts">
import { useAsync } from '@usevibejs/ui';

const { data, error, loading } = useAsync(async () => 'done');
</script>

<template>
  <p v-if="loading">Loading…</p>
  <p v-else-if="error">Failed.</p>
  <p v-else>{{ data }}</p>
</template>
```

## VIBE8709: Failure of an API call that nobody sees

> When `{call}` fails, nothing tells the user.

The code uses the result only when the request succeeded. `if (r.ok) list.push(r.data)` without an `else` does nothing after a failure: the page stays as it is, and the user cannot tell a request that failed from one that is still running or that saved the input.

`vibejs check` reports a call when every use of its result handles only the success. These do nothing for the user, so they do not count as handling the failure:

- no `else`, or an empty branch,
- `if (!r.ok) return;` alone, when the function returns no value: it ends without a sign,
- a `console` call alone, because only a developer with open tools reads the console of the browser. In a project without DOM types, such as a server, the console is where failures go, and a log counts,
- a `throw` that the `catch` around it drops or only logs.

The failure counts as handled when a branch for it does anything else, when `r.error` is read for more than a log, when the result or a value made from `r.ok` is returned, stored or passed on, and when the success is noted in a local variable, as in `if (r.ok) saved++`. What the code then does with that value is not checked.

### Fix

- Show the failure: `if (!r.ok) error.value = r.error.code;`.
- Return the result of `{call}`, so that the caller can show the failure.
- When the user does not need to know, say why on the line before: `// vibe-allow VIBE8709: reason`.

### Example

```ts
async function add() {
  const r = await api.todos.create({ body: { title: title.value } });
  if (!r.ok) {
    error.value = r.error.code;
    return;
  }
  todos.value.push(r.data);
}
```

## VIBE8710: State that all visitors share

> The server creates `{name}` once for all visitors, and {change} changes it, so one visitor can see the data of another.

A server that renders pages loads each module once and uses it for every request. A `ref()` at the top level of a module is therefore one value for all visitors: when the page of one visitor writes a name or a cart into it, the next page can show it to somebody else. In the browser and in a test there is only one visitor, so everything looks right.

`vibejs check` reports this in a project with `entry-server.ts`, in the files that it imports, directly or through other files. It reports a value at the top level of a module

- made by `ref()`, `shallowRef()`, `reactive()` or `shallowReactive()`, when a function changes it,
- in a `let`, a `Map`, a `Set`, an array or an object, when a function writes data into it,
- made by a function or a class of the project, when that one keeps such state, as in `export const cart = createCart()`,
- that belongs to one page: `createApp()`, `createRouter()`, `createMemoryHistory()`, `createHead()` and `new QueryClient()`.

A value that nobody changes is free, such as a dictionary. So is a change that runs while the modules load, or only in the browser: in `onMounted()` and the other hooks that a server render skips, in a listener of a template, and in a function that only these call. A counter in a `let` and a function that keeps its own results are not reported either.

### Fix

- Create `{name}` for each request: put it into a function such as `createCart()`, and call `app.provide()` with its result where `entry-server.ts` and `main.ts` create the app.
- Create it in the component when only this component and its children need it.
- When it holds nothing of a visitor, say why on the line before: `// vibe-allow VIBE8710: reason`.

### Example

```ts
import { ref, type InjectionKey, type Ref } from '@usevibejs/ui';

export interface Session {
  user: Ref<string | undefined>;
}
export const SessionKey: InjectionKey<Session> = Symbol('session');

// entry-server.ts and main.ts: createApp(App).provide(SessionKey, createSession())
export const createSession = (): Session => ({ user: ref() });
```

## VIBE8711: Change that the screen does not show

> {what}.

`shallowRef()` tracks only the assignment of `.value`. A change inside of that value, such as `rows.value[0].done = true` or `rows.value.push(row)`, updates nothing. The `data` of `useAsync()` is such a ref too. A copy of the list, `rows.value = [...rows.value]`, shows an added row, but a row whose item is still the same object keeps what it shows. An object that is not reactive at all, such as `const state = { open: false }` in a component, never updates the template.

The data is right when a test reads it, so only the page is wrong. `vibejs check` follows variables, `v-for`, `computed()`, callbacks such as `rows.value.forEach((row) => …)` and the parameters of functions in the same file. It reports a change when no code around it assigns a new value or calls `triggerRef()`. It looks only at plain data: an object with functions, such as the instance of a chart, can update itself.

The rule also reports a change of data that belongs to other code:

- of a prop: the parent holds the data, and it gets no event, so nothing saves the change,
- of its source in a `computed()`: `rows.value.sort()` sorts the list for everybody, `toSorted()` makes a copy,
- of the list that a `computed()` made, which the next run throws away,
- of a `Date`, `URLSearchParams`, `Headers` or `FormData` in a ref: no ref looks into them,
- of an object of a module that is the start value of a ref, such as `ref(emptyForm)`: the next component starts with what this one typed. Use a function that returns a new object.

### Fix

- {fix}.
- Use `ref()` instead of `shallowRef()`: it tracks changes at any depth.
- When the page does not need the change, say why on the line before: `// vibe-allow VIBE8711: reason`.

### Example

```ts
import { shallowRef } from '@usevibejs/ui';

const rows = shallowRef([{ id: 1, done: false }]);
export const finish = (id: number) => {
  rows.value = rows.value.map((row) => (row.id === id ? { ...row, done: true } : row));
};
```

## VIBE8712: Another field where an id is expected

> `{expression}` is passed as `{wanted}`, but the id of that record is `{id}`.

An id and a title are both strings, so the types accept one in place of the other. The request then fails with "not found", or it reaches another record.

`vibejs check` looks at arguments whose parameter is named `id` or ends in `Id`, and at the `params` of a route. It reports a field of an object that has an id of the same type. Fields that often identify a record, such as `slug`, `key`, `code` and names that end in `Id`, are allowed. It does not see a value that was copied to a variable first.

### Fix

- Pass the id: `{id}`.
- When this field does identify the record, say why on the line before: `// vibe-allow VIBE8712: reason`.

### Example

```ts
interface Todo {
  id: string;
  title: string;
}
declare function remove(id: string): Promise<void>;

export const onRemove = (todo: Todo) => remove(todo.id);
```

## VIBE8713: Setting of a new app that is missing

> `{file}` does not have {names}. A new app has it, and without it `vibejs check` misses the mistakes that it finds.

`vibejs check` runs `tsc`, `oxlint` and Vitest with the settings of your app. `create-vibejs` writes these settings once, so an app that is older than a check does not have it. This warning names what is missing. It does not fail the check.

- The lint rules find an empty `catch`, a parameter that nobody uses, a `map()` without `return`, `||` that loses a `0`, a loop that ends in its first round and a test in a comment, among others.
- `noFallthroughCasesInSwitch` finds a `case` without `break`.
- `requireAssertions` fails a test in which no `expect()` ran. `restoreMocks` ends a spy with its test.

### Fix

- In `{file}`, {fix}.
- To decide against one, write it with `"off"` or `false`. The warning ends.

## VIBE8714: Data of one request kept for the next

> `{target}` keeps data of this request. {where} answers all requests, so the next one can get the data of another user.

The server makes one instance of a service, a controller or a guard, and one copy of the variables of a module. All requests use them, also at the same time. A value from `ctx`, or from a parameter that got it, belongs to one request only. With one user in development everything looks right.

`vibejs check` follows the values of `ctx` into the functions that a handler calls. A field that keeps many values by a key, such as a `Map`, is right, and so is a list that grows.

### Fix

- Pass the value on as an argument, or keep it in a `const` inside the method.
- Put what guards find out about the caller into `ctx.state`.
- To keep values between requests, use a `Map` with the id of the user or the record as the key.
- When all users share this one value on purpose, say why on the line before: `// vibe-allow VIBE8714: reason`.

### Example

```ts
export class Greeter {
  greet(name: string): string {
    const text = `Hello ${name}`;
    return text;
  }
}
```

## VIBE8715: Text of a user as code, pattern or address

> `{expression}` can be any text, and it becomes a part of {place}. {harm}. Fix: {fix}.

Whoever fills a field, sends a request or makes a link decides what the text is. That is harmless as text. In a statement, in HTML, in a command, in a pattern or in an address it decides what the program does.

`vibejs check` follows `ctx` on the server, and the address of the page and the fields of `v-model` in components. A text that the function tests first is left alone, such as in `if (!HOSTS.includes(url.hostname)) …`. An SQL statement and a shell command are reported with every value that is not written in the code, wherever it comes from.

### Fix

- Do what the message says for this place. The value then stays a value.
- When only fixed values are possible, give the variable a type that lists them, such as `'name' | 'created'`.
- When the text is right as it is, say why on the line before: `// vibe-allow VIBE8715: reason`.

### Example

```ts
interface Database {
  prepare(sql: string): { get(...values: string[]): unknown };
}

export const findUser = (db: Database, name: string) =>
  db.prepare('SELECT * FROM user WHERE name = ?').get(name);
```

## VIBE8716: Input without a limit

> {problem} {harm}. Fix: {fix}.

People type what you expect. Scripts do not: they send a comment of a million characters, a price of -5, or the text `ten` where the address holds a number. The types say `string` and `number` for these too, so only a limit in the code can refuse them.

`vibejs check` reports, in the contract of the app, each text and list of a body without a largest length, each number without a smallest and a largest value, and each part that takes or answers anything. In the code it reports a `fetch()` of the server without an end, a number from the address that nothing checks, and a pattern that a short text can block. Limits that the schema cannot describe, such as `v.check()`, count as limits. A contract that is not in the code of the app, such as one of a library, is left alone.

### Fix

- Text: `v.pipe(v.string(), v.maxLength(500))`, or `z.string().max(500)`.
- List: `v.pipe(v.array(Item), v.maxLength(100))`, or `z.array(Item).max(100)`.
- Number: `v.pipe(v.number(), v.minValue(0), v.maxValue(1_000_000))`, or `z.number().min(0).max(1_000_000)`.
- `v.any()`, `v.unknown()` and `v.looseObject()`: name the fields. The server removes every field that the schema does not name, from a body and from an answer.
- When there is a reason for no limit, write it on the line before: `// vibe-allow VIBE8716: reason`.

### Example

```ts
import * as v from 'valibot';

export const CreateTodo = v.object({
  title: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
  priority: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(5)),
});
```

## VIBE8717: Weaker setting without a reason

> {problem} {harm}. Fix: {fix}. When you want it like this, say why on the line before: `// vibe-allow VIBE8717: reason`.

The defaults of vibe.js protect the app: cookies that scripts cannot read, answers that hold only the fields of the contract, addresses that a client cannot forge. Each of them can be changed, and sometimes that is right. The change is one short line, everything still works, and nobody notices what is open now. A reason next to it shows that it is a decision.

`vibejs check` reports the options that turn a protection off, and code with the same effect: a secret with a default value, `Math.random()` for an id or a token on the server, a password in the log, a GET route that removes data, an app that listens without `enableShutdownHooks()`, `trustHtml()` around a plain field of some data, a guard that never refuses, and the text of an internal error in an answer.

### Fix

- Do what the message says. The app then keeps the protection.
- When the weaker setting is right here, write the reason on the line before.

### Example

```ts
import type { RequestContext } from '@usevibejs/server';

export function setTheme(ctx: RequestContext, theme: 'light' | 'dark') {
  // vibe-allow VIBE8717: the page reads the theme before the first paint, and it is no secret
  ctx.cookies.set('theme', theme, { httpOnly: false });
}
```

## VIBE8718: Error that reaches nobody

> {problem} {harm}. Fix: {fix}.

An error is useful when a person, a log or a test gets it. Some code looks like error handling and ends the error: a hook that says "done", a `catch` that takes more than it should, a promise that nobody holds, an answer whose status nobody reads. The page then looks right while the work failed.

`vibejs check` reports `onErrorCaptured()` that returns `false` and ignores the error, `ctx.fail()` and `new HttpError()` inside a `try` whose own `catch` takes everything, an `async` function for `forEach()`, and the body of a `fetch()` that is read without a look at `ok` or `status`.

### Fix

- Do what the message says for this place.
- When nobody needs to know, say why on the line before: `// vibe-allow VIBE8718: reason`.

### Example

```ts
export async function removeAll(ids: string[], remove: (id: string) => Promise<void>) {
  await Promise.all(ids.map((id) => remove(id)));
}
```

## VIBE8719: The screen does not follow a change

> {what}.

The page follows what it reads from a ref, a prop, `reactive()` or the route. Everything else can change without the page knowing it, so the page looks right at first and stays that way. `vibejs check` reports

- a plain `let` of a component that the template shows and a function changes,
- a `computed()` that reads the clock, the storage or the state of the browser window, which tell nobody that they changed,
- in the function of `useAsync()` and `watchEffect()`, a ref or a prop that is read only after the first `await`: only what the function reads before it starts it again,
- `watch(form, …)` without `deep` when the file changes fields of `form.value` and never gives it a new object,
- `watch(source, …)` whose only work is to fill a ref that starts empty: it runs after the first change, not at the start,
- `element.textContent = …` on an element whose content the template writes. The template keeps its own text nodes, so its next value goes nowhere.

### Fix

- {fix}.
- When the page is right as it is, say why on the line before: `// vibe-allow VIBE8719: reason`.

### Example

```vue
<script setup lang="ts">
import { computed, onScopeDispose, onMounted, ref } from '@usevibejs/ui';

const props = defineProps<{ start: number }>();
const now = ref(props.start);
const seconds = computed(() => Math.round((now.value - props.start) / 1000));

let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now();
  }, 1000);
});
onScopeDispose(() => clearInterval(timer));
</script>

<template>
  <p>{{ seconds }} seconds</p>
</template>
```

## VIBE8720: Something started never ends

> {what}.

A component comes and goes while the app stays open. What it starts outside of itself goes on until code stops it: an interval, a listener on `window` or `document`, a connection. Each visit of the page adds one more. The same holds for a watcher: each change starts a new run, and nothing stops the run before it, so an old timer still fires and a slow old answer can replace the new one.

A service lives as long as the app, and its interval goes on after `app.close()`.

`vibejs check` looks at components and at composables, functions named `useX`. In a class with a decorator, such as `@Injectable()`, it looks only for intervals; one with `.unref()` does not hold the process and is not reported. It reports an interval, a listener, an observer or a connection when its file has no code that stops it, and a watcher that starts a timer or shows an answer without `onCleanup`. It also reports an `onMounted()` that loads by a prop: it loads once, so it shows the old record when the prop changes.

### Fix

- {fix}.
- When it has to go on, say why on the line before: `// vibe-allow VIBE8720: reason`.

### Example

```vue
<script setup lang="ts">
import { ref, useAsync, watch } from '@usevibejs/ui';

const { id } = defineProps<{ id: string }>();
const { data } = useAsync((signal) =>
  fetch(`/api/users/${id}`, { signal }).then((response) => response.text()),
);

const text = ref('');
const query = ref('');
watch(text, (value, _old, onCleanup) => {
  const timer = setTimeout(() => {
    query.value = value;
  }, 300);
  onCleanup(() => clearTimeout(timer));
});
</script>

<template>
  <input v-model="text" aria-label="Search" />
  <p>{{ data }} {{ query }}</p>
</template>
```

## VIBE8721: Prop or event that nobody uses

> {what}.

The types of a component are a promise to its parent. A parent that passes a declared prop gets no error, and neither does one that listens to a declared event. When the component never reads the prop or never emits the event, nothing happens, and nothing says so.

`vibejs check` looks at the types that the file of the component declares. A component that hands on all its props, with `v-bind="props"` or `toRefs(props)`, uses each of them, and so does one that gives its `emit` to another function.

### Fix

- {fix}.
- When the prop has to be accepted and ignored, say why on the line before: `// vibe-allow VIBE8721: reason`.

### Example

```vue
<script setup lang="ts">
const { label } = defineProps<{ label: string }>();
const emit = defineEmits<{ remove: [] }>();
</script>

<template>
  <button type="button" @click="emit('remove')">{{ label }}</button>
</template>
```

## VIBE8722: Code that the page shows as text

> {problem}. {fix}.

A template replaces only what is between `{{` and `}}` in a text, and the value of a bound attribute such as `:title`. Everything else is text: `title="{{ name }}"`, `<p>{name}</p>` and a line that starts with `//` appear on the page as they are written.

`vibejs check` also reports a value without a text of its own, such as an object, a function, a promise or a date in `{{ }}`: these are type errors, because the types know the value.

It reports an invisible character that changes the direction of the text too. With one, an editor shows other code than the program runs.

### Fix

- Write two braces around a value in a text, and bind an attribute: `:title="name"`.
- Write a comment of a template as `<!-- … -->`.
- Put code that the page is meant to show in a `<code>`, a `<pre>` or an element with `v-pre`.

## VIBE8723: Handler, key or attribute that never works

> {problem}. {fix}.

The code is valid, but the browser or the framework does nothing with it, so the app looks finished and one part of it does not react. `vibejs check` reports:

- a handler that only names a function or computes a value, as `@click="() => save"`
- `preventDefault()`, `stopPropagation()` and `currentTarget` after an `await`
- a template ref that is read before its element is on the page
- a `:key` that is new each time, and the same `id` in each row of a `v-for`
- a boolean attribute with the value "false", and `min` above `max`
- a field with `:value` or `:checked` whose changes nothing reads
- a `<select>` whose first value no option has
- a button without `type` that has its own handler and submits the form too
- an element with a hyphen in its name that nothing defines

### Fix

- Follow the message: it names what the browser does and what to write.
- When the code is right as it is, write the reason in an exception: `<!-- vibe-allow VIBE8723: reason -->`.

## VIBE8724: Control without a name or a key

> {problem}. {fix}.

Somebody who uses a screen reader hears the name and the role of each control, and somebody who uses the keyboard reaches it with Tab. The browser knows both for a `<button>`, a link and a field with a label. It does not for a `<div>` with a click handler, a button with only an icon, or a field with only a `placeholder`.

`vibejs check` compares the template with WAI-ARIA and the HTML standard. It reports:

- an image, link, button, heading, field or frame without a name, and a label without a field
- a click handler on an element that takes no key, and a mouse handler without its focus handler
- a role, an `autocomplete` value or an input type that does not exist, and a role without the state it needs
- an id in `for` or `aria-*` that no template has
- `aria-hidden` on an element that takes the focus, a `tabindex` above 0 and `accesskey`
- a film without captions, sound that starts by itself, and an `index.html` without `lang`

An element with `v-bind="attrs"` is reported only for what it writes itself, and content that a component renders counts as a text.

### Fix

- Use the element that does the work: `<button type="button">` for an action, `<a href>` for a place.
- Name a control with a text, a `<label>` or `aria-label`.
- Give both elements the same id with `useId()`.

## VIBE8725: Code without an effect

> {problem}. {fix}.

The code runs and does nothing, or it asks a question whose answer is always the same. The types are right, so only the wrong result shows it. `vibejs check` reports:

- the result of `filter()`, `trim()`, `toSorted()` and other methods that change nothing, when nobody uses it
- the same code in both branches of a condition
- an array, a `Map` or a `Set` as a condition, which is true also when it is empty
- a comparator that never returns a negative number, and `indexOf() > 0`
- `Object.keys()` or `JSON.stringify()` of a `Map`, a `Set`, `Headers`, `FormData` or `URLSearchParams`
- `new URLSearchParams()` with a whole address, and `url.protocol === 'https'` without the colon
- a local date read from a text such as '2026-01-01', which is midnight in UTC
- a setter that hides the getter of its base class, an async `[Symbol.dispose]()`, and the shared memory behind a `Buffer`

### Fix

- Follow the message: it names what the code does and what to write.
- When a call is only there to read a reactive value, write `void` before it.

## VIBE8790: Exception without a rule or a reason

> A `vibe-allow` exception needs a rule code and a reason.

An exception turns off one rule of `vibejs check` for the next line. The reason tells the next reader why the code is right as it is, so an exception without one suppresses nothing. In a template it is an HTML comment before the element or interpolation, and covers the whole start tag.

### Fix

- Write `// vibe-allow VIBE8701: reason`, or `<!-- vibe-allow VIBE8701: reason -->` in a template.
- Remove the comment and fix the code below it.

## VIBE8791: Unused exception

> This exception suppresses no {code} error.

The next line, or the start tag that follows the comment in a template, has no error of this rule. The code was fixed or moved, or the comment is not directly before it.

### Fix

- Remove the comment when the code below it is fixed.
- Move the comment to the line before the one that `vibejs check` reports.
