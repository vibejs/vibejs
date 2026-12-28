---
'@usevibejs/cli': minor
---

`vibejs check` reports code without an effect as VIBE8725, such as `list.filter(…);` whose result nobody uses, the same code in both branches, an array as a condition, `Object.keys()` of a `Map` and `url.protocol === 'https'`.
