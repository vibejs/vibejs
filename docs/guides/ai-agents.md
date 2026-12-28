---
title: CLI and AI agents
description: How vibejs answers coding agents with JSON, keeps their rules in AGENTS.md, serves the docs offline and exposes its commands as MCP tools.
order: 1
---

# CLI and AI agents

Every `vibejs` command works the same for people and for coding agents. For an agent, it answers with one JSON object that says what happened and what to do next, it never prompts, and its docs ship with the installed version.

## Agent mode

`vibejs` switches to agent mode when it runs inside a known coding agent, detected from the environment, or when `VIBEJS_AGENT=1` is set. `VIBEJS_AGENT=0` turns it off. `--json` gives the same output without agent mode.

In agent mode, a command:

- prints a single JSON object to stdout (`vibejs dev` prints one JSON event per line);
- never prompts, and never overwrites a file without consent;
- keeps its output short, with limits on long lists.

## Results and exit codes

Every result has the same envelope:

```ts
interface JsonEnvelope {
  ok: boolean;
  command: string;
  version: string;
  /** Commands to run next. */
  next?: string[];
  error?: {
    code: string;
    message: string;
    /** The docs page of the code. */
    docs: string;
    fixes?: string[];
    /** The inputs that a command needs and did not get. */
    missing?: { name: string; flag?: string; values?: string[]; example: string }[];
  };
}
```

A command exits with:

| Code | Meaning                           |
| ---- | --------------------------------- |
| `0`  | Success.                          |
| `1`  | The work failed, such as a check. |
| `2`  | Wrong usage or configuration.     |

`vibejs check --json` adds `diagnostics`: each one has its `source` (`tsc`, `oxlint`, `oxfmt`, `vitest`, `coverage` or `vibejs`), `code`, `severity`, `file`, `loc` (`file:line:column`) and `message`, and for vibe.js codes the `docs` link and the `fixes`. Template errors in `.vibe` files are reported at their place in the `.vibe` file.

The `types` step also compiles each `.vibe` file, so a mistake that only the compiler finds, such as an empty `{{ }}`, fails the check without a test or a build. The `lint` and `format` steps also cover the script of each `.vibe` file, and the lint rules with types know the types of the props. The template of the file is not formatted. A test that checks nothing is an error ([VIBE8305](/errors/VIBE8305)): one with `skip` or `todo`, a test file that no Vitest project includes, and an `expect()` that cannot fail.

### Rules

The `rules` step of `vibejs check` reports code that is valid TypeScript but fails without a message, using the types of the script and the templates. Each finding is an error:

| Code                         | Reports                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| [VIBE8701](/errors/VIBE8701) | The result of an API call that nothing reads.                                                                                  |
| [VIBE8702](/errors/VIBE8702) | A `useAsync()` whose `error` nothing reads.                                                                                    |
| [VIBE8703](/errors/VIBE8703) | A link to a page that the app does not have, or that loads the app again; a missing picture; text in a query without encoding. |
| [VIBE8704](/errors/VIBE8704) | A ref, prop or route value that setup copies once, also into a ref that nobody writes.                                         |
| [VIBE8705](/errors/VIBE8705) | An error code that a route declares and its handler never answers with.                                                        |
| [VIBE8706](/errors/VIBE8706) | A plugin, guard, middleware or module that nothing uses.                                                                       |
| [VIBE8707](/errors/VIBE8707) | A form submit that loads the page again.                                                                                       |
| [VIBE8708](/errors/VIBE8708) | A ref object in a condition instead of its value.                                                                              |
| [VIBE8709](/errors/VIBE8709) | An API result whose failure nobody sees.                                                                                       |
| [VIBE8710](/errors/VIBE8710) | State at module level that all visitors of a server render share.                                                              |
| [VIBE8711](/errors/VIBE8711) | A change inside a value that nothing tracks, or of data that belongs to other code, such as a prop.                            |
| [VIBE8712](/errors/VIBE8712) | Another field of a record where its id is expected.                                                                            |
| [VIBE8714](/errors/VIBE8714) | Data of one request that the server keeps for the next one.                                                                    |
| [VIBE8715](/errors/VIBE8715) | Text of a user that becomes SQL, HTML, a command, an address or a pattern.                                                     |
| [VIBE8716](/errors/VIBE8716) | Input without a limit, and a `fetch()` on the server without an end.                                                           |
| [VIBE8717](/errors/VIBE8717) | A setting that is weaker than the default, without a reason.                                                                   |
| [VIBE8718](/errors/VIBE8718) | An error that is handled in a way that nobody learns of it.                                                                    |
| [VIBE8719](/errors/VIBE8719) | Code that the screen does not follow: a plain `let`, the clock in a `computed()`, a read after `await`.                        |
| [VIBE8720](/errors/VIBE8720) | An interval, listener, timer or connection that nothing stops, and an old answer that replaces a new one.                      |
| [VIBE8721](/errors/VIBE8721) | A prop that the component never reads, and an event that it never emits.                                                       |
| [VIBE8722](/errors/VIBE8722) | Code that the page shows as text, as in `title="{{ name }}"`.                                                                  |
| [VIBE8723](/errors/VIBE8723) | A handler, a key or an attribute that never works.                                                                             |
| [VIBE8724](/errors/VIBE8724) | A control without a name or a key, against ARIA and HTML.                                                                      |
| [VIBE8725](/errors/VIBE8725) | Code without an effect, as in `list.filter(…);`.                                                                               |

The warning [VIBE8713](/errors/VIBE8713) names the lint rules, compiler options and Vitest options that a new app has and this one does not.

In `*.test.ts` and `*.spec.ts` files the step looks only for an `expect()` that cannot fail ([VIBE8305](/errors/VIBE8305)). To keep code that a rule reports, put a comment with the reason on the line before it, or an HTML comment before the element or interpolation in a template:

```ts
declare const api: { todos: { list(): Promise<unknown> } };
// ---cut---
// vibe-allow VIBE8701: warms the cache, a failure changes nothing
void api.todos.list();
```

A comment without a reason ([VIBE8790](/errors/VIBE8790)) and one that turns nothing off ([VIBE8791](/errors/VIBE8791)) are errors too. `steps.rules.exceptions` is the number of comments in use.

### Module graph

The `app` step loads `server/src/app.module.ts` and checks the modules, controllers and providers as the server does when it starts. A route without a handler ([VIBE9303](/errors/VIBE9303)), a provider that no module registers ([VIBE9102](/errors/VIBE9102)) or a wrong export ([VIBE9203](/errors/VIBE9203)) fails the check at the line that causes it, before any test or request runs into it. The step also reports a controller or module that is not part of the app ([VIBE8505](/errors/VIBE8505)). It reports the first graph error only, so run the check again after a fix.

The step constructs no provider, but it runs the top-level code of the server files. Code that reads an environment variable there, such as a `forRoot()` that rejects an empty key, fails the check on a machine without that variable ([VIBE8501](/errors/VIBE8501)). Pass such settings [as a function](./extending.md#configurable-modules). Without `server/src/app.module.ts` the step is `skipped`.

### Limits of the contract

The `app` step reports each part of a body, a query or a path that takes a text of any length, a list with any number of entries, any number, or fields that the schema does not name ([VIBE8716](/errors/VIBE8716)). A response with `v.any()` or `v.looseObject()` is reported too, because it sends whatever the handler returns. The finding points at the field in the contract. The comment `// vibe-allow VIBE8716: reason` goes on the line before that field.

### Contract changes

The `app` step also compares the API contract with `contracts.lock.json`, a file next to `package.json` that you commit. It records what each route gives its callers: its access, the reads that it makes stale, its status and error codes, and a JSON Schema for its parameters, body and response. When the code gives something else, the check fails ([VIBE8506](/errors/VIBE8506)) and says in words what is different:

```txt
contracts.lock.json:1:1  error  VIBE8506  The API contract is not the one in `contracts.lock.json`.
    looser: POST /api/todos: body.title: minLength 1 is gone
    looser: DELETE /api/todos/:id: everyone may call it now, was access "user"
    changed: GET /api/todos: response[].done is gone
```

- `looser`: the server accepts a request that it refused before.
- `stricter`: the server refuses a request that it accepted before.
- `changed`: something else that a caller can notice, such as a field of a response.

```sh
vibejs contract accept
```

`vibejs contract accept` writes the file, so the change of the contract shows in the pull request. Run it only when every line is intended. A route that needed a login and is open to everyone now has to be named, or nothing is written: `vibejs contract accept --public "GET /api/projects/:id"`. Without the file the check fails too ([VIBE8507](/errors/VIBE8507)). The same contract gives the same bytes on every platform.

Some rules have no JSON Schema, such as `v.trim()`, `v.check()` and a `refine()` of zod. The file has their names under `x-rules`, so the check reports a rule that comes or goes, but not a change in its function. A schema of a library without JSON Schema is a warning on each check ([VIBE8508](/errors/VIBE8508)). The file describes only the routes that the app serves, those of installed libraries included, so an update of a library can change it.

## AGENTS.md

A new app has an `AGENTS.md` with a block of vibe.js rules between two marker lines, and a `CLAUDE.md` that imports it with `@AGENTS.md`. The block holds:

- the exact commands to run, through the app's own CLI;
- the framework rules of a vibe.js app;
- the installed `@usevibejs/*` libraries, such as `@usevibejs/query`, with the path of their docs;
- a one-line index of the docs in `node_modules/@usevibejs/cli/dist/docs`, so the agent reads the docs of the installed version instead of what it remembers.

```sh
vibejs agents sync
vibejs agents sync --check
```

`vibejs agents sync` rewrites the block for the installed version, and `vibejs dev` does the same when it starts. `--check` writes nothing and fails when a file is out of date. Your own notes go outside the markers and are kept. Malformed markers stop the sync with [VIBE8601](/errors/VIBE8601).

## Docs and errors offline

Every `VIBE####` error carries its code, its fixes, the command that explains it and a link to its page. In a production build, an error in the browser has only the code and the link. The CLI answers from the docs that it bundles, without a network:

```sh
vibejs explain VIBE8601
vibejs docs guides/tutorial
vibejs docs template type error
```

`vibejs explain` prints the message, the fixes and the link of a code, also of a code that an installed library [registers](./extending.md#error-codes-of-a-library). `vibejs docs` takes a code, a page path or search words.

## The dev server

`vibejs dev` writes its state to `.vibejs/dev.lock` and every error and log line of the build, the browser and the server to `.vibejs/dev.log`. A second `vibejs dev` reports the running server instead of starting another one. While it runs:

- `vibejs errors` lists the current build errors and the latest runtime errors;
- `vibejs logs` shows the latest log entries, filtered by level, source, text or time;
- `vibejs request GET /api/users` calls a route through the running server, or in process when none runs;
- `vibejs di` shows the modules and providers of the server.

`vibejs routes` lists the API routes and the UI routes, and `vibejs components` lists the `.vibe` components with their props, models and type arguments. Neither needs a running dev server.

## MCP

`vibejs mcp` serves the commands to an agent as [MCP](https://modelcontextprotocol.io) tools over stdio. Each tool answers like its `--json` command:

| Tool                 | Command                                   |
| -------------------- | ----------------------------------------- |
| `get_errors`         | `vibejs errors`                           |
| `get_logs`           | `vibejs logs`                             |
| `get_routes`         | `vibejs routes`                           |
| `get_di_graph`       | `vibejs di`                               |
| `get_component_tree` | `vibejs components`                       |
| `check`              | `vibejs check`                            |
| `request`            | `vibejs request`                          |
| `explain`            | `vibejs docs`: a code, a page or a search |

With `--read-only`, the `request` tool accepts only `GET`, `HEAD` and `OPTIONS`.

## Reference

The [CLI reference](/cli/) lists every command with its options and examples; `vibejs <command> --help --json` returns the same reference as JSON.
