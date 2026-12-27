---
'@usevibejs/ui': minor
'@usevibejs/cli': minor
'create-vibejs': minor
---

**Breaking:** `useAsync()` opens the result of an API call. `data` holds only the response data, and `error` holds the HTTP or network failure, which used to be in `data`. Other functions behave as before. See "Migrating to 0.2" in the docs.

`vibejs check` reports a `useAsync()` whose `error` nothing reads as VIBE8702.
