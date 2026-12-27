---
title: Server rendering
description: Render one HTML document with renderToString, and wait for the first route with renderToStringAsync.
---

# Server rendering

`renderToString()` runs the same component code that `mount()` runs in the browser and returns one complete HTML document. There is no second compiler and no streamed HTML. This render does not wait for the router: the root is a component tree.

`useHead()` records are written into the document head. A page has one title: while a component sets one, it replaces the `<title>` of your `index.html`, on the server and in the browser, and that title comes back when the component unmounts. A `<meta>` does the same with the ones of your `index.html` that have its `name`, `property` or `http-equiv`. `mount()` is unchanged and remains the way a SPA starts.

```ts
import { createApp, createHead, type Component } from '@usevibejs/ui';
import { renderToString } from '@usevibejs/ui/server';

declare const App: Component;

const html = renderToString(createApp(App).use(createHead()));
```

`renderToString()` mounts the app once, reads the document, and unmounts it. The same app cannot be mounted again. A second call throws [VIBE5306](/errors/VIBE5306). Create a new app for each render.

Setup runs on the server; `onMounted()` and the other [lifecycle hooks](./lifecycle.md) of mounting, updating and unmounting do not. They run in the browser, after hydration.

`renderToStringAsync()` waits until the installed router's first navigation settles, then returns the same kind of document. A redirect or a lazy page is included. An app with no router renders the same tree as `renderToString()`. A navigation that throws rejects the render with that error. A guard that cancels the first navigation leaves the document on the start location.

`options.state` is a JSON value. It is written into `<script type="application/json" id="vibe-state">` in the head, with `<` escaped. `readServerState()` parses it. Pass the object returned by `dehydrate` from `@usevibejs/query`, and pass `readServerState()` to that package's `hydrate` before the client renders, so the query cache matches the document. A value JSON cannot write throws [VIBE5309](/errors/VIBE5309). Damaged JSON throws [VIBE5310](/errors/VIBE5310).

```ts
import { createApp, type Component } from '@usevibejs/ui';
import { renderToStringAsync } from '@usevibejs/ui/server';

declare const App: Component;
declare const router: { install(app: unknown): void };
declare const state: { queries: unknown[] };

const html = await renderToStringAsync(createApp(App).use(router), { state });
```

## Errors

An error in setup, a template binding or a watcher ends the render with that error: `renderToString()` throws it and `renderToStringAsync()` rejects with it. So no page is served with a part missing. The server then answers with the single-page app, as [Server rendering](../guides/server-rendering.md) describes.

Only an `onErrorCaptured` hook that returns `false` handles an error on the server. The component that failed is then left out of the HTML, the rest of the page is rendered, and hydration renders that component in the browser. What the hook changes, such as a `failed` ref, is not in the server HTML. `app.config.errorHandler` is for reporting: it receives the error, and the render still rejects.

## Watchers

`watchEffect()` and `watch()` with `immediate` run once on the server, inside setup. `watchPostEffect()` and other watchers do not run: they wait for a change or for the DOM.

## Render into the app's document

Pass the app's own `index.html` as `template`. The app mounts into the one `container` element (default `#app`), the `useHead()` records and the state go into its head, and the whole document is returned, so its charset, `lang`, styles and module script stay. The state script is written before the first script of the head. A template without the element throws [VIBE5311](/errors/VIBE5311); a selector that matches more than one element throws [VIBE5312](/errors/VIBE5312).

On the server, start a memory history at the request location. The client hydrates the same element.

```ts
import { createApp, type Component } from '@usevibejs/ui';
import { createMemoryHistory, createRouter, type RouteRecordRaw } from '@usevibejs/ui/router';
import { renderToStringAsync } from '@usevibejs/ui/server';

declare const App: Component;
declare const routes: RouteRecordRaw[];
declare const template: string;
declare const url: string;

const router = createRouter({ history: createMemoryHistory('', url), routes });
const html = await renderToStringAsync(createApp(App).use(router), { template });
```

```ts
import { createApp, hydrateAsync, type Component } from '@usevibejs/ui';
import { createRouter, createWebHistory, type RouteRecordRaw } from '@usevibejs/ui/router';

declare const App: Component;
declare const routes: RouteRecordRaw[];

const router = createRouter({ history: createWebHistory(), routes });
await hydrateAsync(createApp(App).use(router), '#app');
```

## Hydrate

`hydrate()` attaches a new app to the nodes that the server sent. The same nodes stay when the client render matches. A different tag or text throws [VIBE5307](/errors/VIBE5307) and the container is left as it was. `mount()` still replaces the content of its container. `hydrateAsync()` waits for the same first navigation, then hydrates, so a routed page matches the server HTML. Both take an element or a selector, as `mount()` does.

Child components, slots, `v-if`, `v-for` and `RouterView` hydrate too. The server HTML marks the content of each block with `<!--[-->` and `<!--]-->` comments, and the client claims the nodes from there. The comment after a `v-if`, a slot or a dynamic component names what the server chose, such as `<!--1-->` or `<!--HomePage-->`. Leave these comments in the HTML: a server node the client render does not claim, or another choice than on the server, is a mismatch. Bound attributes that differ are not: hydration writes the value of the browser.

```ts
import { createApp, hydrate, type Component } from '@usevibejs/ui';

declare const App: Component;
declare const root: HTMLElement;

hydrate(createApp(App), root);
```

```vibe
<script setup lang="ts">
import { useHead } from '@usevibejs/ui';

useHead({ title: 'Hello' });
</script>

<template>
  <p>Hello</p>
</template>
```
