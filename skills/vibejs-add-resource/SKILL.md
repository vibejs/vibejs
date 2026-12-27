---
name: vibejs-add-resource
description: Adds an API resource to a vibe.js app, from its contract to the server handlers and the UI page that shows it, with tests. Use it when a vibe.js project needs a new endpoint, entity or CRUD feature.
license: MIT
---

# Add a resource to a vibe.js app

`vibejs` means the local CLI command named in AGENTS.md (`pnpm exec vibejs`, `npx --no vibejs` or `yarn vibejs`). Never run a global `vibejs` or `vibe`.

The example adds `users`; use the plural, camelCase name of your resource.

## 1. Plan the contract first

The contract is the single source of the API: the routes, their params, bodies and responses, the error codes each route can answer with, who may call it (`access`), and which reads a change makes stale (`invalidates`). Decide them before writing code. The UI and the server both import it, so there is no codegen step.

## 2. Preview the generated files

Run `vibejs g resource users --access user --dry-run --json`. `--access` is required and applies to every generated route: `public` when everyone may call them, or the name that a guard of the app grants, such as `user`. When the request does not say who may use the resource, ask. The command lists every file it would write with its content:

- `contracts/src/users.contract.ts`: the schemas and `defineContract('/users', { ... })` with list, get, create, update and remove routes;
- `server/src/users/`: the service, the controller, the module and a controller test;
- `ui/src/pages/UsersPage.vibe` with a test: the page at `/users` that lists the resource, with a loading, an error and an empty state;
- the registrations in `server/src/app.module.ts`, `ui/src/api.ts` and `ui/src/routes.ts`.

For an irregular plural, pass `--singular`, as in `vibejs g resource people --access user --singular person --dry-run --json`.

## 3. Generate

Run `vibejs g resource users --access user --json`. Running it again is a no-op.

- `VIBE8401`: a file already exists and differs; nothing was written. Compare with `--dry-run --json`, then pick another name. Pass `--force` only when the user agrees to overwrite their files (in agent mode it needs `VIBEJS_USER_CONSENT` with their words).
- `VIBE8402`: a file such as `server/src/app.module.ts` or `ui/src/api.ts` has another shape, so the generator could not register the new code. The other files are written; apply the exact instruction in the message by hand.

## 4. Shape the contract

Edit `contracts/src/users.contract.ts` to match the plan: the fields of the schemas, the routes, and each route's `errors: { CODE: status }`, such as `errors: { USER_NOT_FOUND: 404 }`. Set `access` route by route, for example `public` to read and `admin` to delete. Every route except GET has `invalidates`: the names of the GET routes that show what it changes, such as `['list', 'get']`, or `[projects.get]` for a route of another contract. Write `[]` only when no read shows the change.

## 5. Fill in the server

- The service holds the logic. Inject it into a field, never through the constructor: `private readonly users = inject(UsersService)`.
- A route whose `access` is not `'public'` needs a guard that grants it (VIBE9309): a class with `static readonly access = 'user'` and `canActivate(ctx)`, applied with `@UseGuards()` or in the `guards` of `appOptions`. Never add the field to a guard that does not check the caller, and never make a route public to silence the error.
- Each handler is `@Handle(users.route)` on a method that takes one `ctx: Ctx<typeof users.route>` and returns the route's response type. Read `ctx.params`, `ctx.query` and `ctx.body`; they are already validated.
- Answer a declared error with `ctx.fail('USER_NOT_FOUND')`. Only codes from the route's `errors` are allowed.
- A TS1241 error on `@Handle` means the method's parameter or return type does not match the route; fix the types, never cast.

Check it with `vibejs request GET /api/users --json` while `vibejs dev` runs.

## 6. Add the UI

- Extend the generated `ui/src/pages/UsersPage.vibe`: show the fields that you added, and keep its loading, error and empty states. `vibejs g page About --json` adds a page with only a heading and registers its route; `vibejs g component UserCard --json` adds a component with a test. Preview both with `--dry-run --json` first.
- A page gets the API client that `ui/src/api.ts` creates with `createClient`, and loads data with `useAsync`:

```ts
const api = inject(API);
const { data, error } = useAsync((signal) => api.users.list(undefined, { signal }));
```

`data` holds the response data and `error` the failed request. After a successful change `useAsync` loads the routes in its `invalidates` again, so do not call `refresh()` for that; it works only for calls that get the `signal`. Show both: `<p v-if="error">{{ error.code }}</p>` and `<ul v-else-if="data">`. A call in an event handler is a value, never thrown: narrow `r.ok` before reading `r.data`, and show `r.error.code` otherwise.

## 7. Test and finish

For a route that is not public, send the credentials in the generated test, and add a test that a request without them is refused. Extend the tests to every new branch: each error code, each validation failure and each UI state. Then run `vibejs contract accept --json`, which writes the new routes to `contracts.lock.json`, and read its `changes`: every line must be one that you planned. Run `vibejs check --json` until it exits 0; the `vibejs-cover-100` skill covers missing lines.
