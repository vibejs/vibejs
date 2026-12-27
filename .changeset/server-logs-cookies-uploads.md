---
'@usevibejs/server': patch
---

- `ctx.cookies.delete()` takes `secure`, `httpOnly` and `sameSite` too. It always sent `Secure`, so over plain HTTP a browser kept a cookie that was set with `secure: false`.
- Log a response stream that breaks midway as VIBE9509. The client only saw the connection close and nothing was logged.
- `JsonLogger` writes the `errors` of an `AggregateError`, such as the failed shutdown hooks of VIBE9204.
- Read `filename*` of an upload with a language tag, such as `UTF-8'en'a%20b.png`, and use `filename` when `filename*` is badly encoded.
