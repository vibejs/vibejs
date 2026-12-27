---
'@usevibejs/cli': minor
---

`vibejs check` reports a plugin, a middleware, a guard, an interceptor, an exception filter or a module that is created and that nothing uses as VIBE8706: a call on a line of its own, an unused variable, function or class, an export that no other file names, and a guard that is only in `providers`. Exports of a package with `exports` in its `package.json` are not checked.
