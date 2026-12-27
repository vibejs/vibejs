---
'@usevibejs/ui': patch
'@usevibejs/server': patch
'@usevibejs/cli': patch
---

Security: keep one visitor's data out of another visitor's page.

- The `useHead()` records and effects of a server render that failed stayed in memory, and a later page could contain them. Each render now has its own head, and it is closed after an error too.
- A rendered page is sent with `Cache-Control: private, no-store`. Return your own `cache-control` header from `render()` to cache a page.
- The docs no longer advise keeping the signed-in user or a cart at module scope, which all requests on a server share. Provide such state with `app.provide()`.
