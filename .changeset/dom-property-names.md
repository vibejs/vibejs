---
'@usevibejs/compiler': patch
'@usevibejs/ui': patch
---

A binding whose name is a DOM property, such as `:srcObject`, `:readOnly`, `:volume` or `:onclick`, sets that property, also as a static `className` or `innerHTML`. A binding on a custom element sets the property when the element has it. Before, all of these were written as attributes without an error. `.prop` and `.attr` also work next to `v-bind="object"`.

A range input is no longer clamped by `min`, `max` or `step` values that are set after its value. VIBE5201 is reported for attributes on a component whose root `<slot>` holds a component. The router rejects empty items in a repeatable param (VIBE7118), and a link to `/.//host` stays on the site.
