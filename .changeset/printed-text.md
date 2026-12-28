---
'@usevibejs/ui': minor
'@usevibejs/language-tools': minor
'@usevibejs/compiler': minor
---

A value that a template prints needs a text. An object, a list, a date, a function or a promise in `{{ }}`, in `v-text` or in a template string of the template is a type error that says what to write, and so is `{{ count && 'Some' }}`, which prints "0". A template string of the template takes no `undefined`, so ``:to="`/todos/${id}`"`` needs a value or a default.
