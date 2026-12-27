---
'@usevibejs/cli': minor
---

`vibejs check` reports a link inside the app that no route of `ui/src/routes.ts` matches as VIBE8703: in `RouterLink`, `router.push()` and `replace()`, guards, `redirect` and the `href` of an `<a>`. A not-found route such as `/:pathMatch(.*)*` does not count as a match.
