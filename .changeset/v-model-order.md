---
'@usevibejs/compiler': patch
'@usevibejs/ui': patch
---

Fix `v-model` fields that did not show their model. A radio button or checkbox with `v-model` before `:value` is checked, a `<select>` selects its model again when its options change, `v-model.number` and `v-model.trim` on a component convert the value, and `renderToString()` fills the fields of `v-model` instead of logging VIBE5102.
