---
'@usevibejs/compiler': minor
'@usevibejs/ui': minor
---

- The compiler rejects elements that the HTML parser moves as VIBE2013: a block in `<p>`, `<a>` in `<a>`, `<button>` in `<button>`, `<form>` in `<form>`, and parts of a table in the wrong place. They failed in hydration before. A `<tr>` directly in `<table>` stays allowed.
- `router.push()`, `router.replace()`, `router.resolve()` and redirects reject an address outside the app, such as `https://example.com/a` or `//example.com`, with VIBE7114, as `RouterLink` does. Before, they opened the path of that address inside the app. The full URL of a page of the app is rejected too: pass its path.
- `useHead({ meta })` replaces the `<meta>` of `index.html` with the same `name`, `property` or `http-equiv` instead of adding a second one. It comes back when the component unmounts. A server render does the same with its template.
- A development build warns with VIBE5404 when the browser ignores a number in `:style` because it has no unit, such as `width: 100` from a value of type `any`.
