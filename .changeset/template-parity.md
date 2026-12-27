---
'@usevibejs/compiler': patch
'@usevibejs/ui': patch
---

`@click.right` and `@click.middle` run: they listen to `contextmenu` and `mouseup`, because a browser fires `click` only for the primary button. A handler that is `undefined`, as in `@click="maybe"`, is ignored instead of throwing. A dynamic argument that is `null`, as in `:[name]="value"`, sets no attribute; it set one named `null`.

`:value`, `:checked` and `:selected` also set the attribute, so `form.reset()` goes back to the bound state. A server render writes no `value="[object Object]"` for an object.
