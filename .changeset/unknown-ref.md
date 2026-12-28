---
'@usevibejs/ui': minor
---

`ref()` and `shallowRef()` without a type and a value are a ref of `unknown` instead of `any`, so a misspelled field of the value is a type error. Write `ref<User>()`.
