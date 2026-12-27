---
title: Data loading
description: Load data with useAsync, keep it in sync with the route, abort stale requests, narrow typed API results and share state between components.
---

# Data loading

`useAsync()` from `@usevibejs/ui` loads data in a component and keeps it current. Together with the typed API client, every request is aborted when it is no longer needed, and every outcome, failures included, is a typed value.

## useAsync

`useAsync(fn)` calls `fn(signal)` right away and returns four values:

- `data`: a ref with the value that the last run resolved to, or `undefined` before the first one finished.
- `error`: a ref with what the last run threw, or `undefined`.
- `loading`: a ref that is `true` while a run is in progress.
- `refresh()`: runs `fn` again; the promise resolves once that run is over and never rejects.

The todo page of the example app loads one todo by the id in the URL:

<<< @/../examples/todo/ui/src/pages/TodoPage.vibe

`API` is the injection key under which the app provides its client.

`loading` and `refresh()` show progress and load again on demand:

```vibe
<script setup lang="ts">
import { useAsync } from '@usevibejs/ui';

const { data, loading, refresh } = useAsync(async (signal) => {
  const res = await fetch('/api/health', { signal });
  return (await res.json()) as { status: string };
});
</script>

<template>
  <p v-if="loading">Loading…</p>
  <p v-else>Status: {{ data?.status ?? 'unknown' }}</p>
  <button type="button" :disabled="loading" @click="refresh()">Reload</button>
</template>
```

## Tracking and reruns

`fn` runs again when a reactive value that it read **before its first `await`** changes. Above, `route.params.id` is read synchronously, so moving from `/todos/1` to `/todos/2` loads the new todo while the page stays on screen. A value read after an `await` is not tracked: read every input first, then await.

```ts
import { ref, useAsync } from '@usevibejs/ui';
declare function search(q: string, page: number, signal: AbortSignal): Promise<string[]>;
// ---cut---
const query = ref('');
const page = ref(1);

const results = useAsync(async (signal) => {
  const q = query.value; // tracked
  const p = page.value; // tracked
  return search(q, p, signal);
});
```

## Aborting

Each run gets its own `AbortSignal`. When a new run starts, the previous signal aborts; when the component unmounts, the current one aborts. Pass the signal to the client call, `{ signal }`, or to `fetch`, so that the request stops. An aborted run never writes `data`, `error` or `loading`, so a slow response can never overwrite a newer one.

`useAsync()` belongs in setup or in a composable that setup calls; it needs a component or an effect scope that owns it ([VIBE7301](/errors/VIBE7301)).

## Typed results

The API client never rejects for an HTTP or network failure: each call resolves to a result that is either `{ ok: true, data }` or `{ ok: false, error }`. So with the client, failures arrive in `data`, and `error` holds only real bugs, such as an exception in `fn`.

The same holds for a call in an event handler: read its result and show the failure. `vibejs check` reports a result that nothing reads as [VIBE8701](/errors/VIBE8701), and a result whose failure nobody sees as [VIBE8709](/errors/VIBE8709).

Narrow on `ok` before reading the payload: in the template with `v-if="data?.ok"`, and in the script with `data.value?.ok`.

```ts
import { computed, useAsync } from '@usevibejs/ui';
type Result = { ok: true; data: { status: 'ok' } } | { ok: false; error: { code: string } };
declare function health(options: { signal: AbortSignal }): Promise<Result>;
// ---cut---
const { data } = useAsync((signal) => health({ signal }));

const status = computed(() =>
  data.value?.ok ? data.value.data.status : (data.value?.error.code ?? 'checking'),
);
```

`error.code` is one of the codes that the route declares in its contract, or a client code such as `NETWORK_ERROR`, so a `switch` over it is checked by TypeScript.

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
  const cart = inject(CartKey);
  if (!cart) throw new Error('Provide CartKey to the app first');
  return cart;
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

**Never keep a visitor's data at module scope.** A server loads a module once and uses it for every request. A `ref` at module scope that holds a user or a cart is therefore shared by all visitors, and one visitor's data shows up in another's page. A new app for each request, with its own provided state, keeps them apart.

For state that belongs to one part of the tree, call [`provide()`](./provide-inject.md) in the component at its top instead.

## See also

- [Routing](./routing.md): params, guards and lazy pages.
- [Testing components](./testing.md#waiting-for-async-work): `flushPromises()` after data loads.
