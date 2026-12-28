// Upstream: vuejs/core@bf5f0dd877dd3c23ce85c2cbc1dd771567e84c8c packages/runtime-dom/src/directives/vModel.ts (MIT)
// Upstream: vuejs/core@bf5f0dd877dd3c23ce85c2cbc1dd771567e84c8c packages/runtime-dom/src/directives/vShow.ts (MIT)
// Upstream: vuejs/core@bf5f0dd877dd3c23ce85c2cbc1dd771567e84c8c packages/shared/src/looseEqual.ts (MIT)
//
// The model kind is chosen at compile time from the element and its static `type`.
import { toRaw } from '../reactivity/dep.ts';
import { isObject, toNumber, toText } from '../shared.ts';
import { getValue, modelSync, setAttr, setText, shown } from './dom.ts';
import { on } from './events.ts';
import { isHydrating, isMarkingRanges } from './hydrateState.ts';
import { renderEffect } from './renderEffect.ts';
import { queuePostFlushCb } from './scheduler.ts';

/** Equality of model values: dates by time, arrays and plain objects by content, others as text. */
function looseEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  if (typeof a === 'symbol' || typeof b === 'symbol') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, i) => looseEqual(item, b[i]))
    );
  }
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && looseEqual(a[key], b[key]))
    );
  }
  return String(a) === String(b);
}

const looseIndexOf = (array: unknown[], value: unknown): number =>
  array.findIndex((item) => looseEqual(item, value));

/** Whether an array or `Set` model holds `value`. */
const holds = (model: unknown[] | Set<unknown>, value: unknown): boolean =>
  model instanceof Set ? model.has(value) : looseIndexOf(model, value) >= 0;

/** Checks `el`. A server render writes the attribute: the HTML does not hold DOM properties. */
function setChecked(el: HTMLInputElement, checked: boolean): void {
  if (isMarkingRanges()) setAttr(el, 'checked', checked);
  else if (el.checked !== checked) el.checked = checked;
}

/** Inputs in an IME composition: their value is not assigned until it ends. */
const composing = new WeakSet<EventTarget>();

/** Holds the display of an element that a server render hides, whose style has only `none`. */
const DISPLAY = 'data-vibe-display';

/**
 * Hides `el` with `display: none` while `get()` is falsy and restores its own display (or the
 * display of its `:style` binding) when shown. Codegen emits it for `v-show` on an element.
 */
export function applyVShow(el: HTMLElement, get: () => unknown): void {
  const state = { display: el.style.display === 'none' ? '' : el.style.display, hidden: false };
  if (isHydrating() && el.hasAttribute(DISPLAY)) {
    state.display = el.getAttribute(DISPLAY)!;
    el.removeAttribute(DISPLAY);
  }
  shown.set(el, state);
  renderEffect(() => {
    state.hidden = !get();
    if (isMarkingRanges() && state.hidden && state.display) {
      el.setAttribute(DISPLAY, state.display);
    }
    el.style.display = state.hidden ? 'none' : state.display;
  });
}

/**
 * `v-model` on a text-like `<input>` or a `<textarea>`: assigns the value on `input` (`change`
 * with `lazy`), cast by `trim` and `number` (also for `type="number"`), and not while an IME
 * composition is open. Text that is no number, also an empty field, gives `undefined`. Writes the model to the element only when the element does not already
 * show it.
 */
export function applyTextModel(
  el: HTMLInputElement | HTMLTextAreaElement,
  get: () => unknown,
  set: (v: unknown) => void,
  mods: { lazy?: boolean; number?: boolean; trim?: boolean } = {},
): void {
  const { lazy, trim } = mods;
  const number = mods.number || el.type === 'number';
  const cast = (value: string): unknown => {
    const text = trim ? value.trim() : value;
    return number ? toNumber(text) : text;
  };
  on(el, lazy ? 'change' : 'input', () => {
    if (!composing.has(el)) set(cast(el.value));
  });
  if (trim || number) {
    on(el, 'change', () => {
      el.value = toText(cast(el.value) ?? '');
    });
  }
  if (!lazy) {
    const end = () => {
      if (composing.delete(el)) el.dispatchEvent(new Event('input'));
    };
    on(el, 'compositionstart', () => composing.add(el));
    on(el, 'compositionend', end);
    // Some browsers fire `change` instead of `compositionend` when the focus moves.
    on(el, 'change', end);
  }
  const show = (value: unknown): void => {
    if (isMarkingRanges()) {
      if (el.tagName === 'TEXTAREA') setText(el, toText(value ?? ''));
      else setAttr(el, 'value', value);
      return;
    }
    // Unresolved text of a composition stays.
    if (composing.has(el)) return;
    // Text that gives the model stays as typed: `1.` for 1, `-` for no number yet.
    if (number && !/^0\d/.test(el.value) && toNumber(el.value) === value) return;
    const next = value == null ? '' : value;
    if (el.value === next) return;
    const root = el.getRootNode();
    const focused =
      (root instanceof Document || root instanceof ShadowRoot) && root.activeElement === el;
    // A focused, trimmed input keeps the spaces being typed.
    if (focused && trim && el.value.trim() === next) return;
    el.value = toText(next);
  };
  let model: unknown;
  if (el.type === 'range') modelSync.set(el, () => show(model));
  renderEffect(() => show((model = get())));
}

/**
 * `v-model` on a checkbox. A boolean model takes `values.true()` / `values.false()` (the
 * `true-value` and `false-value` bindings, default `true` and `false`); an array or `Set` model
 * holds the values (`getValue`) of the checked boxes.
 */
export function applyCheckboxModel(
  el: HTMLInputElement,
  get: () => unknown,
  set: (v: unknown) => void,
  values: { true?: () => unknown; false?: () => unknown } = {},
): void {
  let model: unknown;
  let trueValue: unknown;
  const valueOf = (checked: boolean): unknown => {
    const fn = checked ? values.true : values.false;
    return fn ? fn() : checked;
  };
  on(el, 'change', () => {
    const value = getValue(el);
    const checked = el.checked;
    if (Array.isArray(model)) {
      const index = looseIndexOf(model, value);
      if (checked && index < 0) set([...model, value]);
      else if (!checked && index >= 0) set(model.filter((_, i) => i !== index));
    } else if (model instanceof Set) {
      const copy = new Set(model);
      if (checked) copy.add(value);
      else copy.delete(value);
      set(copy);
    } else {
      set(valueOf(checked));
    }
  });
  const sync = () => {
    const checked =
      Array.isArray(model) || model instanceof Set
        ? holds(model, getValue(el))
        : looseEqual(model, trueValue);
    setChecked(el, checked);
  };
  modelSync.set(el, sync);
  renderEffect(() => {
    model = get();
    trueValue = valueOf(true);
    sync();
  });
}

/** `v-model` on a radio button: checked while the model equals its value (`getValue`). */
export function applyRadioModel(
  el: HTMLInputElement,
  get: () => unknown,
  set: (v: unknown) => void,
): void {
  let model: unknown;
  on(el, 'change', () => set(getValue(el)));
  const sync = () => setChecked(el, looseEqual(model, getValue(el)));
  modelSync.set(el, sync);
  renderEffect(() => {
    model = get();
    sync();
  });
}

/** Writes the `selected` attributes of a server render, whose DOM has no `selectedIndex`. */
function markSelected(el: HTMLSelectElement, value: unknown): void {
  let found = false;
  for (const option of el.querySelectorAll('option')) {
    // The server's DOM does not fall back to the text of an option without a value.
    const raw = getValue(option);
    const optionValue =
      isObject(raw) || option.hasAttribute('value')
        ? raw
        : option.textContent.trim().replaceAll(/\s+/g, ' ');
    const selected: boolean =
      Array.isArray(value) || value instanceof Set
        ? holds(value, optionValue)
        : !found && looseEqual(optionValue, value);
    found ||= selected;
    setAttr(option, 'selected', selected);
  }
}

/** Selects the options whose values match `value` (an array or a `Set` for `multiple`). */
function setSelected(el: HTMLSelectElement, value: unknown): void {
  if (isMarkingRanges()) return markSelected(el, value);
  const multiple = el.multiple;
  if (multiple && !Array.isArray(value) && !(value instanceof Set)) return;
  for (let i = 0; i < el.options.length; i++) {
    const option = el.options[i];
    const optionValue = getValue(option);
    if (Array.isArray(value) || value instanceof Set) option.selected = holds(value, optionValue);
    else if (looseEqual(optionValue, value)) {
      el.selectedIndex = i;
      return;
    }
  }
  if (!multiple) el.selectedIndex = -1;
}

/**
 * `v-model` on a `<select>`: the value (`getValue`, cast by `number`) of the selected option, or
 * for `multiple` an array (a `Set` while the model is a `Set`) of the selected values. Options
 * render after the select, so the selection is synced in the post-flush queue, after mount and
 * after each model change; a value just assigned from the element is not synced back. It is also
 * synced when the options change.
 */
export function applySelectModel(
  el: HTMLSelectElement,
  get: () => unknown,
  set: (v: unknown) => void,
  mods: { number?: boolean } = {},
): void {
  let model: unknown;
  let pending = false;
  let assigned: unknown;
  on(el, 'change', () => {
    const selected = [...el.options]
      .filter((option) => option.selected)
      .map((option) => {
        const value = getValue(option);
        return mods.number ? toNumber(toText(value)) : value;
      });
    pending = true;
    assigned = el.multiple ? (model instanceof Set ? new Set(selected) : selected) : selected[0];
    set(assigned);
  });
  // With `number`, an option with the value '' gives `undefined`.
  const current = () => (mods.number && model === undefined ? '' : toRaw(model));
  const sync = () => {
    if (!pending || toRaw(model) !== assigned) setSelected(el, current());
    pending = false;
  };
  renderEffect(() => {
    model = get();
    // Track the items of an array or Set model.
    if (Array.isArray(model) || model instanceof Set) model.forEach(() => {});
    queuePostFlushCb(sync);
  });
  if (isMarkingRanges()) return;
  new MutationObserver(() => setSelected(el, current())).observe(el, {
    childList: true,
    subtree: true,
    characterData: true,
    attributeFilter: ['value'],
  });
}
