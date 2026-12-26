---
'@usevibejs/server': patch
---

Security: apply `bodyLimit` to every request body, whoever reads it. Middleware and handlers that read the body themselves, such as `ctx.req.text()`, had no limit when the request sent no `content-length` header. A refused body also no longer blocks the next request on the same connection.
