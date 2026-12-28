---
'@usevibejs/ui': minor
---

The `meta` of a route has only the keys that the app declares in `interface RouteMeta`. A misspelled key, such as `requireAuth`, is a type error in `defineRoutes()` and in a guard, and a key without `?` must be in the `meta` of every route. Before, `meta` took every key, and a typo opened a page to visitors.
