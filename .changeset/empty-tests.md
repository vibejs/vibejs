---
'@usevibejs/cli': minor
---

`vibejs check` reports two more kinds of tests that check nothing as VIBE8305: a test file that no project of the Vitest config includes, and an `expect()` that cannot fail. Examples are `expect(wrapper.find('.total')).toBeTruthy()`, `expect(true).toBe(true)` and `not.toThrow()` on an async function.
