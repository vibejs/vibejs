---
title: Full-stack tutorial
description: Build a users API and a page that lists the users, find a template type error with vibejs check, then build, serve and develop the app.
order: 2
---

# Full-stack tutorial

In this tutorial you add a `users` API to a new app, write a page that lists the users, let `vibejs check` catch a type error in a template, then build and serve the app. It takes about ten minutes. You need Node.js `^24.15.0 || >=26` and pnpm.

New to `.vibe` components? Start with the [interactive tutorial](https://vibejs.org/tutorial) in the browser, then come back here.

Every command and file on this page is run, in this order, by the vibe.js test suite on each change, so the steps work as written.

## 1. Create the app

```sh
pnpm create vibejs my-app
cd my-app
```

The app has three parts: `contracts/` for the API contracts, `server/` for the server and `ui/` for the UI. See [Getting started](./getting-started.md) for the layout and the editor setup.

## 2. Check it

```sh
pnpm vibejs check
```

`vibejs check` runs the type checker on the TypeScript and the `.vibe` templates, the framework rules, a check of the server modules and of the [API contract](./ai-agents.md#contract-changes), the linter, the format check and the tests with coverage. A new app passes with every file fully covered.

## 3. Generate a resource and a component

```sh
pnpm vibejs g resource users --access public
pnpm vibejs g component UserCard
pnpm vibejs contract accept
pnpm vibejs check
```

Each generator writes its files with tests, and registers them where they belong:

- `g resource users --access public` writes the contract `contracts/src/users.contract.ts` with routes to list, get, create, update and remove users, and a server module with a controller, an in-memory service and a test. It adds the module to `server/src/app.module.ts` and the contract to the UI's API client in `ui/src/api.ts`. `--access` says who may call the routes: `public` for this tutorial, or a name such as `user` that a [guard](../server/pipeline.md#guards) grants.
- The same command writes `ui/src/pages/UsersPage.vibe` with a test, and adds the route `/users` to `ui/src/routes.ts`. The page lists the users, and shows when the list loads, is empty or fails. For a page without a resource, `vibejs g page About` writes a heading, a test and the route.
- `g component UserCard` writes `ui/src/components/UserCard.vibe`, a component with a `title` prop, and its test.

`vibejs contract accept` writes the new routes to `contracts.lock.json`. Without it, `vibejs check` reports them, because it fails for each change of the contract that nobody accepted.

A contract declares each route once, with its params, body, response and errors, and both sides are typed from it. The contract of the example todo app looks the same:

<<< @/../examples/todo/contracts/src/todos.contract.ts

The server handles each route of the contract with a typed handler ([Controllers and handlers](../server/handlers.md)), and the UI calls it through a typed client without code generation ([Contracts](../server/contracts.md)). Generators never overwrite your changes: run one again and it skips the files that exist.

## 4. Show the users as cards

The generated page shows the name of each user. Make it show one `UserCard` per user, numbered. First, the test of the page: it mounts the app at `/users` with an API client whose `fetch` gives the answer of each test. Only the first test changes.

```ts [ui/src/pages/UsersPage.test.ts]
import { createMemoryHistory, createRouter } from '@usevibejs/ui/router';
import { flushPromises, mount } from '@usevibejs/ui/testing';
import { expect, it } from 'vitest';
import App from '../App.vibe';
import { API, createApi } from '../api.ts';
import { routes } from '../routes.ts';

/** The app at `/users` with an API whose fetch answers `response`. */
async function render(response: Response) {
  const router = createRouter({ history: createMemoryHistory(), routes });
  await router.push('/users');
  const api = createApi(async () => response);
  const wrapper = mount(App, { plugins: [router], provide: { [API]: api } });
  expect(wrapper.text()).toContain('Loading...');
  await flushPromises();
  return wrapper;
}

it('lists the users at /users', async () => {
  const wrapper = await render(Response.json([{ id: '1', name: 'Ada' }]));
  expect(wrapper.get('h1').text()).toBe('Users');
  expect(wrapper.findAll('.user-card').map((card) => card.text())).toEqual(['1. Ada']);
});

it('says that there are no users', async () => {
  const wrapper = await render(Response.json([]));
  expect(wrapper.text()).toContain('No users yet.');
});

it('shows the code of a failed request', async () => {
  const wrapper = await render(new Response('down', { status: 503 }));
  expect(wrapper.get('[role="alert"]').text()).toBe('UNEXPECTED_RESPONSE');
});
```

Then the page. `useAsync` loads the list when the page mounts, and gives the users in `data` or the failed request in `error` ([Data loading](../ui/data.md)). The new list has a mistake:

```vibe [ui/src/pages/UsersPage.vibe]
<script setup lang="ts">
import { inject, useAsync } from '@usevibejs/ui';
import { API } from '../api.ts';
import UserCard from '../components/UserCard.vibe';

const api = inject(API);
// Loads on mount, and again after a call whose route names this list in `invalidates`.
const { data, error } = useAsync((signal) => api.users.list(undefined, { signal }));
</script>

<template>
  <h1>Users</h1>
  <p v-if="error" role="alert">{{ error.code }}</p>
  <p v-else-if="!data">Loading...</p>
  <p v-else-if="data.length === 0">No users yet.</p>
  <section v-else>
    <UserCard v-for="(user, index) in data" :key="user.id" :title="index + 1" />
  </section>
</template>
```

## 5. Let check find the mistake

```sh exit=1
pnpm vibejs check
```

The check fails. Templates are type-checked like TypeScript, so the type error is reported at its line and column in the `.vibe` file. The page's test fails as well, because the card shows `1`:

```txt
ui/src/pages/UsersPage.vibe:17:61  error  TS2322  Type 'number' is not assignable to type 'string'.
ui/src/pages/UsersPage.test.ts:22:68  error  test-failed  AssertionError: expected [ '1' ] to deeply equal [ '1. Ada' ]
```

`title` is a `string` prop and `index + 1` is a number. Your editor shows the same error while you type. Pass a string:

```vibe [ui/src/pages/UsersPage.vibe]
<script setup lang="ts">
import { inject, useAsync } from '@usevibejs/ui';
import { API } from '../api.ts';
import UserCard from '../components/UserCard.vibe';

const api = inject(API);
// Loads on mount, and again after a call whose route names this list in `invalidates`.
const { data, error } = useAsync((signal) => api.users.list(undefined, { signal }));
</script>

<template>
  <h1>Users</h1>
  <p v-if="error" role="alert">{{ error.code }}</p>
  <p v-else-if="!data">Loading...</p>
  <p v-else-if="data.length === 0">No users yet.</p>
  <section v-else>
    <UserCard v-for="(user, index) in data" :key="user.id" :title="`${index + 1}. ${user.name}`" />
  </section>
</template>
```

```sh
pnpm vibejs check
```

The check passes again, tests and full coverage included.

## 6. Build and serve

```sh
pnpm vibejs build
pnpm start
```

`vibejs build` writes the UI to `ui/dist` and the server to `server/dist/main.js`. `pnpm start` runs that server on port 3000, or on the port in `PORT`. It answers the API and serves the built UI: `/api/health` answers `{"status":"ok"}`, `/api/users` answers the list of users, empty for now, and `/` is the app. A GET that misses a file falls back to `index.html`. Stop it with Ctrl+C. During development, `pnpm dev` still serves the UI with its dev server ([Deploying](../server/index.md#deploying)).

## 7. Develop

```sh
pnpm dev
```

`pnpm dev` serves the UI and the API on one port and prints its URL; open `/users` on it. Keep it running while you work:

- Edit `ui/src/components/UserCard.vibe`, for example its markup: the page updates in place and keeps its state.
- Edit a file under `server/`, for example the service: the server restarts in well under a second and the next request reaches the new code.
- Errors of the build, the browser and the server go to `.vibejs/dev.log`; `pnpm vibejs errors` lists them.

A second `pnpm dev` in the same app reports the running server instead of starting another one.

## Next

- [Routing](../ui/routing.md) and [Testing components](../ui/testing.md) for the UI.
- [Server](../server/index.md) and [Modules and providers](../server/modules.md) for the server.
- [CLI and AI agents](./ai-agents.md) to let a coding agent work on the app with the same commands.
