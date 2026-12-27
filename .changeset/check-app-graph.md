---
'@usevibejs/cli': minor
'@usevibejs/server': minor
'create-vibejs': minor
---

`vibejs check` has a new step, `app`. It loads the server's app module, builds nothing, and reports what would fail when the server starts: a route without a handler, a provider that no module registers, a dependency cycle, a wrong export. It also reports a controller or module that is not part of the app (VIBE8505). The step runs the top-level code of the server files, so read environment variables when a provider is built. `inspect()` takes the tokens that classes inject as an optional third argument. Commands that load the app no longer print its output on stdout or wait for the handles it leaves open.
