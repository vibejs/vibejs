# 0045. Forms wait for their handler, and fields show their state

- Status: Accepted
- Date: 2026-12-28

## Context

Three mistakes with forms are common, documented and silent. They pass the type check, and a test finds them only when its author thought of them.

- A form with an async handler sends twice on a double click. 4 of the 14 such forms in the official examples did.
- A checkbox with `:checked` and `@change` keeps the click after the request failed. No state changed, so no effect writes the element. The todo example loaded its whole list again for this reason.
- `v-model.number` writes `''` into a `Ref<number>` when the user empties the field.

A check could ask for the missing code in each app. The runtime can make the code unnecessary.

## Decision

- While the promise that a `submit` listener returns is pending, this listener ignores the next submit and prevents its default action. There is no option: a listener that returns no promise never waits, as in `@submit.prevent="void send()"`.
- The lock has no time limit. A handler that never settles leaves a form that does nothing, and in development the ignored submit warns VIBE5405 when the handler has run for ten seconds. A limit would send twice exactly when the server is slow, which is the case with the most harm, such as a payment.
- After a `change` listener and the promise that it returns, a checkbox, a radio group or a `<select>` with one value shows its bound state again. The runtime first waits for the flush and for the runs of `useAsync()` in progress, so a page that loads its data again does not flicker.
- A text field keeps its text. Its state may lag on purpose, and the text is the work of the user.
- A number field that is empty or holds no number gives `undefined`. The language tools type the write as `number | undefined`, so a `Ref<number>` is an error at the `v-model`. The text stays in the field while the user types, as in `-` before `-5`.

## Consequences

- An app that sends several messages at a time from one form must return no promise from its handler.
- `:checked` as a start value that only the browser keeps needs `:checked.attr`.
- A field whose data another library loads again shows the old state until that data is there. The handler can wait for it.
- The runtime of each app is about 230 B gzip larger, and the budget of C10 is 11 kB.

## Alternatives considered

- **A check that asks for a busy flag.** Each app would write the same five lines, and an error without `finally` leaves the button disabled.
- **`disabled` on the submit button by the runtime.** The app may bind `:disabled` itself, and a button that is disabled while it has the focus takes no more keys.
- **The last submit wins, or submits in a queue.** Both send twice.
- **`null` or `NaN` for an empty number field.** `NaN` has the type `number`, so nothing would report it. `undefined` is what an optional field of a contract takes.
