---
'@usevibejs/ui': minor
---

`<RouterView>` makes a new page when the path changes, so that the form, the draft or the data of `/users/1` is not left on `/users/2`. A change of the query or the hash keeps the page, and a layout stays while only its child changes. A route that has to keep its page when its params change says `reuse: true`. For a page that is replaced by another param, `onBeforeRouteLeave` and `beforeEnter` run; `onBeforeRouteUpdate` runs for a page that stays.
