---
'@usevibejs/cli': minor
---

`vibejs check` compares templates with WAI-ARIA and the HTML standard and reports a control without a name or a key as VIBE8724: a field without a label, a button with only an icon, a `<div>` with a click handler, an unknown role, `autocomplete` value or input type, an id in `for` that no element has, and an `index.html` without `lang`.
