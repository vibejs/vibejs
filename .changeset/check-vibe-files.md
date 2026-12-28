---
'@usevibejs/cli': minor
---

`vibejs check` fails on every `.vibe` file that the compiler refuses. An empty `{{ }}` passed before, because `tsc` accepts it. The lint rules with types, such as `typescript/no-floating-promises` and `typescript/no-base-to-string`, now know the types of `defineProps()`, `defineModel()` and the other macros.
