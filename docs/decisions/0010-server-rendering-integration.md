# 0010. Server rendering integration

- Status: Proposed
- Date: 2026-12-14

## Context

[0009](0009-server-rendering.md) put `renderToString`, `renderToStringAsync`, `hydrate` and `hydrateAsync` in `@usevibejs/ui`, but nothing connects them to an app. The `vibe()` Vite plugin rejected every server environment with VIBE4901, so Vite could not load a `.vibe` file for a server render. The renderer wrote into a fixed empty document, so the HTML had no module script, styles, charset or `lang`, and the app filled `<body>` while the client mounts into `#app`. `@usevibejs/server` serves `ui/dist` as files, and `vibejs dev` and `vibejs build` have no server entry for the UI.

## Decision

- The `vibe()` plugin compiles `.vibe` files for server environments with the same output as the browser and no hot-update code. VIBE4901 is retired.
- A server render writes into the app's own HTML document: `renderToStringAsync(app, { template, container })` mounts into the one `container` element of `template` (default `#app`), writes the `useHead()` records and the state into its head, and returns the whole document. The client hydrates the same element with `hydrateAsync(app, '#app')`.
- An app renders on the server when `ui/src/entry-server.ts` exists. It exports `render(ctx)`, typed by `Render` from `@usevibejs/ui/server`. `ui/src/main.ts` stays the client entry. Without the file, an app is a SPA as before. `vibejs g ssr` creates the file; there is no separate template.
- `createMemoryHistory(base, initial)` starts at the request location, so a server router needs no navigation before it is installed.
- The server bundle of the UI is built outside the public static root. A page request that fails to render is logged with a VIBE code and answered with the SPA document, which the browser renders as before.

## Consequences

- The client bundle does not change: the template support lives in `@usevibejs/ui/server`, which only server code imports.
- The template's own `<title>` stays in the document; a `useHead()` title is added after it, as in the browser.
- Data loaded before the router's first navigation settles, such as a query prefetched in a route guard, is in the HTML. `useAsync` still loads on the client after hydration.
- Build, the production server and `vibejs dev` follow in later changes that use this entry contract.

## Alternatives considered

- **Keep the fixed document.** The output could not load the client bundle, and adding one changed the body that hydration compares.
- **A `create-vibejs --ssr` template.** One fullstack template stays; an app opts in with one file.
- **Answer a failed render with a 500.** The SPA document keeps the page usable while the error is logged.
- **A server-side wait for `useAsync`.** It needs a component-level protocol; data loading in route guards covers the first release.
