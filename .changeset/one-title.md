---
'@usevibejs/ui': patch
---

`useHead({ title })` replaces the `<title>` of `index.html` instead of adding a second one, which browsers ignored. The title of the page comes back when the component unmounts. A server render does the same with the title of its template.
