---
'@usevibejs/server': patch
---

Add the CORS headers to two more responses, which a page on another origin could not read: an error that middleware after `cors()` throws, such as a 429 of a rate limit, and the 503 while the app closes.

`next()` in middleware no longer rejects when a later middleware throws. It resolves to the problem response, as it already did for an error of a guard or a handler.
