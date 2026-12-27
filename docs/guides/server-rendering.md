---
title: Server rendering
description: Render pages on the server with ui/src/entry-server.ts, hydrate them in the browser, and serve them from vibejs dev and the production server.
---

# Server rendering

An app renders its pages on the server when `ui/src/entry-server.ts` exists. Without that file it stays a single-page app, and nothing below changes how it builds or runs.

`vibejs g ssr` turns a project made from the template into one: it writes `ui/src/entry-server.ts` with its test and changes `ui/src/main.ts` to hydrate. Run it again and it only skips; a `main.ts` it cannot change is reported with [VIBE8402](/errors/VIBE8402) and the change to make by hand.

## The server entry

`entry-server.ts` exports one `render` function. It receives the request path and search as `url`, the request, the app's HTML document as `template`, and a `fetch` that calls the app's own API in process. It returns the HTML of the page.

```ts
import { createApp, type Component } from '@usevibejs/ui';
import { createMemoryHistory, createRouter, type RouteRecordRaw } from '@usevibejs/ui/router';
import { renderToStringAsync, type Render } from '@usevibejs/ui/server';

declare const App: Component;
declare const routes: RouteRecordRaw[];
declare function createApi(fetch: typeof globalThis.fetch, baseUrl: string): unknown;
declare const API: symbol;
// ---cut---
export const render: Render = async ({ url, request, template, fetch }) => {
  const router = createRouter({ history: createMemoryHistory('', url), routes });
  const api = createApi(fetch, new URL('/api', request.url).href);
  const app = createApp(App).use(router).provide(API, api);
  return { html: await renderToStringAsync(app, { template }) };
};
```

`renderToStringAsync` waits for the router's first navigation, mounts the app into the template's `#app` element, and writes the `useHead()` records into the head. Create a new app for every request.

The `fetch` resolves a relative URL such as `/api/todos` against the page's origin and adds the page's `cookie` and `authorization` headers when the call has none. It refuses another origin, so the user's credentials never leave the app. Cookies that the API sets in these calls, such as a renewed session, are sent with the page; a later call of the same render still sends the cookies of the page request. Use the global `fetch` for another service. A typed client resolves its base URL itself, against `http://localhost` when there is no `location`, so give it the page's own URL: `new URL('/api', request.url)`.

## Hydrating in the browser

`ui/src/main.ts` stays the client entry. It hydrates the same element instead of mounting into it, so the browser keeps the server's nodes. A page served without server HTML, after a failed render, has an empty `#app` and mounts as before:

```ts
import { createApp, hydrateAsync, type Component } from '@usevibejs/ui';
import { createRouter, createWebHistory, type RouteRecordRaw } from '@usevibejs/ui/router';

declare const App: Component;
declare const routes: RouteRecordRaw[];
// ---cut---
const router = createRouter({ history: createWebHistory(), routes });
const app = createApp(App).use(router);

if (document.querySelector('#app')?.hasChildNodes()) await hydrateAsync(app, '#app');
else app.mount('#app');
```

A page whose browser render differs from the server HTML throws [VIBE5307](/errors/VIBE5307) and keeps the server nodes.

## Data

Data that is loaded before the router's first navigation settles, such as a query prefetched in a route guard, is in the server HTML. Pass `dehydrate()` of `@usevibejs/query` as `state` to `renderToStringAsync`, and give `readServerState()` to that package's `hydrate` before the browser renders. `useAsync` does not wait on the server: the page shows its loading state, and the browser loads the data after hydration.

Without a query cache, load the data in the server entry before the render, provide it, and send it as `state`. The browser provides `readServerState()` in its place, and the page shows that value until its own load is done. `examples/todo-ssr` renders its todo list this way:

<<< @/../examples/todo-ssr/ui/src/entry-server.ts

<<< @/../examples/todo-ssr/ui/src/pages/TodosPage.vibe

## Development and production

- `vibejs dev` renders page navigations with `entry-server.ts` through Vite, on the same port as the API. A file change is in the next render, and the browser keeps its hot updates. A render that fails is logged as [VIBE9412](/errors/VIBE9412) in `.vibejs/dev.log` and the page is served as a single-page app.
- `vibejs build` writes the entry to `ui/dist-server/entry-server.js`, outside the served `ui/dist`.
- The template's `server/src/main.ts` passes that file to `static.render` when it exists, so `node server/dist/main.js` renders pages. See [Server rendering](../server/index.md#server-rendering) in the server guide for the requests it renders and its error codes.

A page request is a GET or HEAD outside `basePath` whose `Accept` header includes `text/html` and whose last path segment has no extension or ends in `.html`. A client route whose last segment contains a dot, such as `/users/ada.lovelace`, is served as a single-page app.

## Limits

- One HTML string per request: there is no streamed HTML yet.
- Pages render on Node.
