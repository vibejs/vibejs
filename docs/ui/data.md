---
title: Data loading
description: Load data with useAsync, keep it in sync with the route, abort stale requests, show typed failures and share state between components.
---

# Data loading

`useAsync()` from `@usevibejs/ui` loads data in a component and keeps it current. Together with the typed API client, every request is aborted when it is no longer needed, and both the data and the failure are typed.

## useAsync

`useAsync(fn)` calls `fn(signal)` right away and returns four values:

- `data`: a ref with the value that the last run resolved to, or `undefined` before the first one finished. For a call of the API client it holds the response data.
- `error`: a ref with the failure of the last run, or `undefined`: a failed request of the API client, or what `fn` threw.
- `loading`: a ref that is `true` while a run is in progress.
- `refresh()`: runs `fn` again on demand; the promise resolves once that run is over and never rejects.

The todo page of the example app loads one todo by the id in the URL:

<<< @/../examples/todo/ui/src/pages/TodoPage.vibe

`API` is the injection key under which the app provides its client.

`loading` and `refresh()` show progress and load again on demand:

```vibe
<script setup lang="ts">
import { useAsync } from '@usevibejs/ui';

const { data, error, loading, refresh } = useAsync(async (signal) => {
  const res = await fetch('/api/health', { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as { status: string };
});
</script>

<template>
  <p v-if="loading">Loading…</p>
  <p v-else-if="error">The server does not answer.</p>
  <p v-else>Status: {{ data?.status }}</p>
  <button type="button" :disabled="loading" @click="refresh()">Reload</button>
</template>
```

## Tracking and reruns

`fn` runs again when a reactive value that it read **before its first `await`** changes. Above, `route.params.id` is read synchronously, so moving from `/todos/1` to `/todos/2` loads the new todo while the page stays on screen. A value read after an `await` is not tracked: read every input first, then await.

```vibe
<script setup lang="ts">
import { ref, useAsync } from '@usevibejs/ui';

const query = ref('');
const page = ref(1);

const { data: names, error } = useAsync(async (signal) => {
  const input = new URLSearchParams({ q: query.value, page: String(page.value) }); // tracked
  const res = await fetch(`/api/search?${input}`, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as string[];
});
</script>

<template>
  <input v-model="query" />
  <button type="button" @click="page++">Next</button>
  <p v-if="error">The search failed.</p>
  <ul v-else>
    <li v-for="name in names" :key="name">{{ name }}</li>
  </ul>
</template>
```

## After a change

A route that changes data names the reads that it makes stale in its contract, with [`invalidates`](../server/contracts.md#stale-reads). After a successful call of such a route, `fn` runs again when it called one of the named routes. Here `create` makes `list` stale:

```ts [api.ts]
import { createClient, defineContract, get, post, type Client } from '@usevibejs/contract';
import type { InjectionKey } from '@usevibejs/ui';
import * as v from 'valibot';

const Todo = v.object({ id: v.string(), title: v.string() });
const todos = defineContract('/todos', {
  list: get('/', { access: 'public', response: v.array(Todo) }),
  create: post('/', {
    access: 'public',
    invalidates: ['list'],
    body: v.object({ title: v.pipe(v.string(), v.maxLength(200)) }),
  }),
});
const contracts = { todos };

export const API: InjectionKey<Client<typeof contracts>> = Symbol('api');
export const api = createClient(contracts, { baseUrl: '/api' });
```

An event handler only makes the change:

```vibe
<script setup lang="ts">
import { inject, ref, useAsync } from '@usevibejs/ui';
import { API } from './api.ts';

const api = inject(API);
const { data: list, error } = useAsync((signal) => api.todos.list(undefined, { signal }));
const title = ref('');
const failed = ref<string>();

async function add() {
  const r = await api.todos.create({ body: { title: title.value } }); // the list loads again
  failed.value = r.ok ? undefined : r.error.code;
}
</script>

<template>
  <form @submit.prevent="add">
    <input v-model="title" />
    <button>Add</button>
  </form>
  <p v-if="failed">Not added: {{ failed }}</p>
  <p v-if="error">Not loaded: {{ error.code }}</p>
  <ul v-else>
    <li v-for="todo in list" :key="todo.id">{{ todo.title }}</li>
  </ul>
</template>
```

- `useAsync()` learns through the `signal` which routes `fn` calls, so pass it to every call. In a development build, the result of a call without it warns [VIBE7302](/errors/VIBE7302). A signal that is made from it, such as `AbortSignal.any([signal, other])`, does not count.
- Changes that finish together cause one run. A run in progress is aborted and starts again, because its answer may be older than the change.
- A failed call makes nothing stale.
- The change and the read must use the same client. A change that another tab, another user or a plain `fetch` makes is not seen: call `refresh()` for it.
- Code that calls `refresh()` right after the change still works and does not load the data twice.

## Aborting

Each run gets its own `AbortSignal`. When a new run starts, the previous signal aborts; when the component unmounts, the current one aborts. Pass the signal to the client call, `{ signal }`, or to `fetch`, so that the request stops. An aborted run never writes `data`, `error` or `loading`, so a slow response can never overwrite a newer one.

`useAsync()` belongs in setup or in a composable that setup calls; it needs a component or an effect scope that owns it ([VIBE7301](/errors/VIBE7301)).

## Failures

The API client never rejects for an HTTP or network failure: each call resolves to `{ ok: true, data }` or `{ ok: false, error }`. `useAsync()` opens this result. After a success `data` holds the response data. After a failure `error` holds the failure and `data` is `undefined`, so a page never shows the data of another request next to it.

Show `error` in every component that loads data. A request that failed otherwise looks like one that is still running, or like an empty list:

```vibe
<script setup lang="ts">
import { useAsync } from '@usevibejs/ui';

type Result =
  | { ok: true; data: { status: string }; response: Response }
  | { ok: false; error: { code: string }; response: Response | undefined };
const props = defineProps<{ health: (options: { signal: AbortSignal }) => Promise<Result> }>();

const { data, error } = useAsync((signal) => props.health({ signal }));
</script>

<template>
  <p v-if="error">Failed: {{ error.code }}</p>
  <p v-else-if="data">Status: {{ data.status }}</p>
  <p v-else>Loading…</p>
</template>
```

`error.code` is one of the codes that the route declares in its contract, or a client code such as `NETWORK_ERROR`, so a `switch` over it is checked by TypeScript.

An exception in `fn` is in `error` too. When it is a bug, such as a `TypeError`, a development build also warns [VIBE7303](/errors/VIBE7303) with the place, and that warning fails a test. A function that does not return an API result can only fail this way: then the type of `error` is `unknown`, and `data` keeps the value of the last run that succeeded.

`vibejs check` reports a component that never reads the `error` of its `useAsync()` as [VIBE8702](/errors/VIBE8702).

A call in an event handler has no `useAsync()` around it: read its result and show the failure. `vibejs check` reports a result that nothing reads as [VIBE8701](/errors/VIBE8701), and a result whose failure nobody sees as [VIBE8709](/errors/VIBE8709).

## A cache for many components

`useAsync()` keeps data in the component that loads it. For a cache that several components share, see [useAsync or VibeQuery?](./useasync-or-vibequery.md).

## Shared state

State that several components read, such as the signed-in user or a cart, belongs to the app: create it in a function, provide it to the app, and read it through a composable.

```ts [cart.ts]
import { computed, inject, readonly, ref, type InjectionKey } from '@usevibejs/ui';

interface Item {
  id: number;
  price: number;
}

export function createCart() {
  const items = ref<Item[]>([]);
  const total = computed(() => items.value.reduce((sum, item) => sum + item.price, 0));
  return {
    items: readonly(items),
    total,
    add(item: Item) {
      items.value.push(item);
    },
    clear() {
      items.value = [];
    },
  };
}

type Cart = ReturnType<typeof createCart>;
export const CartKey: InjectionKey<Cart> = Symbol('cart');

/** The cart of the app that the component belongs to. */
export function useCart(): Cart {
  return inject(CartKey);
}
```

Provide it where the app is created: in `main.ts`, and in `entry-server.ts` when the app renders on the server.

```ts
import { createApp, type Component } from '@usevibejs/ui';
import { CartKey, createCart } from './cart.ts';

declare const App: Component;
// ---cut---
const app = createApp(App).provide(CartKey, createCart());
```

Every component that calls `useCart()` reads and changes the same state, and the template unwraps the refs as usual. Keep the writes in the functions that `createCart()` returns, so that every change goes through one place. A test provides a new cart to each mount, so there is nothing to reset.

**Never keep a visitor's data at module scope.** A server loads a module once and uses it for every request. A `ref` at module scope that holds a user or a cart is therefore shared by all visitors, and one visitor's data shows up in another's page. A new app for each request, with its own provided state, keeps them apart. In a project with `entry-server.ts`, `vibejs check` reports such state as [VIBE8710](/errors/VIBE8710).

For state that belongs to one part of the tree, call [`provide()`](./provide-inject.md) in the component at its top instead.

## See also

- [Routing](./routing.md): params, guards and lazy pages.
- [Testing components](./testing.md#waiting-for-async-work): `flushPromises()` after data loads.
