---
'@usevibejs/cli': minor
---

`vibejs check` reports a test that did not run (`skip`, `skipIf()`, `todo`, `ctx.skip()`) as VIBE8305, and fails on `only`. `// vibe-allow VIBE8305: reason` before the test is an exception.
