---
'@usevibejs/ui': patch
---

Security: server rendering escapes all text. With a `template`, the `useHead()` title and the text of a `<textarea>` were written as HTML, so `</title><script>` in a value ran in the browser. `&` in attributes and `;` in `:style` values are escaped too, and a tag or attribute whose name is not valid is left out, as in the browser.
