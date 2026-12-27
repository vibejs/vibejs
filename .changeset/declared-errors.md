---
'@usevibejs/cli': minor
---

`vibejs check` reports an error code that a route declares but its handler never answers with, or answers with another status (VIBE8705). It reads the handler, the functions, services and error classes of the project that the handler uses, and the guards, interceptors and filters around it. It reports nothing when some of that code cannot be followed.
