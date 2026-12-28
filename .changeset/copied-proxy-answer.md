---
'@usevibejs/server': patch
---

Fix the answer of a proxy middleware that another middleware copies. `fetch()` decodes a compressed body and keeps the headers of the encoded one, so `new Response(res.body, res)`, as the docs show it, sent a decoded body with `content-encoding: gzip`, and the client failed with "incorrect header check". `next()` gives a response whose headers fit its body now.
