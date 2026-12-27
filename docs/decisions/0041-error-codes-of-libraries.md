# 0041. Libraries register their error codes

- Status: Accepted
- Date: 2026-12-27

## Context

`vibejs explain` and the fixes in `vibejs check` knew only the codes of the framework. An error of a library had a message and nothing else, so a person or an agent had to search for it.

## Decision

- A library names a JSON file in its `package.json`: `"vibejs": { "errors": "./dist/errors.json" }`. The file has one entry per code with `title`, `message`, `fixes`, `docs` and an optional `body`.
- `vibejs explain`, `vibejs docs` and `vibejs check` read the files of the direct dependencies of the app. The catalog of the framework comes first, so a library cannot replace a `VIBE####` code.
- `vibejs check` finds the code of a failed test in the message of the error: `QueryError: [QUERY001] …`.
- An entry with a missing part, and a file that cannot be read, is left out. `vibejs explain` then reports the code as unknown (VIBE8008). A broken library does not break the check of the app.
- Only data. The CLI runs no code of a library, and a library cannot add rules.

## Consequences

- The text of an entry reaches coding agents. It comes from a package that the app already installs and runs.
- The names of the codes are not reserved. When two libraries use the same code, the first one in alphabetical order of the package names wins.

## Alternatives considered

- **The entries in `package.json` itself.** It needs no second file, but package managers read this file for every install, and the entries are long.
- **A Markdown file in the format of `messages/*.md`.** Its parser is a repository script. A JSON file needs none.
