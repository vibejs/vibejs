---
'@usevibejs/compiler': patch
'@usevibejs/ui': patch
---

`:hidden="false"` no longer hides the element. `:innerHTML` and `:textContent` set the content of the element, as in Vue, instead of an attribute; like `v-html`, only pass `:innerHTML` content you trust. A `:style` length that is a number, such as `{ width: 100 }`, is now a type error, because the browser ignores it: write the unit.
