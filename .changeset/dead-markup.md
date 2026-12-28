---
'@usevibejs/cli': minor
---

`vibejs check` reports a handler, a key or an attribute that never works as VIBE8723, such as `@click="() => save"`, `preventDefault()` after an `await`, a template ref that is read before its element is there, a random `:key`, the same `id` in every row, `disabled="false"` and a field whose changes nothing reads.
