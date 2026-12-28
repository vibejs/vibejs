# @usevibejs/ui

## 0.2.0

### Minor Changes

- ed93093: A checkbox, radio button or `<select>` with `:checked` or `:value` shows that state again after its `@change` handler. A checkbox used to stay checked when the change failed.
- ed93093: A form ignores the next submit while the promise of its `submit` handler runs, so a double click does not send twice. In development, VIBE5405 tells about a handler that is still pending after ten seconds.
- 80e3268: Add `hydrate()` so a client app reuses the HTML from `renderToString()`, and a mismatch is reported instead of rebuilding the tree.
- 45b7ea4: Unwrap a ref that a template reads from an import, as Vue does. `v-if="isOpen"` with an imported `isOpen` was always true and `todos.length` was `undefined`, because the template read the ref itself. Assignments and `v-model` now write to the imported ref. A template that reads `.value` of an imported ref must drop the `.value`; `vibejs check` reports each place.
- b8bfa8d: **Breaking:** `inject(key)` throws VIBE5206 when nothing provides the key, and VIBE5205 outside a setup, instead of a warning and `undefined`. Its type no longer contains `undefined`, so `inject(API)!` becomes `inject(API)`. For a value that may be absent, pass a default: `inject(key, null)`. An explicit `undefined` is a default too. Outside a setup a default is now returned. See "Migrating to 0.2" in the docs.
- 8380c6f: `useAsync()` warns with VIBE7303 when its function throws a `TypeError`, a `ReferenceError`, a `RangeError` or a vibe.js error, and names the place. Such a bug looked like a failed request before. The value is still in `error`, and the warning fails a test.
- 8380c6f: `<RouterView>` makes a new page when the path changes, so that the form, the draft or the data of `/users/1` is not left on `/users/2`. A change of the query or the hash keeps the page, and a layout stays while only its child changes. A route that has to keep its page when its params change says `reuse: true`. For a page that is replaced by another param, `onBeforeRouteLeave` and `beforeEnter` run; `onBeforeRouteUpdate` runs for a page that stays.
- ed93093: `v-model.number`, and `v-model` on `<input type="number">`, give `undefined` for a field that is empty or holds no number, and the type says so. The field used to write its text, such as `''`, into a ref of type `number`.
- 358eba7: A value that a template prints needs a text. An object, a list, a date, a function or a promise in `{{ }}`, in `v-text` or in a template string of the template is a type error that says what to write, and so is `{{ count && 'Some' }}`, which prints "0". A template string of the template takes no `undefined`, so ``:to="`/todos/${id}`"`` needs a value or a default.
- e1ccd06: Add `renderToString()` to render a component tree to one HTML document, including `useHead()` records.
- 22b18b3: A server render rejects with an error of a component that no `onErrorCaptured` hook handles, so the app falls back to the single-page app. Before, the component was missing from the page and hydration failed. `app.config.errorHandler` receives the error and does not count as handled. A component whose error is handled is rendered by the browser.

  `watchPostEffect()` and watchers without `immediate` no longer run on the server. The server HTML keeps `!important` in `:style` and the attributes of bound properties such as `:checked`, `:muted` and `:value` on a button.

  A `v-if` renders again when a component inside it changes its condition while it is created, as an error boundary does.

- f1c6e20: Add `renderToStringAsync()` so the first route is in the HTML document, and `hydrateAsync()` so the client reuses that document. A JSON `state` value round-trips through `readServerState()` for a query cache.
- b9f9ab2: **Breaking:** a route that changes data names the reads that it makes stale. `post`, `put`, `patch` and `del` routes have the required field `invalidates`: keys of GET routes in the same contract, routes of another contract such as `projects.get`, or `[]`. A missing or wrong list is a type error, and `defineContract()` throws VIBE9006 or VIBE9007. After a successful call, `useAsync()` runs again when its function called one of these routes with its `signal`, so pages no longer need `refresh()` after a change. A call without the signal warns VIBE7302 in development. The client's calls have `route`, and those of GET routes `onStale(listener)`, for query libraries. `vibejs routes --json` and the MCP tool `get_routes` show `invalidates`, and `vibejs generate resource` writes it. The script in the guide "Migrating to 0.2" adds an empty list to decide.
- ea685aa: **Breaking:** a warning of the runtime fails the test in which it appears, and so does an error in a component that nothing handles (VIBE5102). `expectWarning('VIBE5402')` from `@usevibejs/ui/testing` names a warning that a test causes on purpose, and fails the test when it does not appear. A setup file that imports `@usevibejs/ui/testing` covers every test file; the template has one. See "Migrating to 0.2" in the docs.
- 2208fe2: **Breaking:** `v-html`, `:innerHTML` and the `:srcdoc` of an `<iframe>` take only the type `TrustedHtml`, no longer a `string`. `trustHtml(html)` makes one from constant markup or from the output of a sanitizer. The `TrustedHTML` of the browser fits too. See "Migrating to 0.2" in the docs.

  A bound `href`, `src`, `action`, `formaction`, `data` or `xlink:href` no longer gets a `javascript:` URL. The attribute is removed, and VIBE5403 goes to the error handler of the app.

- 8380c6f: The `meta` of a route has only the keys that the app declares in `interface RouteMeta`. A misspelled key, such as `requireAuth`, is a type error in `defineRoutes()` and in a guard, and a key without `?` must be in the `meta` of every route. Before, `meta` took every key, and a typo opened a page to visitors.
- 12cb0fb: Small defects of the router, `useHead()`, styles and invalid nesting:

  - The compiler rejects elements that the HTML parser moves as VIBE2013: a block in `<p>`, `<a>` in `<a>`, `<button>` in `<button>`, `<form>` in `<form>`, and parts of a table in the wrong place. They failed in hydration before. A `<tr>` directly in `<table>` stays allowed.
  - `router.push()`, `router.replace()`, `router.resolve()` and redirects reject an address outside the app, such as `https://example.com/a` or `//example.com`, with VIBE7114, as `RouterLink` does. Before, they opened the path of that address inside the app. The full URL of a page of the app is rejected too: pass its path.
  - `useHead({ meta })` replaces the `<meta>` of `index.html` with the same `name`, `property` or `http-equiv` instead of adding a second one. It comes back when the component unmounts. A server render does the same with its template.
  - A development build warns with VIBE5404 when the browser ignores a number in `:style` because it has no unit, such as `width: 100` from a value of type `any`.

- 8380c6f: `ref()` and `shallowRef()` without a type and a value are a ref of `unknown` instead of `any`, so a misspelled field of the value is a type error. Write `ref<User>()`.
- e1e7d7b: **Breaking:** `useAsync()` opens the result of an API call. `data` holds only the response data, and `error` holds the HTTP or network failure, which used to be in `data`. Other functions behave as before. See "Migrating to 0.2" in the docs.

  `vibejs check` reports a `useAsync()` whose `error` nothing reads as VIBE8702.

- 9f7d06f: Add `createHead()` and `useHead()` for title, meta, and link tags, including the record list a server render can collect.

### Patch Changes

- f8cb2ce: The rejection of an async event handler written as a call, such as `@click="save()"`, and of an async lifecycle hook, such as `onMounted(async () => { ... })`, reaches `onErrorCaptured` and `app.config.errorHandler`, as for `@click="save"`. It was an unhandled rejection of the page before.
- 67399fb: Merge a name that a component gets from two sources, as Vue does. `class` with `:class`, `style` with `:style`, `v-model` with `@update:modelValue`, and `v-bind="$attrs"` with a listener or class of the component kept only one of the two. `class` and `style` in a `v-bind` object now also add to those of a plain element. Two listeners of one event reach the component as an array in `$attrs`.
- c60516a: `createApp()` takes the props of its root component: `createApp(List, { items: ['a'] })` compiles when `List.vibe` has a required prop, and a missing or wrong prop is a type error.
- 09ee76a: `:hidden="false"` no longer hides the element. `:innerHTML` and `:textContent` set the content of the element, as in Vue, instead of an attribute; like `v-html`, only pass `:innerHTML` content you trust. A `:style` length that is a number, such as `{ width: 100 }`, is now a type error, because the browser ignores it: write the unit.
- b7de832: A binding whose name is a DOM property, such as `:srcObject`, `:readOnly`, `:volume` or `:onclick`, sets that property, also as a static `className` or `innerHTML`. A binding on a custom element sets the property when the element has it. Before, all of these were written as attributes without an error. `.prop` and `.attr` also work next to `v-bind="object"`.

  A range input is no longer clamped by `min`, `max` or `step` values that are set after its value. VIBE5201 is reported for attributes on a component whose root `<slot>` holds a component. The router rejects empty items in a repeatable param (VIBE7118), and a link to `/.//host` stays on the site.

- 893e9e7: Three faults that writing a first larger app brought up:

  - `createApp(App).use(router).provide(KEY, value)` shows the first page also when a guard injects `KEY`. The guards of the first navigation now start after the setup of the app. Before, the page stayed empty with VIBE5206.
  - `Test.createTestingModule({ imports: [AppModule], ...appOptions })` takes `AppModule` as the root, so a global guard sees its providers. Before, it failed with VIBE9102 although the app started.
  - With `static: { spa: true }`, a missing script, image or other file is a 404. Before, the answer was `index.html` with status 200. A page whose address ends like a file still gets `index.html`, because the browser asks for HTML.

- 19646ab: Hydration keeps text with `\r`, a `<table>` with rows but no `<tbody>`, and the static `display` of an element that `v-show` hides. A class or style from the parent can be removed again after hydration. A `v-if`, slot or dynamic component that shows something else than on the server is now the mismatch VIBE5307; before, the old content stayed without an error.
- f4a9afc: `useHead({ title })` replaces the `<title>` of `index.html` instead of adding a second one, which browsers ignored. The title of the page comes back when the component unmounts. A server render does the same with the title of its template.
- 5d8dcdd: A component whose root is chosen with `v-if`, `v-else-if` and `v-else` gets the `class`, `style` and listeners of its parent in every branch, also when the branch is a component. A root with `v-bind="$attrs"` or `v-bind="{ ...$attrs }"` no longer runs the parent's listener twice and gets its class once.
- 251e789: `triggerRef()` on a `shallowRef` list updates the `v-for` rows whose item changed in place. The defaults in slot props and `v-for` patterns, such as `v-slot="{ a = foo }"`, read the names of the script instead of failing with a `ReferenceError`. A function `:ref` on an element is typed with `Element | null`, so `:ref="(el) => (input = el)"` passes the type check. The name `_enter` is reserved like the other generated names.
- b55254e: Security: server rendering escapes all text. With a `template`, the `useHead()` title and the text of a `<textarea>` were written as HTML, so `</title><script>` in a value ran in the browser. `&` in attributes and `;` in `:style` values are escaped too, and a tag or attribute whose name is not valid is left out, as in the browser.
- cebaa3b: A server render no longer runs `onBeforeMount`, `onMounted`, `onBeforeUnmount` and `onUnmounted`. They run only in the browser, after hydration. An `onMounted` that read `window` failed on the server, and an async one that rejected ended the server process. A component that starts something in setup and stops it in `onBeforeUnmount` should stop it with `onScopeDispose()`, which still runs on the server.
- 563c848: Security: keep one visitor's data out of another visitor's page.

  - The `useHead()` records and effects of a server render that failed stayed in memory, and a later page could contain them. Each render now has its own head, and it is closed after an error too.
  - A rendered page is sent with `Cache-Control: private, no-store`. Return your own `cache-control` header from `render()` to cache a page.
  - The docs no longer advise keeping the signed-in user or a cart at module scope, which all requests on a server share. Provide such state with `app.provide()`.

- 4b3c860: `renderToStringAsync()` without a `template` writes a `state` that contains `$'`, `$&` or `$$` as it is. These were expanded into parts of the page, which broke the JSON or changed the value.
- 7126731: `@click.right` and `@click.middle` run: they listen to `contextmenu` and `mouseup`, because a browser fires `click` only for the primary button. A handler that is `undefined`, as in `@click="maybe"`, is ignored instead of throwing. A dynamic argument that is `null`, as in `:[name]="value"`, sets no attribute; it set one named `null`.

  `:value`, `:checked` and `:selected` also set the attribute, so `form.reset()` goes back to the bound state. A server render writes no `value="[object Object]"` for an object.

- 6d5138d: Fix `v-model` fields that did not show their model. A radio button or checkbox with `v-model` before `:value` is checked, a `<select>` selects its model again when its options change, `v-model.number` and `v-model.trim` on a component convert the value, and `renderToString()` fills the fields of `v-model` instead of logging VIBE5102.
- Updated dependencies [aa2e2eb]
  - @usevibejs/errors@0.2.0

## 0.1.0

### Minor Changes

- b23d925: Initial release.

### Patch Changes

- Updated dependencies [b23d925]
  - @usevibejs/errors@0.1.0
