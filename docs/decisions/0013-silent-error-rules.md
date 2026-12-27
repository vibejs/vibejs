# 0013. Silent-error rules in `vibejs check`

- Status: Accepted
- Date: 2026-12-27

## Context

Some mistakes pass the type checker, the linter and the tests, and the app then fails without a message. The typed client resolves to `{ ok: false }` instead of throwing, so an ignored result looks like a success to the user. A person may notice this while trying the page. A coding agent reads the output of `vibejs check`, and continues when it is clean.

Finding these mistakes takes types: whether an expression is an API result depends on what a function in another file returns. oxlint cannot see inside `.vibe` templates, and its type-aware rules do not run content mappers. TypeScript 7.1.2 has a synchronous API (`typescript/sync`). With `runExternalCode: true` it runs the content mapper of `@usevibejs/language-tools`, so it gives the types and the syntax tree of the script and the template of a `.vibe` file, with a map to the original positions.

## Decision

- `vibejs check` has a step `rules`. A rule reports code that fails without a message, and each finding is an error.
- The rules live in `packages/cli/src/rules/`, one file each, with a code VIBE87xx and a page in the error docs. The engine opens the project's tsconfig files through the project's own TypeScript, visits each node of each file once and gives it to every rule.
- There are no plugins and no configuration. `// vibe-allow VIBE87xx: reason` turns one error off. A missing reason and an exception that turns nothing off are errors, and the JSON output has the number of exceptions.
- A rule reports only what the types and the code of the project prove. Where it cannot follow a value, it stays silent.
- Test files are skipped.
- The step needs a stable TypeScript 7.1 or later. The API of the 7.1 nightlies differs, so an app that still pins one gets VIBE8005 with the install command.

## Consequences

- A clean `vibejs check` says more, and existing apps can get new errors when they update.
- The step loads the projects a second time, next to `tsc`. It takes about 1 second on `examples/todo`, at the same time as the other steps. The whole check took 0 to 0.8 seconds longer in four runs, 0.3 on average.
- The rules depend on the shape of the virtual code of `@usevibejs/language-tools` and on the TypeScript API, which can change in a minor version. The rule tests run both.

## Alternatives considered

- **Lint rules.** An editor would show them without extra work, but oxlint has neither the template nor its types.
- **Rules on the syntax tree of `oxc-parser`.** They need no TypeScript API and are faster, but cannot tell an API result from another value once it has passed through a function or a variable.
- **Warnings.** A warning does not change the exit code, so it is as easy to miss as the mistake it describes.
- **A client that throws.** It would make an ignored failure visible, but callers would lose the typed error, and the change would break every app.
