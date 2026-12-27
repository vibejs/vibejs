---
'@usevibejs/ui': minor
---

**Breaking:** `inject(key)` throws VIBE5206 when nothing provides the key, and VIBE5205 outside a setup, instead of a warning and `undefined`. Its type no longer contains `undefined`, so `inject(API)!` becomes `inject(API)`. For a value that may be absent, pass a default: `inject(key, null)`. An explicit `undefined` is a default too. Outside a setup a default is now returned. See "Migrating to 0.2" in the docs.
