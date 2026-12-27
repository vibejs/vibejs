# 0014. Imported refs and props from two sources work as in Vue

- Status: Accepted
- Date: 2026-12-27

## Context

Two rules of the compiled template (`CONTRACTS.md`, C3) differed from Vue without a warning. An import was written as its bare name, so `v-if="isOpen"` tested the ref object and was always true. On a component, a key that came from two sources kept only the last value, so `class` with `:class`, or `v-model` with `@update:modelValue`, lost one of them. The type check accepted all of this code.

## Decision

- An import that can hold a ref is read through `_unref(name)` and written as `name.value`. Namespaces, `.vibe` components and exports of `@usevibejs/ui` keep the bare name. `unref` joins the runtime functions that compiled code may import.
- `class`, `style` and listeners from several sources add up on components, as they do on plain elements. The compiler passes them as one array, and the runtime merges `v-bind` objects the same way. For other keys the last source wins.
- `v-model:my-title` uses the key `onUpdate:myTitle`, the one that `@update:my-title` has.

## Consequences

- Code that was right in Vue is right here. Code compiled by an older compiler still runs.
- `unref` runs for each read of such an import. It is one property test.
- `stopImmediatePropagation()` in one merged listener does not skip the others.

## Alternatives considered

- **Report both as errors.** It would keep the runtime smaller, but the code is common and has one clear meaning.
- **Decide from types whether an import is a ref.** The compiler sees one file at a time and has no types.
