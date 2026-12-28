---
title: Contracts
description: Declare an API once with defineContract, serve it from a controller, call it from the UI with createClient and generate OpenAPI from it.
---

# Contracts

A contract declares the routes of one resource: method, path, inputs, response and errors. The server serves it, the UI calls it, and both are type-checked against the same declaration, with no code generation.

```ts
import { defineContract, del, get, patch, post } from '@usevibejs/contract';
import * as v from 'valibot';

export const Todo = v.object({ id: v.string(), title: v.string(), done: v.boolean() });

export const todos = defineContract('/todos', {
  list: get('/', {
    access: 'public',
    query: v.object({ done: v.optional(v.string()) }),
    response: v.array(Todo),
  }),
  create: post('/', {
    access: 'public',
    invalidates: ['list'],
    body: v.object({ title: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)) }),
    response: Todo,
    status: 201,
  }),
  toggle: patch('/:id', {
    access: 'public',
    invalidates: ['list'],
    response: Todo,
    errors: { TODO_NOT_FOUND: 404 },
  }),
  remove: del('/:id', {
    access: 'public',
    invalidates: ['list'],
    errors: { TODO_NOT_FOUND: 404 },
  }),
});
```

Contract files (`*.contract.ts`) import only `@usevibejs/contract` and a schema library, so the UI can import them without pulling in server code.

## Routes

The route helpers are `get`, `post`, `put`, `patch` and `del`. Each takes a path and a definition:

| Field                    | Meaning                                                                                                                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `access`                 | Who may call the route, required: `'public'`, or a name such as `'user'` that a guard grants. See [Access](#access).                                                                |
| `invalidates`            | The GET routes whose data a successful call makes stale, required on every method except GET. See [Stale reads](#stale-reads).                                                      |
| `params`                 | A schema for the path params; without one they are strings.                                                                                                                         |
| `query`                  | A schema for the query string. A key repeated in the URL is an array. A key that occurs once is a string, or an array of one when the schema refuses the string and takes an array. |
| `headers`                | A schema for the request headers, with lowercase names.                                                                                                                             |
| `body`                   | A schema for the JSON request body, or `files()`; not allowed on `get` ([VIBE9004](/errors/VIBE9004)).                                                                              |
| `response`               | A schema for the JSON success body, or `raw()`. Without one the route answers 204.                                                                                                  |
| `status`                 | The success status: 200 (default), 201 or 202.                                                                                                                                      |
| `errors`                 | The error codes the route raises, each with its HTTP status.                                                                                                                        |
| `summary`, `description` | Text for the OpenAPI document.                                                                                                                                                      |

Paths are `/` or segments such as `/users/:id/posts`; params start with `:` ([VIBE9001](/errors/VIBE9001)). The full path of a route is the contract prefix followed by the route path, and the application's `basePath` is prepended when it is served.

`raw(contentType?)` declares a response that is sent as is, such as a file. The handler returns a `Response` or a body such as a string or a stream, and the client receives the `Response`:

```ts
import { defineContract, get, raw } from '@usevibejs/contract';
// ---cut---
export const reports = defineContract('/reports', {
  csv: get('/:year', { access: 'public', response: raw('text/csv') }),
});
```

`files({ maxBytes, maxFiles, types })` declares a `multipart/form-data` upload. The handler reads `ctx.files`, an array of `{ name, filename, type, bytes }`. The client sends a `FormData` body. `types` lists media types, and a type ending in `/*` matches every subtype. `maxBytes` is the largest total of file bytes the route keeps; `maxFiles` is the largest number of file parts.

```ts
import { defineContract, files, post } from '@usevibejs/contract';
import type { Ctx } from '@usevibejs/server';
// ---cut---
export const uploads = defineContract('/uploads', {
  create: post('/', {
    access: 'public',
    invalidates: [],
    body: files({ maxBytes: 1_000_000, maxFiles: 4, types: ['image/png', 'image/*'] }),
  }),
});

export function names(ctx: Ctx<typeof uploads.create>): string[] {
  return ctx.files.map((file) => file.filename);
}
```

The client chooses `filename` and `type`:

- `filename` is only the last part of the name the client sent, after any `/` or `\`, and without control characters. `../../etc/x` arrives as `x`. It is `''` when the client sent no name, `.` or `..`. Two files can have the same name, so store a file under a name that you generate.
- `type` is the media type the client sent. The server compares it with `types`, but does not check that the bytes match it. Check the bytes yourself before you trust the type.

A type that ends in `/*` leaves out HTML, XML and SVG: a browser runs the scripts in such a file when the application serves it. List `image/svg+xml` itself to accept it.

An upload past `maxBytes` is 413 [VIBE9506](/errors/VIBE9506). More than `maxFiles` files is 400 [VIBE9507](/errors/VIBE9507). A file of another type is 415 [VIBE9508](/errors/VIBE9508). Each is an `application/problem+json` body. Invalid `files()` options throw [VIBE9005](/errors/VIBE9005). A call whose body is not `FormData` throws [VIBE9092](/errors/VIBE9092) before the request is sent.

## Limits

What a client sends has no size of its own. A text can have a million characters, a list a million entries, and a quantity can be -5. Give each of them a limit:

```ts
import * as v from 'valibot';

export const CreateOrder = v.object({
  note: v.pipe(v.string(), v.maxLength(500)),
  quantity: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100)),
  tags: v.pipe(v.array(v.pipe(v.string(), v.maxLength(30))), v.maxLength(10)),
});
```

`v.uuid()`, `v.picklist()`, a regular expression with a fixed length, and a `v.check()` of your own are limits as well. `v.email()` and `v.url()` are not. `vibejs check` reports a part of the body, the query or the path without a limit ([VIBE8716](/errors/VIBE8716)). When there is a reason for none, such as an import of old notes, write it on the line before: `// vibe-allow VIBE8716: reason`.

## Access

Every route says who may call it. `access` is required and has no default, not even one for the whole contract, so a route that is added later is never open by accident.

- `access: 'public'` means that everyone may call the route.
- Any other name, such as `'user'` or `'admin'`, means that a [guard](./pipeline.md#guards) lets only those callers through. The guard class names what it grants with `static readonly access`.

A route whose name no guard grants stops the application at the start, and `vibejs check` reports it ([VIBE9309](/errors/VIBE9309)). So does a public route with a guard of its own that grants an access ([VIBE9313](/errors/VIBE9313)). `vibejs routes` lists the access of each route.

## Stale reads

A route that changes data names the reads that are old after a successful call, in `invalidates`. The API client then tells every [`useAsync()`](../ui/data.md#after-a-change) that shows one of them, and it loads its data again. A page needs no code for this.

```ts
import { defineContract, get, post } from '@usevibejs/contract';
// ---cut---
export const projects = defineContract('/projects', {
  get: get('/:id', { access: 'user' }),
});

export const tasks = defineContract('/tasks', {
  list: get('/', { access: 'user' }),
  create: post('/', { access: 'user', invalidates: ['list', projects.get] }),
  export: post('/export', { access: 'user', invalidates: [] }),
});
```

- `post`, `put`, `patch` and `del` need the field, so nobody forgets the decision. `[]` says that no read shows the change. A GET route has no `invalidates`.
- A string is the key of a GET route in the same contract. A route of another contract is the route itself, such as `projects.get`.
- Another name, or a route that is not a GET, is a type error. Code that is not type-checked gets [VIBE9006](/errors/VIBE9006) for a missing list and [VIBE9007](/errors/VIBE9007) for a wrong one when `defineContract()` runs.
- Every call of a named route is stale, whatever its params: after a change of `/projects/1` a page that shows `/projects/2` loads again too.
- Two contract files cannot import each other to name each other's routes, because one of them would run before the other is ready. Declare the GET routes of one resource in a contract of their own, with the same prefix, and import that one from both.

`vibejs routes --json` lists the stale reads of each route.

## Errors

A route declares the errors a client should handle as `errors: { CODE: status }`. The handler raises them with `ctx.fail('CODE', detail?)`, and the client receives an `application/problem+json` response:

```json
{
  "type": "about:blank",
  "title": "Not Found",
  "status": 404,
  "code": "TODO_NOT_FOUND",
  "detail": "No todo 7",
  "requestId": "9a7c..."
}
```

Besides the declared codes, every route can answer the built-in codes `BAD_REQUEST`, `VALIDATION_FAILED`, `INVALID_JSON`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `METHOD_NOT_ALLOWED`, `BODY_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE`, `INTERNAL_ERROR` and `SERVICE_UNAVAILABLE`. A `VALIDATION_FAILED` problem lists each issue in `errors` as `{ in, pointer, message }`.

## Accepted contract

`contracts.lock.json` holds the contract that the app last agreed on. `vibejs check` fails when a route no longer matches it, for example because a validation is gone or a route became public, and says what is looser or stricter for callers. When the change is intended, run `vibejs contract accept` and commit the file with it. A route that becomes public has to be named with `--public` ([Contract changes](../guides/ai-agents.md#contract-changes)).

## Schema libraries

Any [Standard Schema](https://standardschema.dev) library works, and one contract may mix them.

- **valibot** is the recommended default for code that ships to the browser, because only the validators you use end up in the bundle.
- **zod** works as well. Dates travel as strings in JSON, so declare them with `z.iso.datetime()` rather than `z.date()`.

Schemas run on the server. It validates the request parts before the handler runs and passes the schema output to the handler, so `v.trim()` in a body schema trims on the server. The client sends its typed input as JSON without validating it, and types the response from the schema without validating it again.

## Calling a contract

`createClient(contracts, options)` returns one function per route. A call never throws for HTTP or network failures; it resolves to an `ApiResult` that you narrow on `ok`, then on `error.code`:

```ts
import { createClient, defineContract, patch } from '@usevibejs/contract';
import * as v from 'valibot';
const todos = defineContract('/todos', {
  toggle: patch('/:id', {
    access: 'public',
    invalidates: [],
    response: v.object({ title: v.string() }),
    errors: { TODO_NOT_FOUND: 404 },
  }),
});
// ---cut---
const api = createClient({ todos }, { baseUrl: '/api' });

const result = await api.todos.toggle({ params: { id: '7' } });
if (result.ok) {
  console.log(result.data.title);
} else if (result.error.code === 'TODO_NOT_FOUND') {
  const status: 404 = result.error.status;
  console.log(status, result.error.detail);
} else {
  console.log(result.error.code, result.error.status);
}
```

- The input object has `params`, `query`, `headers` and `body`, each typed from the route. A `query` value that is `undefined` or `null` is not sent.
- A path param cannot be empty, `.` or `..`: such a value would build the URL of another route. The call rejects with [VIBE9091](/errors/VIBE9091) and sends no request.
- The second argument takes `{ signal, headers }`. `options.headers` may be a function, called for every request, such as one that adds an authorization header.
- A network failure, or a `headers` function that throws or rejects, resolves with `code: 'NETWORK_ERROR'` and `status: 0`, an abort with `ABORTED`, and a failed response that is not a problem, or a body that is not JSON, with `UNEXPECTED_RESPONSE`.
- Each call has its route in `route`, and the call of a GET route has `onStale(listener)`, which [query libraries](../guides/extending.md#query-libraries) use.
- Tests pass `fetch: app.fetch` to call an application in process; see [Testing](./testing.md).

## OpenAPI

`generateOpenApi(contracts, options)` from `@usevibejs/server/openapi` returns an OpenAPI 3.1 document for the same record of contracts the client takes. Serve it with a middleware. A middleware sees the full request path, base path included, so the recipe below answers `/api/openapi.json` under the base path `/api`:

```ts
import { defineContract, get } from '@usevibejs/contract';
import type { Middleware } from '@usevibejs/server';
import { generateOpenApi } from '@usevibejs/server/openapi';
const todos = defineContract('/todos', { list: get('/', { access: 'public' }) });
// ---cut---
const doc = generateOpenApi(
  { todos },
  { info: { title: 'Todo API', version: '1.0.0' }, servers: [{ url: '/api' }] },
);

export const openapi: Middleware = (req, next) =>
  new URL(req.url).pathname.endsWith('/openapi.json')
    ? Promise.resolve(Response.json(doc))
    : next();
```

Each schema is converted with its Standard JSON Schema converter. zod schemas carry one; wrap valibot schemas with `toStandardJsonSchema()` from `@valibot/to-json-schema`, or pass a `toJsonSchema(schema, io)` fallback. A schema that cannot be converted throws [VIBE9801](/errors/VIBE9801), two different schemas with one name throw [VIBE9802](/errors/VIBE9802), and an error status outside 400–599 throws [VIBE9803](/errors/VIBE9803).
