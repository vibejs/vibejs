---
'@usevibejs/server': patch
---

Fix requests under `listen()` that are used to make another request. Middleware that replaced a GET request, `next(new Request(req, ...))`, got a 500 for every request, and `new Request(ctx.req)` or `fetch(ctx.req)` failed in a handler. A replaced request also keeps `ctx.ip` now.

`ctx.signal` of a request with a body could stay silent after the client was gone, so a stream that only listened to it kept running.
