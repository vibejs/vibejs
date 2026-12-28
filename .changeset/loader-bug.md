---
'@usevibejs/ui': minor
---

`useAsync()` warns with VIBE7303 when its function throws a `TypeError`, a `ReferenceError`, a `RangeError` or a vibe.js error, and names the place. Such a bug looked like a failed request before. The value is still in `error`, and the warning fails a test.
