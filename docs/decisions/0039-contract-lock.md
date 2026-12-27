# 0039. A lock file for the API contract

- Status: Accepted
- Date: 2026-12-27

## Context

One contract types the server and the UI, so a change of it breaks neither. That is also a risk: a test fails on a validation, somebody removes the validation, and every check is green. A field that became optional, a route that became public and a route that is gone look the same way. In a large change nobody sees the one line that matters.

[0027](0027-route-access.md) and [0038](0038-stale-reads.md) made the access and the stale reads of a route explicit. Nothing says yet that they changed.

## Decision

- `contracts.lock.json` in the project root records the contract of the app. `vibejs check` compares it with the code and fails with VIBE8506 when they differ. `vibejs contract accept` writes it. The file is committed, so the change is visible in the pull request.
- The error says what changed in words, one line each: `looser` when the server accepts what it refused before, `stricter` for the opposite, `changed` for the rest. Changes of a response are always `changed`, because the caller sends nothing there.
- The comparison is a part of the step `app`. That step already loads the app and scans its modules, so the comparison costs almost no time, and there is no new name in `--only` or `steps`.
- The file has only the routes that the app serves, by method and full path, with the routes of libraries. `summary`, `description` and `operationId` are not in it: they change nothing for a caller.
- The schemas come from the same conversion that `generateOpenApi()` uses, the JSON Schema of each library, but not from its document. The document leaves out what it cannot express: rules of a whole query or header object, the limits of `files()`, and access. It also fails for a recursive schema without a name and for a rule without a JSON Schema.
- A rule that JSON Schema cannot express is kept by its name in `x-rules`. When a schema converts its input, such as a number in the query, the file has a second entry for what the server reads.
- A schema of a library without JSON Schema is recorded as unknown, and each check warns about it with VIBE8508.
- Keys are sorted by code unit, lists without an order are sorted, and lines end with LF, so the same contract gives the same bytes. The comparison reads the JSON, not the bytes, so line ends that Git converts are no change.
- A missing or unreadable file is an error, VIBE8507, also in an app from 0.1. A warning, or a step that is skipped, would let anybody switch the comparison off by deleting the file. The update to 0.2 needs one run of `vibejs contract accept`, after the changes that 0.2 asks for anyway.
- `accept` is not an MCP tool and not in `next` of a failed check. Accepting is a decision, and it should not be the next step that a tool suggests.

## Consequences

- Each change of a route needs one more command, also a new route. `vibejs generate resource` names it in `next`.
- Nothing stops a person or an agent from accepting without reading. The change is then still in the diff of the file.
- The function of a rule such as `v.check(fn)` is not compared, and neither is what a handler or a guard does.
- An update of a schema library, or of a library with routes, can change the file. The error then lists what is different.
- A contract that depends on the environment, for example a route that only exists in development, gives a different file on another machine.
- Two branches that both change the contract can conflict in the file. Run `vibejs contract accept` after the merge.

## Alternatives considered

- **Commit the OpenAPI document and compare it.** It needs options that only the app knows, such as its title, and it has the gaps above.
- **Compare with the contract on the main branch.** It needs no file, but it needs Git and its history on every machine, and there is no place where a change was accepted.
- **Store a hash.** It is small, but the check could not say what changed.
- **A step of its own.** It would load the app a second time, or depend on the step `app`.
- **Let new routes pass without a command.** A new public route is one of the changes that somebody should see.
