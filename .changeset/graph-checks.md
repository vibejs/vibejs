---
'@usevibejs/server': minor
---

Three mistakes in the module graph are errors at the start, in tests and in `vibejs check`: a handler method with the name of another route of its contract (VIBE9310), a module that needs `forRoot()` and is imported without it (VIBE9311), and two global modules that export the same token, where the first one silently won (VIBE9312). A module declares `static readonly requiresForRoot = true` to need `forRoot()`; a module that is empty without it needs no field. An app that starts today can fail with these errors: rename the method, call `forRoot()` or import the global module once.
