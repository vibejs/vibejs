---
'@usevibejs/compiler': minor
'@usevibejs/language-tools': minor
---

Report a template that writes to a plain `let` variable, as in `@click="open = !open"` or `v-model="open"` with `let open = false`. The write never changed the screen. It is now the compiler error `VIBE2512`, or a type error when only the type shows that the variable holds no ref. Hold the value in a `ref()`. A `let` that holds a ref can still be written, and a `:ref` function can still store its element in any `let`.
