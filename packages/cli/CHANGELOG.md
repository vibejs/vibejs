# @usevibejs/cli

## 0.2.0

### Minor Changes

- 0bc7f4b: VIBE8703 also reports an `<a href>` or `location.href` that loads the whole app again for one of its own pages, a relative `to`, the `src` of a picture that is not in `ui/public`, text in a query without `encodeURIComponent()`, and `route.query.q as string`.
- d83f1d1: `vibejs generate resource` writes the id of a record as a branded type, so server code cannot pass the id of one record for another.
- 8a7e7ad: `vibejs check` has a new step, `app`. It loads the server's app module, builds nothing, and reports what would fail when the server starts: a route without a handler, a provider that no module registers, a dependency cycle, a wrong export. It also reports a controller or module that is not part of the app (VIBE8505). The step runs the top-level code of the server files, so read environment variables when a provider is built. `inspect()` takes the tokens that classes inject as an optional third argument. Commands that load the app no longer print its output on stdout or wait for the handles it leaves open.
- 7f94e9d: `vibejs check` has a new step, `rules`, for mistakes that fail without a message. The first rule, VIBE8701, reports the result of an API call that nothing reads. A comment `// vibe-allow VIBE8701: reason` turns one error off. The step needs a stable TypeScript 7.1 or later.
- d489bc5: A new app has 20 more lint rules, `noFallthroughCasesInSwitch`, and `expect.requireAssertions` and `restoreMocks` for Vitest. `JSON.parse()` and `.json()` give `unknown` in it. `vibejs check` names the settings that an older app does not have in a VIBE8713 warning, with the code to add.
- 7e307a7: `vibejs check` fails on every `.vibe` file that the compiler refuses. An empty `{{ }}` passed before, because `tsc` accepts it. The lint rules with types, such as `typescript/no-floating-promises` and `typescript/no-base-to-string`, now know the types of `defineProps()`, `defineModel()` and the other macros.
- 74681cf: **Breaking:** `vibejs check` compares the API contract with `contracts.lock.json` and fails when they differ (VIBE8506) or when the file is missing (VIBE8507). It says in words what became looser or stricter for callers, such as a removed validation or a route that became public. `vibejs contract accept` writes the file; run it once in an app from 0.1 and commit the result. A schema without a JSON Schema is a warning (VIBE8508). New apps have the file, and the format step skips it. `servedRoutes()` of `@usevibejs/server` gives the route objects of an app.
- 0bc7f4b: VIBE8711 also reports a change of data that belongs to other code: of a prop, of the source or the result of a `computed()`, of a `Date`, `URLSearchParams`, `Headers` or `FormData` in a ref, and of one object of a module that every component gets as the start value of its ref. VIBE8704 also reports a `ref()` that only copies a prop or another ref, and values taken from `useRoute()` or a ref by destructuring. It no longer reports the params of a page, because each path has a page of its own.
- 1e9755c: `vibejs check` reports a link inside the app that no route of `ui/src/routes.ts` matches as VIBE8703: in `RouterLink`, `router.push()` and `replace()`, guards, `redirect` and the `href` of an `<a>`. A not-found route such as `/:pathMatch(.*)*` does not count as a match.
- 358eba7: `vibejs check` reports a handler, a key or an attribute that never works as VIBE8723, such as `@click="() => save"`, `preventDefault()` after an `await`, a template ref that is read before its element is there, a random `:key`, the same `id` in every row, `disabled="false"` and a field whose changes nothing reads.
- a4d67a8: `vibejs check` reports an error code that a route declares but its handler never answers with, or answers with another status (VIBE8705). It reads the handler, the functions, services and error classes of the project that the handler uses, and the guards, interceptors and filters around it. It reports nothing when some of that code cannot be followed.
- 9c65c35: `vibejs dev` sends the pages through the middleware of `appOptions` when `main.ts` sets `static`, as the built app does. A redirect, a refusal or a `Content-Security-Policy` that breaks a page now shows in development. The policy gets a nonce for the styles that Vite adds as `<style>` elements; everything else that it forbids stays forbidden.
- 5461d54: `vibejs check` reports two more kinds of tests that check nothing as VIBE8305: a test file that no project of the Vitest config includes, and an `expect()` that cannot fail. Examples are `expect(wrapper.find('.total')).toBeTruthy()`, `expect(true).toBe(true)` and `not.toThrow()` on an async function.
- aa2e2eb: The text of an error has a line with the command that explains it without a network: `Explain: vibejs explain VIBE9102`. A production build of the UI still prints only the code and the link.
- 2cf3fe7: `vibejs check` reports a form whose submit loads the page again as VIBE8707: `@submit` without `.prevent` when the handler does not take the event, and a `<button>` with `@click` that submits a form without a submit handler.
- 42c72aa: `vibejs check` reports a value that setup reads once from a ref, a prop or the route and that the page uses later as VIBE8704, such as `const id = route.params.id`. Values that are meant to be the first ones are free: the argument of `ref()`, and names that start with `initial`, `default` or `original`.
- 1dbe2a4: `vibejs generate resource users` also writes `ui/src/pages/UsersPage.vibe` with a test, and adds the route `/users`. The page lists the resource and has a loading, an error and an empty state. `vibejs generate page` still writes a page with only a heading. A page that the app already has under this name stays as it is.
- 48c3d59: `vibejs check` reports an API result whose failure nobody sees as VIBE8709: code that runs only when `r.ok` is true, without an `else`, and a failure that is only logged to the console of the browser.
- c748338: `vibejs check` reports a change that the screen does not show as VIBE8711: inside the value of a `shallowRef()` or of the `data` of `useAsync()` without a new value or `triggerRef()`, inside an item when only a copy of the list is assigned, and inside a plain object that the template of a component shows.
- 6a526a5: `vibejs check` reports input without a limit (VIBE8716): a text, a list or a number in the body, the query or the path of a served route, a schema that accepts fields it does not name, and a response that can hold anything. It also reports a `fetch()` on the server without a `signal`, a number read from the address of the page without a check, and a regular expression that can take exponential time. `vibejs g resource` writes a contract with a limit.
- aa2e2eb: A library can register its own error codes: `"vibejs": { "errors": "./dist/errors.json" }` in its `package.json` names a JSON file with the message, the fixes and the docs link of each code. `vibejs explain` and `vibejs docs` explain these codes offline, and `vibejs check` shows their fixes when such an error fails a test. A test that fails with a `VIBE####` error now shows its fixes too.

  The block in `AGENTS.md` lists the installed `@usevibejs/*` libraries with the path of their docs. It also describes `access`, the step `rules` and `vibe-allow`. Run `vibejs agents sync` to update it.

- d83f1d1: `vibejs check` lints and format-checks the scripts in `.vibe` files, and `--fix` formats them. They were skipped without a message.
- 0b4ecd9: `vibejs check` compares templates with WAI-ARIA and the HTML standard and reports a control without a name or a key as VIBE8724: a field without a label, a button with only an icon, a `<div>` with a click handler, an unknown role, `autocomplete` value or input type, an id in `for` that no element has, and an `index.html` without `lang`.
- 0b4ecd9: `vibejs check` reports code without an effect as VIBE8725, such as `list.filter(…);` whose result nobody uses, the same code in both branches, an array as a condition, `Object.keys()` of a `Map` and `url.protocol === 'https'`.
- d83f1d1: `vibejs check` reports a test that did not run (`skip`, `skipIf()`, `todo`, `ctx.skip()`) as VIBE8305, and fails on `only`. `// vibe-allow VIBE8305: reason` before the test is an exception.
- 358eba7: `vibejs check` reports code that the page shows as text as VIBE8722: `{{ }}` or `${}` in an attribute that is not bound, single braces, a brace too many, a `//` comment in a template, and invisible characters that change the direction of the text.
- 2669f7b: `vibejs contract accept` writes nothing while a route that needed a login is open to everyone, until `--public "GET /api/projects/:id"` names it.
- 6a526a5: `vibejs check` asks for a reason next to a setting that is weaker than the default (VIBE8717), such as `httpOnly: false`, a secret with a default value or an app that listens without `enableShutdownHooks()`. It reports an error that nobody learns of (VIBE8718), such as `ctx.fail()` inside a `try` with its own `catch`, or the body of a `fetch()` that is read without a look at `ok`. VIBE8706 also reports a method named like a lifecycle hook that the server does not know.
- c7a70f1: `vibejs check` reports a condition on a ref object, such as `v-if="users.loading"` after `const users = useAsync(load)`, as VIBE8708. Such a condition always has the same result.
- 6a526a5: `vibejs check` follows the data of a request. VIBE8714 reports data of one request that a service or a module variable keeps, so that the next request can read it. VIBE8715 reports text of a user that becomes SQL, HTML, a shell command, a redirect, the address of a `fetch()` on the server or a regular expression.
- 3b06709: **Breaking:** every route says who may call it. A route definition has the required field `access`: `'public'`, or a name such as `'user'`. A route that is not public needs a guard that grants the name with `static access`, on the method, on the controller or in `AppOptions.guards`. The server does not start, and `vibejs check` fails, for a route without `access` (VIBE9308) or without its guard (VIBE9309). `ctx.route.def.access` tells a guard who may call the route. `vibejs routes --json` and the MCP tool `get_routes` show the access, and `vibejs generate resource` needs `--access <public|name>`. The guide "Migrating to 0.2" shows the script that updates contracts.
- 0bc7f4b: `vibejs check` reports code that the screen does not follow as VIBE8719: a plain `let` that the template shows and a function changes, a `computed()` that reads the clock, the storage or the window, a ref or prop that a loader reads only after its first `await`, a `watch()` without `deep` on an object whose fields change, a watcher that only fills an empty ref, and a script that writes the text of an element that the template fills.
- 91b4363: `vibejs check` reports state that all visitors of a server render share as VIBE8710. In a project with `entry-server.ts` it finds a `ref()`, `reactive()`, `let`, `Map`, `Set`, array or object at the top level of a module that a function changes, also inside the result of a function or a class of the project, and an app, a router or a `QueryClient` that is created once for all requests. Values that nobody changes, and changes that run only in the browser, are not reported.
- b9f9ab2: **Breaking:** a route that changes data names the reads that it makes stale. `post`, `put`, `patch` and `del` routes have the required field `invalidates`: keys of GET routes in the same contract, routes of another contract such as `projects.get`, or `[]`. A missing or wrong list is a type error, and `defineContract()` throws VIBE9006 or VIBE9007. After a successful call, `useAsync()` runs again when its function called one of these routes with its `signal`, so pages no longer need `refresh()` after a change. A call without the signal warns VIBE7302 in development. The client's calls have `route`, and those of GET routes `onStale(listener)`, for query libraries. `vibejs routes --json` and the MCP tool `get_routes` show `invalidates`, and `vibejs generate resource` writes it. The script in the guide "Migrating to 0.2" adds an empty list to decide.
- 0bc7f4b: `vibejs check` reports what a component or a composable starts and never stops as VIBE8720: an interval, a listener on `window` or `document`, an observer of the document, a `WebSocket` and the like. It also reports a watcher whose old timer still fires or whose old answer can replace the new one, and an `onMounted()` that loads by a prop.
- 2208fe2: **Breaking:** `v-html`, `:innerHTML` and the `:srcdoc` of an `<iframe>` take only the type `TrustedHtml`, no longer a `string`. `trustHtml(html)` makes one from constant markup or from the output of a sanitizer. The `TrustedHTML` of the browser fits too. See "Migrating to 0.2" in the docs.

  A bound `href`, `src`, `action`, `formaction`, `data` or `xlink:href` no longer gets a `javascript:` URL. The attribute is removed, and VIBE5403 goes to the error handler of the app.

- 6afac87: `vibejs check` reports a plugin, a middleware, a guard, an interceptor, an exception filter or a module that is created and that nothing uses as VIBE8706: a call on a line of its own, an unused variable, function or class, an export that no other file names, and a guard that is only in `providers`. Exports of a package with `exports` in its `package.json` are not checked.
- 0bc7f4b: `vibejs check` reports a prop that its component never reads and an event that it never emits as VIBE8721.
- e1e7d7b: **Breaking:** `useAsync()` opens the result of an API call. `data` holds only the response data, and `error` holds the HTTP or network failure, which used to be in `data`. Other functions behave as before. See "Migrating to 0.2" in the docs.

  `vibejs check` reports a `useAsync()` whose `error` nothing reads as VIBE8702.

- a002bb8: `vibejs check` reports a field such as `todo.title` where an id is expected as VIBE8712: in an argument whose parameter is named `id` or ends in `Id`, and in the `params` of a route.

### Patch Changes

- e61d773: Rendered pages and static files:

  - Send the cookies that the API calls of a server render set, such as a renewed session, with the page. They were lost. Such a page is always sent with `Cache-Control: private, no-store`. `vibejs dev` does the same.
  - Answer `HEAD` for pages and static files like `GET`. It was a 404.
  - Log a render `fetch` to another origin as VIBE9413, also when the page handles the failed call.

- 074afc1: Require Vite 8.3.7 or later, which fixes a remote code execution problem in a dev server that is open to the network (GHSA-p4f5-76q4-ffq7). `@usevibejs/cli` no longer asks for one exact Vite version, so an app can take Vite updates on its own, and new apps start on Vite 8.4.2.
- 3a2a504: Small defects of the server, the contract client and the CLI:

  - A handler, a middleware or an exception filter can return `fetch(upstream)` for a compressed answer: the headers of the encoded body are left out, because `fetch` has decoded it.
  - The client does not send a `null` value in `query`, and a `null` path parameter fails with VIBE9091. Both were sent as the text `null`.
  - `vibejs check` reports a failed test at the line that failed instead of the start of the test, with the whole message, the difference of a value that Vitest cuts, and the place of the throw when it is in another file.
  - A second `vibejs dev` on a slow machine finds the first server instead of deleting its lock and starting a second one.
  - `vibejs dev` logs a call of a server render to another origin, like the production server, and no longer fails when a Vite plugin logs a value that is not a string.
  - The commands that `vibejs generate` suggests keep `--singular`.
  - `create-vibejs --help` prints the usage.

- 793ee3d: VIBE8720 also reports an interval of a service that nothing stops, so it goes on after `app.close()`.
- 563c848: Security: keep one visitor's data out of another visitor's page.

  - The `useHead()` records and effects of a server render that failed stayed in memory, and a later page could contain them. Each render now has its own head, and it is closed after an error too.
  - A rendered page is sent with `Cache-Control: private, no-store`. Return your own `cache-control` header from `render()` to cache a page.
  - The docs no longer advise keeping the signed-in user or a cart at module scope, which all requests on a server share. Provide such state with `app.provide()`.

- f8829e6: New apps use the stable TypeScript 7.1.2 instead of a nightly, and `vibejs check` suggests `typescript@latest` when the installed TypeScript is missing or older than 7.1.
- 5154605: Serve a built UI from the API process with `static: { root, spa }`.
- 2b7a740: Add `AppOptions.trustProxy`, so `ctx.ip` is the client and not the proxy in front of the app. It is off by default, and then forwarded headers are ignored. Use `'loopback'` or a list of proxy addresses; `true` trusts the first address of `X-Forwarded-For`, which a client can forge unless the proxy replaces the header.

  `ctx.ip` was `undefined` in the API calls of a server-rendered page. It is now the address of the page request, also in `vibejs dev`.

- Updated dependencies [f8cb2ce]
- Updated dependencies [67399fb]
- Updated dependencies [11469fe]
- Updated dependencies [09ee76a]
- Updated dependencies [b7de832]
- Updated dependencies [358eba7]
- Updated dependencies [aa2e2eb]
- Updated dependencies [a0237d6]
- Updated dependencies [45b7ea4]
- Updated dependencies [6076ce8]
- Updated dependencies [be7be4a]
- Updated dependencies [358eba7]
- Updated dependencies [5d8dcdd]
- Updated dependencies [074afc1]
- Updated dependencies [251e789]
- Updated dependencies [ed93093]
- Updated dependencies [7126731]
- Updated dependencies [12cb0fb]
- Updated dependencies [6d5138d]
  - @usevibejs/compiler@0.2.0
  - @usevibejs/errors@0.2.0

## 0.1.0

### Minor Changes

- b23d925: Initial release.

### Patch Changes

- Updated dependencies [b23d925]
  - @usevibejs/errors@0.1.0
  - @usevibejs/compiler@0.1.0
