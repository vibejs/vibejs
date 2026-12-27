---
'@usevibejs/compiler': patch
'@usevibejs/ui': patch
---

`triggerRef()` on a `shallowRef` list updates the `v-for` rows whose item changed in place. The defaults in slot props and `v-for` patterns, such as `v-slot="{ a = foo }"`, read the names of the script instead of failing with a `ReferenceError`. A function `:ref` on an element is typed with `Element | null`, so `:ref="(el) => (input = el)"` passes the type check. The name `_enter` is reserved like the other generated names.
