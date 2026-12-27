---
'@usevibejs/server': minor
'@usevibejs/cli': patch
---

Add `AppOptions.trustProxy`, so `ctx.ip` is the client and not the proxy in front of the app. It is off by default, and then forwarded headers are ignored. Use `'loopback'` or a list of proxy addresses; `true` trusts the first address of `X-Forwarded-For`, which a client can forge unless the proxy replaces the header.

`ctx.ip` was `undefined` in the API calls of a server-rendered page. It is now the address of the page request, also in `vibejs dev`.
