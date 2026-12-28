---
title: Server
description: The layout of a vibe.js server application, how it is created, served and shut down, and what is deployed.
---

# Server

A vibe.js server is a tree of modules. The root module imports feature modules; each module lists its providers and controllers; each controller serves one contract. The server is built on the Fetch API: an application is a `fetch(Request): Promise<Response>` function that also listens on Node.

## Application layout

```
contracts/src/todos.contract.ts     the contract shared with the UI
server/src/app.module.ts            AppModule and appOptions
server/src/main.ts                  creates the app and listens
server/src/todos/todos.module.ts    a feature module
server/src/todos/todos.controller.ts
server/src/todos/todos.service.ts
```

`server/src/app.module.ts` exports the root module and the application options. The dev server, the tools and the tests import this file, so it has no side effects:

```ts
import { Module, type AppOptions } from '@usevibejs/server';
// ---cut---
@Module({ imports: [] })
export class AppModule {}

export const appOptions: AppOptions = { basePath: '/api' };
```

`server/src/main.ts` is the production entry. It creates the application, closes it on `SIGTERM` and `SIGINT`, and listens:

```ts
import { existsSync } from 'node:fs';
import { defineConfig, Module, VibeFactory, type AppOptions } from '@usevibejs/server';
import * as v from 'valibot';
@Module({})
class AppModule {}
const appOptions: AppOptions = { basePath: '/api' };
// ---cut---
class AppConfig extends defineConfig({
  PORT: v.optional(v.pipe(v.string(), v.digits(), v.transform(Number)), '3000'),
}) {}

// `vibejs build` writes the UI's server entry when ui/src/entry-server.ts exists.
const entry = 'ui/dist-server/entry-server.js';

const app = await VibeFactory.create(AppModule, {
  ...appOptions,
  static: { root: 'ui/dist', spa: true, ...(existsSync(entry) && { render: { entry } }) },
});
app.enableShutdownHooks();
await app.listen(new AppConfig().PORT);
```

## Creating the application

`VibeFactory.create(root, options)` scans the module graph, creates every provider and controller, and runs the `onModuleInit` and `onApplicationBootstrap` hooks. It does not listen. A graph error, such as a missing provider ([VIBE9102](/errors/VIBE9102)) or an unhandled route ([VIBE9303](/errors/VIBE9303)), rejects `create` before any request is served.

The created `App`:

| Member                          | What it does                                                                                                                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fetch(req)`                    | Handles one request. It is bound, so it can be passed on as a plain function.                                                                                                     |
| `request(path, init?)`          | Sends a request in process; `init.json` sets a JSON body.                                                                                                                         |
| `listen(port?, hostname?)`      | Serves the app over HTTP on Node; the port defaults to 3000.                                                                                                                      |
| `enableShutdownHooks(signals?)` | Calls `close()` on each signal, then re-raises it.                                                                                                                                |
| `close(signal?)`                | Rejects new requests with 503, waits for running ones up to `shutdownTimeout`, stops the server and runs `onModuleDestroy` and `onApplicationShutdown`. Calling it twice is safe. |
| `get(token)`                    | Reads a provider, for scripts and tests.                                                                                                                                          |
| `inspect()`                     | Lists the routes and modules, for tools.                                                                                                                                          |

`inspect(root, options)` returns the same description without creating the application: no provider, controller, enhancer or hook runs, so tools and tests can read the graph safely.

```ts
import { inspect, Module } from '@usevibejs/server';
@Module({})
class AppModule {}
// ---cut---
const { routes, modules } = inspect(AppModule, { basePath: '/api' });
console.log(routes.map((r) => `${r.method} ${r.path} -> ${r.handler}`));
console.log(modules.map((m) => m.path));
```

## Deploying

`vibejs build` writes the UI to `ui/dist`, the UI's server entry to `ui/dist-server` when `ui/src/entry-server.ts` exists, and the server to `server/dist/main.js`. With `static` set, as in the production entry above, one process serves both. `node server/dist/main.js` reads `PORT`, answers the API under `basePath`, and serves GET and HEAD requests outside that prefix from `static.root`. A relative root, such as `ui/dist`, is resolved from the process directory. `spa: true` responds with `index.html` when the path misses a file, so a client route such as `/users` loads the app.

`static.root` must exist ([VIBE9406](/errors/VIBE9406)) and be a directory ([VIBE9407](/errors/VIBE9407)). A path that leaves the directory, including through a symbolic link, is rejected ([VIBE9408](/errors/VIBE9408)). `app.fetch` serves the files, so `listen()` and a Worker that exports `fetch` do the same thing.

### Server rendering

With `static.render`, a page request is rendered by the UI's server entry instead of answered with `index.html`. `vibejs build` writes that entry to `ui/dist-server/entry-server.js` when `ui/src/entry-server.ts` exists, outside the served `ui/dist`.

```ts
import type { StaticOptions } from '@usevibejs/server';
// ---cut---
const files: StaticOptions = {
  root: 'ui/dist',
  spa: true,
  render: { entry: 'ui/dist-server/entry-server.js' },
};
```

A page request is a GET or HEAD outside `basePath` whose `Accept` header includes `text/html` and whose last path segment has no extension or ends in `.html`. Other requests, such as `/assets/app.js`, are served as files. The entry's `render(ctx)` receives the request path and search as `url`, the request, the built `index.html` as `template`, and a `fetch` that calls the app in process: a relative URL resolves against the page's origin, `ctx.ip` is the client of the page request, the page's `cookie` and `authorization` headers are added when the call has none, and another origin is refused ([VIBE9413](/errors/VIBE9413)). Cookies that those API calls set are sent with the page, and such a page is always `private, no-store`. `render` returns `{ html, status?, headers? }`. A rendered page is sent with `Cache-Control: private, no-store`, because it can hold one visitor's data; for a page that is the same for everyone, return your own `cache-control` in `headers`.

The entry is imported and the template read once, when the app is created: a missing entry is [VIBE9409](/errors/VIBE9409), an entry without a `render` function [VIBE9410](/errors/VIBE9410), and a missing template [VIBE9411](/errors/VIBE9411). A render that throws or returns no `html` string is logged as [VIBE9412](/errors/VIBE9412) and the page is answered with the template, which the browser renders as before.

`vibejs dev` serves the UI itself and mounts the API at `basePath`. When `main.ts` sets `static`, the pages go through the `middleware` of `appOptions` there, too, so a redirect or a security header shows its effect before the release. Vite adds styles as `<style>` elements in development, so the `Content-Security-Policy` of a page gets a nonce for just those. The scripts and other files of Vite do not go through the app.

The same `ui/dist` can still be deployed to a separate file host. Leave `static` unset in that case and route `/api` to the server.

## Next

- [Modules and providers](./modules.md)
- [Contracts](./contracts.md)
- [Handlers](./handlers.md)
- [Middleware, guards, interceptors and filters](./pipeline.md)
- [Configuration](./configuration.md)
- [Testing](./testing.md)
