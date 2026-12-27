---
'@usevibejs/compiler': minor
'@usevibejs/ui': minor
---

Unwrap a ref that a template reads from an import, as Vue does. `v-if="isOpen"` with an imported `isOpen` was always true and `todos.length` was `undefined`, because the template read the ref itself. Assignments and `v-model` now write to the imported ref. A template that reads `.value` of an imported ref must drop the `.value`; `vibejs check` reports each place.
