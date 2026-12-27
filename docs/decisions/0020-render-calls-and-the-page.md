# 0020. What the API calls of a server render share with the page

- Status: Accepted
- Date: 2026-12-27

## Context

[0010](0010-server-rendering-integration.md) gives `render()` a `fetch` that calls the app in process with the page's `cookie` and `authorization` headers. The rest of the exchange was lost. `ctx.ip` was `undefined` in these calls, so a guard that limits by address treated all visitors as one. A `Set-Cookie` header of a response never reached the browser, so an API that renews a session during a render signed the user out. A `HEAD` request for a page or a file was a 404, while the same `GET` was a 200.

## Decision

- An in-process call has the client address of the page request.
- The `Set-Cookie` headers of the in-process responses are added to the page, also when the render fails and the template is sent.
- A page that carries such a cookie is sent with `Cache-Control: private, no-store`, also when `render()` returned another value. A shared cache would give one visitor's session to others.
- `HEAD` outside `basePath` is answered as `GET`, without the body.
- A call to another origin is logged as VIBE9413 when it is refused, because a client can turn the refusal into a failed call that the page handles.
- `vibejs dev` follows the first three rules too.

## Consequences

- A page whose API calls set a cookie cannot be cached. Do not set cookies in the API calls of a page that should be.
- Calls of one render do not see each other's cookies: each sends the cookies of the page request.

## Alternatives considered

- **Leave the cookies to `render()`.** Every app would need the same code around its client, and a missing one shows only when a session is renewed.
- **Keep the `cache-control` of `render()`.** Most shared caches do not store a response with `Set-Cookie`, but the HTTP caching rules allow it.
- **A cookie jar for each render.** It would also pass new cookies to later calls. It needs the path, domain and expiry rules of a browser, and no app has asked for it.
