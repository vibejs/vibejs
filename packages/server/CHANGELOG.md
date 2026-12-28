# @usevibejs/server

## 0.2.0

### Minor Changes

- 8a7e7ad: `vibejs check` has a new step, `app`. It loads the server's app module, builds nothing, and reports what would fail when the server starts: a route without a handler, a provider that no module registers, a dependency cycle, a wrong export. It also reports a controller or module that is not part of the app (VIBE8505). The step runs the top-level code of the server files, so read environment variables when a provider is built. `inspect()` takes the tokens that classes inject as an optional third argument. Commands that load the app no longer print its output on stdout or wait for the handles it leaves open.
- 74681cf: **Breaking:** `vibejs check` compares the API contract with `contracts.lock.json` and fails when they differ (VIBE8506) or when the file is missing (VIBE8507). It says in words what became looser or stricter for callers, such as a removed validation or a route that became public. `vibejs contract accept` writes the file; run it once in an app from 0.1 and commit the result. A schema without a JSON Schema is a warning (VIBE8508). New apps have the file, and the format step skips it. `servedRoutes()` of `@usevibejs/server` gives the route objects of an app.
- 98e2289: Add a `files()` contract body that accepts multipart uploads as `ctx.files` and sends `FormData` from the client.
- 98306fb: Three mistakes in the module graph are errors at the start, in tests and in `vibejs check`: a handler method with the name of another route of its contract (VIBE9310), a module that needs `forRoot()` and is imported without it (VIBE9311), and two global modules that export the same token, where the first one silently won (VIBE9312). A module declares `static readonly requiresForRoot = true` to need `forRoot()`; a module that is empty without it needs no field. An app that starts today can fail with these errors: rename the method, call `forRoot()` or import the global module once.
- f720b27: **Breaking:** the server does not start, and `vibejs check` fails, for a route with `access: 'public'` whose own guard grants an access (VIBE9313). Such a route was open without a word when the guard lets everyone pass on public routes, as the one of `@usevibejs/auth` does.
- 3b06709: **Breaking:** every route says who may call it. A route definition has the required field `access`: `'public'`, or a name such as `'user'`. A route that is not public needs a guard that grants the name with `static access`, on the method, on the controller or in `AppOptions.guards`. The server does not start, and `vibejs check` fails, for a route without `access` (VIBE9308) or without its guard (VIBE9309). `ctx.route.def.access` tells a guard who may call the route. `vibejs routes --json` and the MCP tool `get_routes` show the access, and `vibejs generate resource` needs `--access <public|name>`. The guide "Migrating to 0.2" shows the script that updates contracts.
- b9f9ab2: **Breaking:** a route that changes data names the reads that it makes stale. `post`, `put`, `patch` and `del` routes have the required field `invalidates`: keys of GET routes in the same contract, routes of another contract such as `projects.get`, or `[]`. A missing or wrong list is a type error, and `defineContract()` throws VIBE9006 or VIBE9007. After a successful call, `useAsync()` runs again when its function called one of these routes with its `signal`, so pages no longer need `refresh()` after a change. A call without the signal warns VIBE7302 in development. The client's calls have `route`, and those of GET routes `onStale(listener)`, for query libraries. `vibejs routes --json` and the MCP tool `get_routes` show `invalidates`, and `vibejs generate resource` writes it. The script in the guide "Migrating to 0.2" adds an empty list to decide.
- 5154605: Serve a built UI from the API process with `static: { root, spa }`.
- aa2e2eb: `TRACE`, `CONNECT` and `TRACK` requests no longer run the middleware of the app. No route takes these methods, and their body cannot be limited. Middleware that logs or counts every request does not see them.
- 2b7a740: Add `AppOptions.trustProxy`, so `ctx.ip` is the client and not the proxy in front of the app. It is off by default, and then forwarded headers are ignored. Use `'loopback'` or a list of proxy addresses; `true` trusts the first address of `X-Forwarded-For`, which a client can forge unless the proxy replaces the header.

  `ctx.ip` was `undefined` in the API calls of a server-rendered page. It is now the address of the page request, also in `vibejs dev`.

### Patch Changes

- dab15b8: Security: apply `bodyLimit` to every request body, whoever reads it. Middleware and handlers that read the body themselves, such as `ctx.req.text()`, had no limit when the request sent no `content-length` header. A refused body also no longer blocks the next request on the same connection.

  `app.close()` now closes connections that are still busy after `shutdownTimeout`, such as an open event stream or a client that sends its body slowly. It used to wait for them without a limit, and the shutdown hooks did not run.

- c5fe3d5: `ctx.ip` leaves out the port that some trusted proxies, such as Azure Application Gateway, add to an address in `X-Forwarded-For`. With the port, each connection of a client looked like another client to a rate limit.
- d613989: Fix the answer of a proxy middleware that another middleware copies. `fetch()` decodes a compressed body and keeps the headers of the encoded one, so `new Response(res.body, res)`, as the docs show it, sent a decoded body with `content-encoding: gzip`, and the client failed with "incorrect header check". `next()` gives a response whose headers fit its body now.
- 500e1b8: Add the CORS headers to two more responses, which a page on another origin could not read: an error that middleware after `cors()` throws, such as a 429 of a rate limit, and the 503 while the app closes.

  `next()` in middleware no longer rejects when a later middleware throws. It resolves to the problem response, as it already did for an error of a guard or a handler.

- 9c65c35: `vibejs dev` sends the pages through the middleware of `appOptions` when `main.ts` sets `static`, as the built app does. A redirect, a refusal or a `Content-Security-Policy` that breaks a page now shows in development. The policy gets a nonce for the styles that Vite adds as `<style>` elements; everything else that it forbids stays forbidden.
- af71787: Run `onModuleDestroy` and `onApplicationShutdown` when an `onModuleInit` or `onApplicationBootstrap` fails. What the app had opened, such as a database, stayed open. `vibejs dev` starts the app again in the same process, so the next start could open the same files a second time.
- 893e9e7: Three faults that writing a first larger app brought up:

  - `createApp(App).use(router).provide(KEY, value)` shows the first page also when a guard injects `KEY`. The guards of the first navigation now start after the setup of the app. Before, the page stayed empty with VIBE5206.
  - `Test.createTestingModule({ imports: [AppModule], ...appOptions })` takes `AppModule` as the root, so a global guard sees its providers. Before, it failed with VIBE9102 although the app started.
  - With `static: { spa: true }`, a missing script, image or other file is a 404. Before, the answer was `index.html` with status 200. A page whose address ends like a file still gets `index.html`, because the browser asks for HTML.

- e0db4e4: `image/*` in `files()` leaves out SVG, and `text/*` leaves out HTML and XML. A browser runs the scripts in such a file when the application serves it. List the type itself, such as `image/svg+xml`, to accept it.
- e61d773: Rendered pages and static files:

  - Send the cookies that the API calls of a server render set, such as a renewed session, with the page. They were lost. Such a page is always sent with `Cache-Control: private, no-store`. `vibejs dev` does the same.
  - Answer `HEAD` for pages and static files like `GET`. It was a 404.
  - Log a render `fetch` to another origin as VIBE9413, also when the page handles the failed call.

- e0c1526: Fix requests under `listen()` that are used to make another request. Middleware that replaced a GET request, `next(new Request(req, ...))`, got a 500 for every request, and `new Request(ctx.req)` or `fetch(ctx.req)` failed in a handler. A replaced request also keeps `ctx.ip` now.

  `ctx.signal` of a request with a body could stay silent after the client was gone, so a stream that only listened to it kept running.

- 3a2a504: Small defects of the server, the contract client and the CLI:

  - A handler, a middleware or an exception filter can return `fetch(upstream)` for a compressed answer: the headers of the encoded body are left out, because `fetch` has decoded it.
  - The client does not send a `null` value in `query`, and a `null` path parameter fails with VIBE9091. Both were sent as the text `null`.
  - `vibejs check` reports a failed test at the line that failed instead of the start of the test, with the whole message, the difference of a value that Vitest cuts, and the place of the throw when it is in another file.
  - A second `vibejs dev` on a slow machine finds the first server instead of deleting its lock and starting a second one.
  - `vibejs dev` logs a call of a server render to another origin, like the production server, and no longer fails when a Vite plugin logs a value that is not a string.
  - The commands that `vibejs generate` suggests keep `--singular`.
  - `create-vibejs --help` prints the usage.

- ee12cdd: Cookies, logs and uploads of the server:

  - `ctx.cookies.delete()` takes `secure`, `httpOnly` and `sameSite` too. It always sent `Secure`, so over plain HTTP a browser kept a cookie that was set with `secure: false`.
  - Log a response stream that breaks midway as VIBE9509. The client only saw the connection close and nothing was logged.
  - `JsonLogger` writes the `errors` of an `AggregateError`, such as the failed shutdown hooks of VIBE9204.
  - Read `filename*` of an upload with a language tag, such as `UTF-8'en'a%20b.png`, and use `filename` when `filename*` is badly encoded.

- 63225e3: Query values, hooks and answers of the server:

  - Accept a single value for an array in the query. `?tags=a` got a 400 when the schema had no JSON Schema, which is every valibot schema and a zod schema with a date.
  - Run the lifecycle hooks of the guards, interceptors and filters in `AppOptions`.
  - Answer a `Response` that a handler returns a second time with a problem, and log it. It was an empty 500 without a log.

- 563c848: Security: keep one visitor's data out of another visitor's page.

  - The `useHead()` records and effects of a server render that failed stayed in memory, and a later page could contain them. Each render now has its own head, and it is closed after an error too.
  - A rendered page is sent with `Cache-Control: private, no-store`. Return your own `cache-control` header from `render()` to cache a page.
  - The docs no longer advise keeping the signed-in user or a cart at module scope, which all requests on a server share. Provide such state with `app.provide()`.

- 97a4756: Security: a `files()` upload whose multipart boundary is longer than 70 characters is now 400. One request with an 8 KB boundary could block the server for seconds. The search for an allowed boundary in a large upload is also faster.
- c884d0e: Security: a file upload no longer reads the field name from inside another value. A part with `filename="../x"; name="doc"`, or with `name=` inside the file name, gave the handler the wrong `name`.
- 0c1b6e4: Security: `filename` of an uploaded file is now only the last path part, without control characters. A client could send `../../etc/x`, so a handler that joined the name to a folder wrote outside that folder. The name is `''` when the client sent no name, `.` or `..`.
- Updated dependencies [60a008f]
- Updated dependencies [aa2e2eb]
- Updated dependencies [98e2289]
- Updated dependencies [b8bfa8d]
- Updated dependencies [e0db4e4]
- Updated dependencies [3b06709]
- Updated dependencies [3a2a504]
- Updated dependencies [b9f9ab2]
- Updated dependencies [0c1b6e4]
  - @usevibejs/contract@0.2.0
  - @usevibejs/errors@0.2.0

## 0.1.0

### Minor Changes

- b23d925: Initial release.

### Patch Changes

- Updated dependencies [b23d925]
  - @usevibejs/errors@0.1.0
  - @usevibejs/contract@0.1.0
