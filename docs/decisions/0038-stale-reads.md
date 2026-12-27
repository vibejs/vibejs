# 0038. A change names the reads that it makes stale

- Status: Accepted
- Date: 2026-12-27

## Context

After a change a page must load its data again. When the code forgets `refresh()`, the page shows old data. Nothing reports it: the types are right, the request succeeds, and a test that does not look at the list passes. The page that makes the change is often not the one that shows the data, so its author may not know which `refresh()` is missing.

The contract knows every route of the app, and the UI makes every change through its client.

## Decision

- A route definition has the field `invalidates`, a list of GET routes whose data a successful call makes stale. It is required on every method except GET and not allowed on GET. Keys name routes of the same contract, and a route of another contract is the bound route, such as `projects.get`. `[]` says that no read changes.
- `post`, `put`, `patch` and `del` require the field in their types, and `defineContract()` checks the names in its types. For code without types it throws VIBE9006 for a missing list and VIBE9007 for a wrong one. It puts the routes that the names stand for into `Route.invalidates`.
- The call of a GET route has `onStale(listener)`. The client runs the listener after a call that got a 2xx answer and whose route names this one, before that call resolves. The list of listeners belongs to one client, so two clients, and two requests on a server that creates a client for each, share nothing.
- `useAsync()` puts a function on the `signal` of each run, under `Symbol.for('vibejs.call')`. The client hands it each call that gets the signal, and `useAsync()` subscribes with `onStale`. This symbol and `onStale` are the whole interface between the two packages.
- `useAsync()` runs `fn` again at once. A `refresh()` in the code that awaits the change joins this run, so the data loads once; a later one is a run of its own. Changes that finish together are one run. A run in progress is aborted, because its answer may be older than the change. When the owner stops, its listeners go away.
- An API result from a call that did not get the signal warns VIBE7302 in development builds.
- `routes --json`, `get_routes` and `inspect()` show the stale reads of each route as `GET /api/todos`.

## Consequences

- This breaks every contract with a route that is not a GET. The codemod of [0027](0027-route-access.md) adds `invalidates: []` with a comment. It cannot decide the list, and an empty list is valid.
- The check proves that somebody made the decision, not that it is right. A read that is missing in the list stays stale without a message.
- All calls of a named route are stale, whatever their params. A page may load data that did not change.
- Two components whose functions each make a change that makes the read of the other stale would load without end. A function that makes such a change with its own signal does not start itself again.
- Not seen: a change by another client, another tab or a plain `fetch`, a signal that is made from the one of `useAsync()`, and a change whose answer never arrives.
- Two contracts that name each other's routes need a third contract with the GET routes of one of them, because the files cannot import each other.
- An object that a test builds by hand no longer has the type of the client.

## Alternatives considered

- **A rule of `vibejs check` for a missing `refresh()`.** It cannot know which page shows the data that a change touches.
- **Every change makes every read stale.** It needs no declaration, but each click would load the whole page again.
- **Match the params, so that a change of one item only touches this item.** The params of two routes are not related in the contract, so it needs a mapping that can be wrong without a message.
- **An optional field.** A forgotten list and a deliberate one would look the same.
- **A function on the client, `onStale(client, listener)`.** It gives a library one event for all routes, but the library has to match them to its own calls. With `onStale` on the call it does not.
- **A dependency from the ui package on the contract package.** The ui package works without an API, and its size would grow for apps that have none.
- **Start the run in a timer, after the code that awaits the change.** A `refresh()` there would replace it, which needs less code. But a page test with one `flushPromises()` after a click would then see the old data.
- **Join every `refresh()` while the run of a change is in progress.** A `refresh()` for another reason could then get data from before that reason.
