---
'@usevibejs/cli': minor
---

VIBE8711 also reports a change of data that belongs to other code: of a prop, of the source or the result of a `computed()`, of a `Date`, `URLSearchParams`, `Headers` or `FormData` in a ref, and of one object of a module that every component gets as the start value of its ref. VIBE8704 also reports a `ref()` that only copies a prop or another ref, and values taken from `useRoute()` or a ref by destructuring. It no longer reports the params of a page, because each path has a page of its own.
