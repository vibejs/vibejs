---
'@usevibejs/ui': patch
---

A server render no longer runs `onBeforeMount`, `onMounted`, `onBeforeUnmount` and `onUnmounted`. They run only in the browser, after hydration. An `onMounted` that read `window` failed on the server, and an async one that rejected ended the server process. A component that starts something in setup and stops it in `onBeforeUnmount` should stop it with `onScopeDispose()`, which still runs on the server.
