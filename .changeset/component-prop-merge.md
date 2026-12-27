---
'@usevibejs/compiler': patch
'@usevibejs/ui': patch
---

Merge a name that a component gets from two sources, as Vue does. `class` with `:class`, `style` with `:style`, `v-model` with `@update:modelValue`, and `v-bind="$attrs"` with a listener or class of the component kept only one of the two. `class` and `style` in a `v-bind` object now also add to those of a plain element. Two listeners of one event reach the component as an array in `$attrs`.
