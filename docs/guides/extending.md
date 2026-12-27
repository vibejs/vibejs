---
title: Extending vibe.js
description: Package reusable features as UI plugins and composables, and as configurable server modules, middleware, guards, interceptors, filters and metadata.
---

# Extending vibe.js

Everything an application uses to extend vibe.js is public API, so a feature can move from an app into a package without changes.

## Server

### Configurable modules

A module that needs options exposes a static `forRoot(options)` that returns a `DynamicModule`: the module class plus extra providers and exports. The options become a provider, so the module's own classes inject them:

```ts
import { inject, Module, token, type DynamicModule } from '@usevibejs/server';
// ---cut---
export interface MailOptions {
  readonly from: string;
  readonly send: (message: { from: string; to: string; text: string }) => Promise<void>;
}

const MAIL_OPTIONS = token<MailOptions>('MailOptions');

export class Mailer {
  private readonly options = inject(MAIL_OPTIONS);

  send(to: string, text: string): Promise<void> {
    return this.options.send({ from: this.options.from, to, text });
  }
}

@Module({ providers: [Mailer], exports: [Mailer] })
export class MailModule {
  static readonly requiresForRoot = true;

  static forRoot(options: MailOptions | (() => MailOptions)): DynamicModule {
    return {
      module: MailModule,
      global: true,
      providers: [
        {
          provide: MAIL_OPTIONS,
          useFactory: () => (typeof options === 'function' ? options() : options),
        },
      ],
    };
  }
}
```

An application imports `MailModule.forRoot({ ... })`, or `MailModule.forRoot(() => ({ ... }))` when the options come from the environment. The function runs when the provider is built, so `vibejs check`, `vibejs routes` and `vibejs di`, which load the modules without building providers, need no environment variables. For the same reason, check the options in the factory and not in `forRoot()` itself, which runs while the files load.

`requiresForRoot` makes a bare `imports: [MailModule]` an error ([VIBE9311](/errors/VIBE9311)). The providers, controllers, imports and exports of the returned object are added to those of `@Module()`. Each `forRoot()` call returns a new object, which is a separate module instance; import the result once and export it, or make it `global`, to share one instance. Importing two results of a global module is an error ([VIBE9312](/errors/VIBE9312)). For options that come from other providers, provide them with `useFactory` and `inject` instead of `useValue`.

### Middleware packages

A middleware is a function, so a package exports a factory that takes options and returns a `Middleware`:

```ts
import { HttpError, type Middleware } from '@usevibejs/server';
// ---cut---
export function requireHeader(name: string): Middleware {
  return (req, next) => {
    if (!req.headers.has(name)) throw new HttpError(400, 'BAD_REQUEST', `Missing ${name}`);
    return next();
  };
}
```

The application adds it to `AppOptions.middleware`. An error thrown in a middleware is answered as a problem, like an error in a handler.

### Reusable guards, interceptors and filters

Enhancers are classes without constructor parameters that `inject()` what they need, so a package can export them next to a module that provides their dependencies. Configure them through an options token from `forRoot()`, as above, rather than through constructor arguments, which the container does not pass.

### Metadata

`createMetadata<T>(name)` gives a package a typed decorator and the key to read it back in its guards and interceptors with `ctx.getMetadata(key)`:

```ts
import { createMetadata, type Interceptor, type RequestContext } from '@usevibejs/server';
// ---cut---
export const CacheFor = createMetadata<number>('cacheFor');

export class CacheHeaders implements Interceptor {
  async intercept(ctx: RequestContext, next: () => Promise<unknown>): Promise<unknown> {
    const seconds = ctx.getMetadata(CacheFor);
    if (seconds !== undefined) ctx.responseHeaders.set('cache-control', `max-age=${seconds}`);
    return next();
  }
}
```

Applications then write `@CacheFor(60)` on a handler and register `CacheHeaders` globally or with `@UseInterceptors()`.

See [Modules and providers](../server/modules.md) and [Middleware, guards, interceptors and filters](../server/pipeline.md) for the rules these building blocks follow.

## UI

### Plugins

A plugin is a function that receives the app, or an object with an `install(app)` method. `app.use(plugin, ...options)` installs it once, and checks the options against the plugin's `Plugin<Options>` type; a second call with the same plugin warns [VIBE5304](/errors/VIBE5304) and does nothing. A plugin provides values to every component with `app.provide()`, and registers cleanup with `app.onUnmount()`.

The feature flags package of the example todo app exports a plugin factory: it takes options, loads the flags once, and provides them under a private injection key.

<<< @/../examples/todo-flags/ui/flags.ts#plugin

The application installs it next to the router:

```ts
import { createApp, type Component, type Plugin } from '@usevibejs/ui';
declare const App: Component;
declare function flagsPlugin(): Plugin;
// ---cut---
createApp(App).use(flagsPlugin()).mount('#app');
```

### Provide and inject

`app.provide(key, value)` makes a value available to every component of the app; `provide(key, value)` in a component's setup makes it available to that component's descendants. `inject(key)` reads the nearest one, and `inject(key, fallback)` returns `fallback` when nothing provides `key`. Type keys with `InjectionKey<T>`, a symbol that carries the type of its value, so `inject()` returns that type.

### Composables

A composable is a function that setup calls to reuse stateful logic: it may read injections, create refs and computed values, and register lifecycle hooks of the calling component. The flags package reads its injection in a composable, so components never see the key, and an app without the plugin gets `false` for every flag:

<<< @/../examples/todo-flags/ui/flags.ts#composable

A page then calls `useFlag('removeDone')` in its setup and uses the ref in its template.

### Query libraries

A library that keeps the results of API calls learns from the client when a result is stale. The call of a GET route has `onStale(listener)`. It runs the listener after each successful call of the same client whose route names this one in [`invalidates`](../server/contracts.md#stale-reads), before that call resolves, and returns a function that stops it. Every call has its route in `route`, which works as a cache key.

```ts
import type { Route } from '@usevibejs/contract';
// ---cut---
/** The part of a client call that the cache needs. */
interface Read {
  readonly route: Route;
  onStale(listener: () => void): () => void;
}

const cache = new Map<string, unknown>();

/** Removes every cached result of `read` after a change; returns the function that stops it. */
export function dropWhenStale(read: Read): () => void {
  return read.onStale(() => {
    for (const key of cache.keys()) {
      if (key.startsWith(`${read.route.path}?`)) cache.delete(key);
    }
  });
}
```

`dropWhenStale(api.todos.list)` is type-checked: the call of a route that changes data has no `onStale`.

- Collect the calls of one listener and load once, for example in a microtask. Several changes can finish together.
- The listener gets the `signal` of the change. A function that reads and then makes a change with its own signal must not start itself again, so ignore a change with that signal.
- Subscribe in the browser, or for one request. A client at module scope on the server is shared by all visitors.

A library that runs a function of the app, like `useAsync(fn)`, does not see which calls the function makes. It gives the function an `AbortSignal` and puts a function on it under the key `Symbol.for('vibejs.call')`. The client passes each call that gets this signal to that function, before it sends the request:

```ts
interface Call {
  onStale(listener: (signal: AbortSignal | undefined) => void): () => void;
}
declare function reload(): void;
// ---cut---
const controller = new AbortController();
const stops: (() => void)[] = [];
Object.assign(controller.signal, {
  [Symbol.for('vibejs.call')]: (call: Call) => stops.push(call.onStale(() => reload())),
});
```

### Limits

- There are no global components, custom directives, mixins or global properties: `app.component()`, `app.directive()` and `app.mixin()` throw [VIBE5301](/errors/VIBE5301). Export components for import, element behavior as composables that take a template ref, and shared values through `app.provide()`.
- A dependency may ship `.vibe` components when its `package.json` contains `"vibejs": { "sfc": true }`. The bundler compiles those files and the language tools type-check imports of them. A `.vibe` file from any other package in `node_modules` is not compiled ([VIBE4903](/errors/VIBE4903), [VIBE6003](/errors/VIBE6003)).
- Blocks that an application copies in and owns, such as the vibecn registry, stay ordinary application files. They do not use this flag.

## Error codes of a library

A library can register the codes of its errors. `vibejs explain` and `vibejs docs` then explain them offline, and `vibejs check` shows their fixes when such an error fails a test.

1. Start the message of each error with its code in brackets: `[QUERY001] No QueryClient was provided.` Choose a prefix of your own. `VIBE` is for the framework.
2. Ship a JSON file with one entry per code. `title`, `message`, `fixes` and `docs` are required: an entry without one of them is left out. `body` is optional Markdown.
3. Name the file in `package.json`: `"vibejs": { "errors": "./dist/errors.json" }`.

```json
{
  "QUERY001": {
    "title": "No query client",
    "message": "No QueryClient was provided.",
    "fixes": ["Install `createVibeQueryPlugin()` with `app.use()`."],
    "docs": "https://example.com/errors/QUERY001"
  }
}
```

The CLI reads the libraries in the `dependencies` and `devDependencies` of the app. A library cannot add rules to `vibejs check`.
