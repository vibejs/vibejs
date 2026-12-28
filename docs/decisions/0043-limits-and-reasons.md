# 0043. Input needs a limit, and a weaker setting needs a reason

- Status: Accepted
- Date: 2026-12-28

## Context

Some mistakes pass the types, the tests and a review, because the code does what it says. A body takes a text of any length. A cookie is readable by scripts. A `catch` ends an error that somebody had to see. A service keeps the user of one request for the next one. Nobody sees them until they do harm, and coding agents make them as often as people do.

A check for them can be wrong in two ways. It can miss a place, and it can report right code. The second is worse: people turn such a check off, or write exceptions without thinking.

## Decision

- **A limit is required, not recommended.** A text, a list or a number that a client sends has a limit in the contract, or `vibejs check` fails (VIBE8716). The step `app` reads this from the JSON Schema of the served routes, so it works the same for every schema library and for schemas that code puts together. It reports only a contract that it finds in the code of the app, because nobody can change the contract of a library or write an exception in it.
- **A rule that is not known to JSON Schema counts as a limit.** `v.check()` and `refine()` can hold any test, so the check trusts them. Rules that only change a value, such as `v.trim()`, do not count.
- **Text of a user is followed from where it comes in.** VIBE8714 and VIBE8715 start at the request, the address of the page and `v-model`, and follow the value through variables and through functions of the project. They stop at a call that they do not know. A test of the value before its use, such as `ALLOWED.includes(host)`, ends the search too, whatever the test is.
- **A weaker setting is allowed with its reason.** VIBE8717 does not say that `httpOnly: false` is wrong. It asks for one line that says why, `// vibe-allow VIBE8717: reason`, which a reviewer can read.

## Consequences

- An app from 0.1 has to write its limits once. For a client that sends more, a new limit is a stricter contract, and `contracts.lock.json` shows it.
- The checks miss text that goes through a library, a database or a class that they cannot follow. They do not replace a security review.
- A regular expression is reported only when it has the one form that is known to take exponential time, a repeated group in which only the first part is required and that part repeats too, such as `(\w+\s?)*$`.

## Alternatives considered

- **A default limit in the framework.** The size of the whole body already has one (`bodyLimit`, [Configuration](../server/configuration.md)). A default for each text would cut or refuse data that is right, and the contract would not show why.
- **A warning.** Warnings pass, so an agent that works until the check is green leaves them.
- **A package that analyses regular expressions.** `scslre` finds more forms, but it and its dependencies add about 2 MB to the CLI, and its last release is from 2023.
