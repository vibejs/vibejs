---
'@usevibejs/cli': minor
---

VIBE8703 also reports an `<a href>` or `location.href` that loads the whole app again for one of its own pages, a relative `to`, the `src` of a picture that is not in `ui/public`, text in a query without `encodeURIComponent()`, and `route.query.q as string`.
