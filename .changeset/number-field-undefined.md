---
'@usevibejs/ui': minor
'@usevibejs/language-tools': minor
---

`v-model.number`, and `v-model` on `<input type="number">`, give `undefined` for a field that is empty or holds no number, and the type says so. The field used to write its text, such as `''`, into a ref of type `number`.
