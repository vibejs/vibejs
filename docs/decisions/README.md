# Architecture decision records

This folder records the decisions that shape vibe.js: what was decided, why, and what it costs. Each record has Status, Date, Context, Decision, Consequences and Alternatives considered (a lightweight ADR format). `CONTRACTS.md` holds the exact cross-package interfaces that follow from these decisions.

| No.                                             | Decision                                                           | Status   |
| ----------------------------------------------- | ------------------------------------------------------------------ | -------- |
| [0001](0001-own-ui-runtime-and-tooling.md)      | Own UI runtime, compiler and language tooling                      | Accepted |
| [0002](0002-legacy-decorators-and-di.md)        | Legacy TypeScript decorators without metadata, field `inject()` DI | Accepted |
| [0003](0003-contract-first-typed-bridge.md)     | Contract-first typed client/server bridge with Standard Schema     | Accepted |
| [0004](0004-typescript-7-toolchain.md)          | TypeScript 7 toolchain and content-mapper type checking            | Accepted |
| [0005](0005-packages-naming-versioning.md)      | Package layout, naming and versioning                              | Accepted |
| [0006](0006-quality-gates.md)                   | Quality gates: coverage and stable error codes                     | Accepted |
| [0007](0007-ai-agent-developer-experience.md)   | AI-agent developer experience                                      | Accepted |
| [0008](0008-npm-scope-usevibejs.md)             | npm scope `@usevibejs`                                             | Accepted |
| [0009](0009-server-rendering.md)                | Server rendering: one compiler output, hydration, full HTML first  | Accepted |
| [0010](0010-server-rendering-integration.md)    | Server rendering integration: template document and server entry   | Accepted |
| [0011](0011-nested-hydration.md)                | Nested hydration: range markers and `enter`                        | Proposed |
| [0012](0012-stable-typescript.md)               | One stable TypeScript for the whole repository                     | Accepted |
| [0013](0013-silent-error-rules.md)              | Silent-error rules in `vibejs check`                               | Accepted |
| [0014](0014-template-names-and-merged-props.md) | Imported refs and props from two sources work as in Vue            | Accepted |
| [0017](0017-attributes-on-a-chosen-root.md)     | A root chosen with `v-if` inherits attributes                      | Accepted |
| [0020](0020-render-calls-and-the-page.md)       | What the API calls of a server render share with the page          | Accepted |
| [0023](0023-use-async-opens-api-results.md)     | `useAsync` opens API results                                       | Accepted |
| [0026](0026-module-graph-in-check.md)           | The module graph in `vibejs check`                                 | Accepted |
| [0027](0027-route-access.md)                    | Every route says who may call it                                   | Accepted |
| [0034](0034-warnings-fail-tests.md)             | Warnings fail tests                                                | Accepted |
| [0035](0035-trusted-html.md)                    | `v-html` takes only trusted HTML                                   | Accepted |
| [0036](0036-stricter-checks.md)                 | `vibejs check` and the template refuse checks that check nothing   | Accepted |
| [0038](0038-stale-reads.md)                     | A change names the reads that it makes stale                       | Accepted |
| [0039](0039-contract-lock.md)                   | A lock file for the API contract                                   | Accepted |
| [0040](0040-inject-throws.md)                   | `inject()` throws without a provider                               | Accepted |
| [0041](0041-error-codes-of-libraries.md)        | Libraries register their error codes                               | Accepted |
| [0042](0042-settings-of-a-new-app.md)           | New checks that are settings reach an older app as a warning       | Accepted |
| [0043](0043-limits-and-reasons.md)              | Input needs a limit, and a weaker setting needs a reason           | Accepted |
| [0044](0044-a-new-page-for-each-path.md)        | A new page for each path                                           | Accepted |
| [0045](0045-forms-and-fields.md)                | Forms wait for their handler, and fields show their state          | Accepted |

## Proposing a decision

1. Open an issue that describes the problem and the options, so the discussion happens before the write-up.
2. Copy the structure of an existing record into `NNNN-short-title.md`, using the next free number, with `Status: Proposed`.
3. Fill in Context, Decision, Consequences and Alternatives considered. State facts with their source and date, and describe alternatives on their merits.
4. Open a pull request that adds the record and its row in the table above. If the decision changes a cross-package interface, update `CONTRACTS.md` in the same pull request.
5. Maintainers accept the record by merging it with `Status: Accepted`.

Accepted records are not rewritten. To change a decision, add a new record and set the old one to `Superseded by NNNN`.
