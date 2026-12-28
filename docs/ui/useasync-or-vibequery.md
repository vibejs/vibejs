---
title: useAsync or VibeQuery?
description: What useAsync does, what the VibeQuery library adds, and how to choose between them.
---

# useAsync or VibeQuery?

[`useAsync()`](./data.md) is part of `@usevibejs/ui`. [VibeQuery](https://github.com/vibejs/vibequery) is the library `@usevibejs/query`: it connects TanStack Query to vibe.js. Both load data, abort requests and show failures. The difference is the cache.

Start with `useAsync()`. Use VibeQuery when several components show the same data, or when a page must show its last data at once when the user comes back.

|                                      | `useAsync()`                                           | VibeQuery                                                             |
| ------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------- |
| Install                              | Nothing                                                | `@usevibejs/query`, and a plugin with a `QueryClient` in the app      |
| Data belongs to                      | The component that calls it                            | A cache entry with a `queryKey`, shared by all components             |
| Two components load the same data    | Two requests                                           | One request                                                           |
| The user comes back to the page      | It loads again, and shows nothing until then           | It shows the cached data, and loads again when the data is stale      |
| A failed request                     | `error` is set at once                                 | It tries again first; `retry` changes this                            |
| Loads again when                     | A value that it read changes, or a call makes it stale | The key changes, the window gets the focus, or you invalidate the key |
| A call whose route has `invalidates` | Loads again by itself                                  | Loads again by itself, when its function passes on the `signal`       |
| Pages of a list, optimistic updates  | You write them                                         | `useInfiniteQuery()`, `optimisticMutation()`                          |

## VibeQuery with the API client

A call of the API client never throws, but a query fails only when its function throws. `routeQuery()` makes the whole query from a GET route: its key, a function that turns a failed result into an error with the `code` of the failure, and the types. vibe.js 0.2 needs VibeQuery 0.2, which has it:

```txt
<script setup lang="ts">
import { inject } from '@usevibejs/ui';
import { useQuery } from '@usevibejs/query';
import { routeQuery } from '@usevibejs/query/contract';
import { API } from '../api.ts';

const api = inject(API);
const users = useQuery(() => routeQuery(api.users.list));
</script>

<template>
  <p v-if="users.isPending">Loading...</p>
  <p v-else-if="users.isError" role="alert">{{ users.error.message }}</p>
  <ul v-else>
    <li v-for="user in users.data" :key="user.id">{{ user.name }}</li>
  </ul>
</template>
```

- Read `users.data` from the object. `const { data } = useQuery(…)` copies the value once, and the copy does not change. This is different from `useAsync()`, which returns refs.
- VibeQuery knows which route a query reads from the `signal` that its function passes on, and loads it again after a call that names the route in [`invalidates`](../server/contracts.md#stale-reads). `routeQuery()` does this. In a function of your own, write `({ signal }) => fromApiResult(api.users.list(undefined, { signal }))`.
- `vibejs check` reports a `useAsync()` whose `error` nobody sees. It does not look at `useQuery()`, so make sure that each query shows its failure.

Both can be in one app. `useAsync()` does not read the cache of VibeQuery, so data that a page loads with one of them does not change when the other one loads it again.
