# 0011. Nested hydration: range markers and `enter`

- Status: Proposed
- Date: 2026-12-14

## Context

[0009](0009-server-rendering.md) made hydration reuse the server's DOM. The first `hydrate()` claimed only the direct children of the container. It matched an app whose root template has no dynamic blocks, and threw VIBE5307 for any child component, slot, `v-if`, `v-for` or `RouterView`. Codegen creates each block before it inserts it. When a block is created, the runtime does not know where its nodes will go, so it cannot find them in the server HTML.

## Decision

- A server render wraps the content of each block that `insert()` places in `<!--[-->` and `<!--]-->`. The root block and the runtime's own moves (`v-if` swaps, `v-for` items) write no markers.
- C3 gains `enter(parent, anchor?)`. Codegen calls it right before it creates each block that it inserts, with the `parent` and `anchor` of that `insert()`. During hydration it opens the server range that ends right before `anchor`, or at the end of `parent` without one. Outside hydration it does nothing.
- During hydration, `template()` claims the next node of the open range, the walkers step over nested ranges, and `insert()` moves no node and closes the range. A range with nodes left over is a mismatch, and so is a container with nodes left over. A fragment's anchor becomes the server's comment.
- The server writes no node for an empty text. Hydration creates that text node where codegen expects one.

## Consequences

- Server HTML carries two comments for each inserted block. `mount()` and the client bundle size do not change beyond the `enter` calls.
- Compiled output changes: every inserted block is preceded by one `_enter(...)` line. Components compiled before this change still mount, but cannot hydrate.
- Runtime code that inserts a block by hand calls `enter()` first, as `RouterLink` does for its slot.

## Alternatives considered

- **Pass the position to every block creator.** It changes the signature of `createIf`, `createFor`, `createComponent` and `createSlot` in C3 instead of adding one function.
- **Match the server nodes by position without markers.** An empty `v-if` or `v-for` has no nodes, so the client cannot tell where the next block starts.
- **Mount on the client and replace the server HTML.** The page flashes and loses focus and input. 0009 rules out a silent rebuild.
