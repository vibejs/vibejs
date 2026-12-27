---
'@usevibejs/cli': minor
'@usevibejs/server': minor
'create-vibejs': minor
---

**Breaking:** `vibejs check` compares the API contract with `contracts.lock.json` and fails when they differ (VIBE8506) or when the file is missing (VIBE8507). It says in words what became looser or stricter for callers, such as a removed validation or a route that became public. `vibejs contract accept` writes the file; run it once in an app from 0.1 and commit the result. A schema without a JSON Schema is a warning (VIBE8508). New apps have the file, and the format step skips it. `servedRoutes()` of `@usevibejs/server` gives the route objects of an app.
