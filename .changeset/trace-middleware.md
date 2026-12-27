---
'@usevibejs/server': minor
---

`TRACE`, `CONNECT` and `TRACK` requests no longer run the middleware of the app. No route takes these methods, and their body cannot be limited. Middleware that logs or counts every request does not see them.
