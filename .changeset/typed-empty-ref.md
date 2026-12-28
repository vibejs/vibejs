---
'@usevibejs/ui': minor
---

`ref()` and `shallowRef()` without a value and without a type hold `undefined`, not `any`. Give the type of the later value: `ref<Todo>()`.
