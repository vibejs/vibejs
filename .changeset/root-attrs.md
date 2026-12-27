---
'@usevibejs/compiler': patch
'@usevibejs/ui': patch
---

A component whose root is chosen with `v-if`, `v-else-if` and `v-else` gets the `class`, `style` and listeners of its parent in every branch, also when the branch is a component. A root with `v-bind="$attrs"` or `v-bind="{ ...$attrs }"` no longer runs the parent's listener twice and gets its class once.
