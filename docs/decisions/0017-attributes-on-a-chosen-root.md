# 0017. A root chosen with `v-if` inherits attributes

- Status: Accepted
- Date: 2026-12-27

## Context

A component passes the attributes it does not declare to its single root. The compiler marked a component as the single root (`isSingleRoot`, `CONTRACTS.md`, C3) only when it was the one root of the template. The runtime put attributes only on the element of the first `v-if`. A component with `v-else-if`, or with a component in a branch, lost `class` and `@click` from its parent, and nothing reported it. Vue renders one branch at a time, and that branch is the root.

## Decision

- The compiler passes `isSingleRoot = true` also for a component that is the only root of a branch of a root `v-if`, at any depth, or that is behind a root `:key`.
- The runtime follows nested dynamic blocks to the element that is shown now, and puts the attributes and the scope ids on it.
- A branch with several roots has no single root. It warns VIBE5201 in development when attributes are passed.

## Consequences

- A `class` or a listener that was lost now applies.
- Code compiled by an older compiler still runs. It keeps the old loss for components in a branch.

## Alternatives considered

- **Report a dynamic root as an error.** `v-if` with `v-else` at the root is common, and it has one clear meaning.
