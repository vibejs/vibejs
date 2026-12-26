# 0012. One stable TypeScript for the whole repository

- Status: Accepted
- Date: 2026-12-26

## Context

[0004](0004-typescript-7-toolchain.md) built the repository with TypeScript 7.0 and gave the packages that need content mappers an exact 7.1 nightly, in a `catalog:ts-next` entry of their own. It planned one change to a stable 7.1 for the whole repository, once that version had been out for at least three days. TypeScript 7.1.2 was published on 2026-12-17 and is the `latest` version on npm. It includes content mappers.

New apps carried the nightly as well: the template pinned it, and `vibejs check` told users of an older compiler to install `typescript@next`. That tag now points to 7.2 nightlies.

## Decision

- The whole repository uses one stable TypeScript, pinned in the main catalog and starting with 7.1.2. `catalog:ts-next` is removed.
- The app template pins the same version, and `vibejs check` suggests `typescript@latest`.
- The `ts-next` CI job and its script are removed. Dependabot proposes new stable TypeScript versions with the other npm updates, and the required CI jobs run the type tests, the content mapper corpus and the language server tests against them.
- `packages/vscode` is part of the TypeScript solution, so `tsc -b` checks it.
- The TypeScript 6 adapter that 0004 kept as a fallback for a late 7.1 is not built.

## Consequences

- Contributors and new apps install one released compiler. The template needs no npm override for a prerelease version.
- A change in an upcoming TypeScript shows up when its stable version is proposed, not while it is still a nightly. The TypeScript team has committed to backward-compatible content mapper changes during 7.x, and the exact pins keep the repository and new apps on the tested version until that update merges.

## Alternatives considered

- **Keep the CI job and point it at 7.2 nightlies.** It would report changes earlier, but it repeats the type, unit and integration tests on every pull request, and a job that may fail without blocking a merge is easy to ignore.
- **A version range in the template.** A new app would get TypeScript fixes without a vibe.js release, but also versions that no vibe.js release was tested with.
