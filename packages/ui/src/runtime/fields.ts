import { toText } from '../shared.ts';

/** The last value of each key written by `setProp`; `value` keeps the raw (unstringified) value. */
export const written: WeakMap<Element, Record<string, unknown>> = new WeakMap();

/** The runs of `useAsync()` in progress. */
export const reads: Set<Promise<void>> = new Set();

/**
 * Shows the bound state (`:checked`, or `:value` of a select) of a field again, which the user
 * changed: the state did not change when the handler failed, so no effect writes it. The text of
 * a text field is the work of the user and stays.
 */
export function showState(el: EventTarget): void {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- other targets have no such keys
  const { type, name, form, ownerDocument } = el as HTMLInputElement;
  // The browser cleared the other radio buttons of the group.
  const group =
    type === 'radio' && name
      ? (form ?? ownerDocument).querySelectorAll<HTMLInputElement>('[type=radio]')
      : [el];
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a field, or without state
  for (const one of group as Iterable<HTMLInputElement>) {
    const state = written.get(one);
    if (!state || one.name !== name || one.form !== form) continue;
    if ('checked' in state) one.checked = Boolean(state.checked);
    else if (type === 'select-one' && 'value' in state) one.value = toText(state.value);
  }
}
