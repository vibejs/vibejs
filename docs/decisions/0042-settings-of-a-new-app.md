# 0042. New checks that are settings reach an older app as a warning

- Status: Accepted
- Date: 2026-12-28

## Context

Many mistakes that nothing reported have a rule in `oxlint`, an option in TypeScript or an option in Vitest: an empty `catch`, a parameter that nobody uses, `||` that loses a `0`, a `case` without `break`, a test in which no `expect()` ran. `create-vibejs` writes the files with these settings once. An app that is older than a setting keeps its files and does not hear of it.

## Decision

- The template and the examples turn on 20 more lint rules (`no-empty`, `only-throw-error`, `return-await`, `no-unused-vars` with parameters, `no-unreachable-loop`, `prefer-nullish-coalescing` and others), `noFallthroughCasesInSwitch`, `expect.requireAssertions` and `restoreMocks`.
- The settings stay in the files of the app, where a reader sees them and can change them.
- `vibejs check` compares the settings of the app with its own list and gives one VIBE8713 warning for each tool with the code to add. It asks `oxlint --print-config`, reads the tsconfig files after `extends`, and takes the options of Vitest from its reporter. A warning does not fail the check.
- A setting that the app turns off itself is a decision, and there is no warning.
- The template has a `json.d.ts` in which `JSON.parse()` and `.json()` of a response give `unknown` in place of `any`. The check does not ask an older app for it.

## Consequences

- An app made with 0.1 gets up to three warnings after the update. It can take the settings one at a time.
- A later version can add a setting to the list, and each app hears of it.
- `requireAssertions` applies to each test, also to one that only looks at a compile error. Such a test needs an `expect()`.
- Code that reads JSON needs a schema or an `as`. In the examples and sites of 14 projects this is 2 places in the code of an app, both without a check, and 1 in a test, where the `as` proves nothing new.

## Alternatives considered

- **A shared config that the files extend, such as `@usevibejs/cli/oxlint.json`.** A new version could fail an app without a change in its files, and a reader of `.oxlintrc.json` would not see the rules.
- **Flags that `vibejs check` passes to the tools.** An editor and a run of `vitest` alone would then give another result than the check. `tsc -b` takes no such flags.
- **An error in place of the warning.** Every app would have to take all settings before its next green check.
- **`no-misused-promises` for arguments.** It finds an async function in a timer that nobody catches, but two of its three reports in the examples were right code.
- **`noImplicitReturns`.** It finds a computed that gives nothing on one path. It also reports a bare `return;` in a function whose type is `Date | undefined`, and a hook of a Vite plugin that answers only for some files. Both are right code, and the first is in a file that vibecn copies into an app.
- **`no-unsafe-*` in place of `json.d.ts`.** More than 200 reports in right code.
