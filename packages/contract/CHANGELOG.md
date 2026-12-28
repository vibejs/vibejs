# @usevibejs/contract

## 0.2.0

### Minor Changes

- 98e2289: Add a `files()` contract body that accepts multipart uploads as `ctx.files` and sends `FormData` from the client.
- 3b06709: **Breaking:** every route says who may call it. A route definition has the required field `access`: `'public'`, or a name such as `'user'`. A route that is not public needs a guard that grants the name with `static access`, on the method, on the controller or in `AppOptions.guards`. The server does not start, and `vibejs check` fails, for a route without `access` (VIBE9308) or without its guard (VIBE9309). `ctx.route.def.access` tells a guard who may call the route. `vibejs routes --json` and the MCP tool `get_routes` show the access, and `vibejs generate resource` needs `--access <public|name>`. The guide "Migrating to 0.2" shows the script that updates contracts.
- b9f9ab2: **Breaking:** a route that changes data names the reads that it makes stale. `post`, `put`, `patch` and `del` routes have the required field `invalidates`: keys of GET routes in the same contract, routes of another contract such as `projects.get`, or `[]`. A missing or wrong list is a type error, and `defineContract()` throws VIBE9006 or VIBE9007. After a successful call, `useAsync()` runs again when its function called one of these routes with its `signal`, so pages no longer need `refresh()` after a change. A call without the signal warns VIBE7302 in development. The client's calls have `route`, and those of GET routes `onStale(listener)`, for query libraries. `vibejs routes --json` and the MCP tool `get_routes` show `invalidates`, and `vibejs generate resource` writes it. The script in the guide "Migrating to 0.2" adds an empty list to decide.

### Patch Changes

- 60a008f: Security: a client call with `''`, `.` or `..` as a path param now throws VIBE9091 and sends no request. `remove({ params: { id: '' } })` used to send `DELETE /todos`, the URL of the list route.
- b8bfa8d: When the `headers` function of `createClient()` throws or rejects, the call resolves with `{ ok: false }` and the code `NETWORK_ERROR`. Before, the call rejected.
- e0db4e4: `image/*` in `files()` leaves out SVG, and `text/*` leaves out HTML and XML. A browser runs the scripts in such a file when the application serves it. List the type itself, such as `image/svg+xml`, to accept it.
- 3a2a504: Small defects of the server, the contract client and the CLI:

  - A handler, a middleware or an exception filter can return `fetch(upstream)` for a compressed answer: the headers of the encoded body are left out, because `fetch` has decoded it.
  - The client does not send a `null` value in `query`, and a `null` path parameter fails with VIBE9091. Both were sent as the text `null`.
  - `vibejs check` reports a failed test at the line that failed instead of the start of the test, with the whole message, the difference of a value that Vitest cuts, and the place of the throw when it is in another file.
  - A second `vibejs dev` on a slow machine finds the first server instead of deleting its lock and starting a second one.
  - `vibejs dev` logs a call of a server render to another origin, like the production server, and no longer fails when a Vite plugin logs a value that is not a string.
  - The commands that `vibejs generate` suggests keep `--singular`.
  - `create-vibejs --help` prints the usage.

- 0c1b6e4: Security: `filename` of an uploaded file is now only the last path part, without control characters. A client could send `../../etc/x`, so a handler that joined the name to a folder wrote outside that folder. The name is `''` when the client sent no name, `.` or `..`.
- Updated dependencies [aa2e2eb]
  - @usevibejs/errors@0.2.0

## 0.1.0

### Minor Changes

- b23d925: Initial release.

### Patch Changes

- Updated dependencies [b23d925]
  - @usevibejs/errors@0.1.0
