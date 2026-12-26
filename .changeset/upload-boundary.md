---
'@usevibejs/server': patch
---

Security: a `files()` upload whose multipart boundary is longer than 70 characters is now 400. One request with an 8 KB boundary could block the server for seconds. The search for an allowed boundary in a large upload is also faster.
