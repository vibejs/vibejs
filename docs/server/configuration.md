---
title: Configuration
description: Typed environment config, logging, CORS, cookies, request limits, shutdown and the TypeScript setup of a vibe.js server.
---

# Configuration

## Environment config

`defineConfig(schema)` returns a class whose constructor validates the environment variables named by the schema keys. Provide it like any class and inject it where it is needed:

```ts
import { defineConfig, inject, Module } from '@usevibejs/server';
import * as v from 'valibot';
// ---cut---
export class AppConfig extends defineConfig({
  DATABASE_URL: v.pipe(v.string(), v.url()),
  PORT: v.optional(v.pipe(v.string(), v.digits(), v.transform(Number)), '3000'),
}) {}

class Db {
  private readonly config = inject(AppConfig);

  url(): string {
    return this.config.DATABASE_URL;
  }
}

@Module({ global: true, providers: [AppConfig, Db], exports: [AppConfig, Db] })
export class CoreModule {}
```

The config is validated once, when the application is created. Every failing key is reported at once as [VIBE9601](/errors/VIBE9601); the message names the keys and never prints the values. Schemas must be synchronous ([VIBE9602](/errors/VIBE9602)). The validated object is frozen.

## Logging

The application logger is provided as `Logger` in every module. Inject it to log with the same sink as the framework:

```ts
import { inject, Logger } from '@usevibejs/server';
// ---cut---
class Mailer {
  private readonly log = inject(Logger);

  send(to: string): void {
    this.log.info('mail sent', { to });
  }
}
```

The default logger is `JsonLogger`, which writes one JSON line per entry: `{ time, level, msg, ...fields }`. Pass another one in `AppOptions.logger`:

```ts
import { JsonLogger, type AppOptions } from '@usevibejs/server';
// ---cut---
export const appOptions: AppOptions = {
  basePath: '/api',
  logger: new JsonLogger({ level: 'debug', fields: { service: 'todo' } }),
};
```

Levels are `debug`, `info` (default), `warn`, `error` and `silent`. Each request is logged at `debug` with its method, path, status and duration. `ctx.log` in a handler is a child logger that adds the `requestId`. To send logs elsewhere, extend the abstract `Logger` class, or pass `write` to `JsonLogger`.

## CORS

`cors(options)` is a middleware. It answers preflight requests and adds the CORS headers to the responses for allowed origins:

```ts
import { cors, type AppOptions } from '@usevibejs/server';
// ---cut---
export const appOptions: AppOptions = {
  basePath: '/api',
  middleware: [cors({ origin: ['https://app.example.com'], credentials: true, maxAge: 600 })],
};
```

`origin` is `'*'`, a list of origins or a predicate. `'*'` together with `credentials: true` is rejected ([VIBE9404](/errors/VIBE9404)), because browsers ignore it. Put `cors()` first in `middleware`, so that it also covers the errors of the others. When the UI and the API share an origin, which is the default layout, no CORS is needed.

## Cookies

`ctx.cookies` reads the request cookies and sets response cookies. New cookies are `HttpOnly`, `Secure`, `SameSite=Lax` and `Path=/` unless the options say otherwise:

```ts
import { defineContract, post } from '@usevibejs/contract';
import { Controller, Handle, type Ctx } from '@usevibejs/server';
const session = defineContract('/session', {
  start: post('/', { access: 'public', invalidates: [] }),
  end: post('/end', { access: 'public', invalidates: [] }),
});
// ---cut---
@Controller(session)
export class SessionController {
  @Handle(session.start)
  start(ctx: Ctx<typeof session.start>): void {
    ctx.cookies.set('session', crypto.randomUUID(), { maxAge: 60 * 60 * 24 });
  }

  @Handle(session.end)
  end(ctx: Ctx<typeof session.end>): void {
    ctx.cookies.delete('session');
  }
}
```

Pass `delete()` the `path`, `domain`, `secure` and `sameSite` that the cookie was set with, or the browser may keep it. A cookie name must be an RFC 9110 token ([VIBE9504](/errors/VIBE9504)).

## Limits and shutdown

| Option              | Default   | Meaning                                                                                                                                                                                                  |
| ------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `basePath`          | `''`      | Prefix of every route, such as `/api` ([VIBE9405](/errors/VIBE9405)).                                                                                                                                    |
| `bodyLimit`         | 1 MiB     | The largest request body in bytes, for middleware and handlers alike; larger bodies get 413. A `files()` route uses its `maxBytes` instead. It also covers an app that middleware passes requests on to. |
| `static`            | unset     | Serves GET and HEAD requests outside `basePath` from `root`. See [Deploying](./index.md#deploying).                                                                                                      |
| `trustProxy`        | `false`   | Which proxies may name the client; see [Behind a proxy](#behind-a-proxy).                                                                                                                                |
| `shutdownTimeout`   | 10 000 ms | How long `close()` waits for running requests and busy connections ([VIBE9402](/errors/VIBE9402)).                                                                                                       |
| `validateResponses` | `true`    | Validates handler results; see [Handlers](./handlers.md#validation).                                                                                                                                     |

## Behind a proxy

`ctx.ip` is the address of the connection. Behind a reverse proxy that is the proxy, so a rate limit or an audit log by `ctx.ip` sees one client. `trustProxy` tells `listen()` which proxies may name the client in `X-Forwarded-For`:

```ts
import type { AppOptions } from '@usevibejs/server';
// ---cut---
export const appOptions: AppOptions = {
  basePath: '/api',
  trustProxy: ['10.0.0.2'],
};
```

| `trustProxy`      | Trusted proxies                                                     | `ctx.ip`                                                   |
| ----------------- | ------------------------------------------------------------------- | ---------------------------------------------------------- |
| `false` (default) | None; the forwarded headers are ignored                             | The connection                                             |
| `'loopback'`      | `127.0.0.0/8` and `::1`, a proxy on the same machine                | The last address of the header that is not a trusted proxy |
| `['10.0.0.2']`    | These exact addresses; a range such as `10.0.0.0/8` matches nothing | The last address of the header that is not a trusted proxy |
| `true`            | Every peer                                                          | The first address of the header                            |

A proxy adds the address it sees to the end of the header, so with `'loopback'` or a list an address that the client wrote itself does not win. List every proxy between the client and the app. With `true` the client chooses its own `ctx.ip`, unless your proxy replaces the header instead of adding to it. Use `true` only then, and only when nobody can reach the app without the proxy.

A trusted proxy also sets the scheme and host of `ctx.req.url` with `X-Forwarded-Proto` and `X-Forwarded-Host`. Make it set or remove both, because many proxies pass on what the client sent. `trustProxy` applies to `listen()` and does nothing for an app served through `app.fetch`.

## TypeScript setup

The server decorators are TypeScript legacy decorators. The server `tsconfig.json` enables them:

```json
{
  "compilerOptions": {
    "experimentalDecorators": true
  }
}
```

- Never enable `emitDecoratorMetadata` and never import `reflect-metadata`: dependencies are declared with `inject()`, not read from types.
- Without `experimentalDecorators`, the decorators throw [VIBE9301](/errors/VIBE9301) when the decorated class is defined.
- Vite and Vitest compile decorators with Oxc and supply its helpers themselves, so the server needs no dependency on `@oxc-project/runtime`.
