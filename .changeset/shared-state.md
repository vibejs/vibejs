---
'@usevibejs/cli': minor
---

`vibejs check` reports state that all visitors of a server render share as VIBE8710. In a project with `entry-server.ts` it finds a `ref()`, `reactive()`, `let`, `Map`, `Set`, array or object at the top level of a module that a function changes, also inside the result of a function or a class of the project, and an app, a router or a `QueryClient` that is created once for all requests. Values that nobody changes, and changes that run only in the browser, are not reported.
