# 0044. A new page for each path

- Status: Accepted
- Date: 2026-12-28

## Context

`<RouterView>` kept the page when only a param of its route changed. Everything that the page had read or made once stayed: after a change from `/projects/1` to `/projects/2` the form still held project 1 and saved it under the address of project 2, a draft for one record could be sent to another one, and data loaded in `onMounted()` was that of the old record. Types, tests of one page and the build say nothing. `onBeforeRouteLeave` did not run either, so a page that asks before a draft is lost did not ask.

Each page had to defend itself with a `watch()` on the param or a `:key` on the view, and a page without this defence looks right in a review.

## Decision

- `<RouterView>` makes a new instance when the record that it shows changes, or one of the params in the path of that record.
- The query and the hash do not count: a filter in the address belongs to the page that shows it.
- Only the params of the record's own path count, so a layout stays while its child changes. When a layout is replaced, the pages in it are too.
- `reuse: true` in a route keeps the page when only its params change. It does not join two routes: a page for two addresses is one route with an optional param.
- The guards follow the page. A page that another param replaces is left and entered: `onBeforeRouteLeave` and `beforeEnter` run. `onBeforeRouteUpdate` runs for a page that stays.

## Consequences

- State of one record cannot reach the page of another one, without any code in the page.
- A page that relied on staying loses its state on each param change until its route says `reuse: true` ([Migrating to 0.2](../guides/migrating-to-0.2.md)). Nothing reports this.
- A change of a param creates the DOM of the page again. A page where this costs too much, such as a file browser, has `reuse`.
- Two routes with the same component do not share an instance any more.
- With `reuse`, the page has to read its params reactively, as before.

## Alternatives considered

- **Keep the page and report the code that breaks.** `vibejs check` can see some of the cases, such as a prop copied into a `ref()`, but not a draft that belongs to one record.
- **`:key="route.path"` in the template of new apps.** It also replaces a layout when only its child changes, and an app that forgets it gets the old behavior without a message.
- **A new page for a query too.** A search field that writes to the address would lose its focus with each key.
- **An option of `<RouterView>` instead of the route.** The view would decide for all its pages, but only the page knows whether it can stay.
