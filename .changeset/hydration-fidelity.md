---
'@usevibejs/ui': patch
---

Hydration keeps text with `\r`, a `<table>` with rows but no `<tbody>`, and the static `display` of an element that `v-show` hides. A class or style from the parent can be removed again after hydration. A `v-if`, slot or dynamic component that shows something else than on the server is now the mismatch VIBE5307; before, the old content stayed without an error.
