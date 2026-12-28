// Upstream: vuejs/core@bf5f0dd877dd3c23ce85c2cbc1dd771567e84c8c packages/runtime-dom/__tests__/directives/vOn.spec.ts (MIT)
//
// The vOn cases attach with `on` instead of patchEvent. Wrappers are not cached per handler (each
// `on` call site wraps once), and a null handler is a type error rather than passed through.
import { isVibeError } from '@usevibejs/errors';
import { afterEach, describe, expect, it, test, vi } from 'vitest';
import { effectScope } from '../reactivity/effectScope.ts';
import { ref } from '../reactivity/ref.ts';
import { useAsync } from './async.ts';
import { setProp } from './dom.ts';
import { on, withKeys, withModifiers } from './events.ts';
import { renderEffect } from './renderEffect.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Dispatches an event with the given extra properties (`key`, `ctrlKey`, `button`, …). */
function triggerEvent(target: Element, event: string, props: Record<string, unknown> = {}) {
  const e = new Event(event, { bubbles: true, cancelable: true });
  Object.assign(e, event === 'click' ? { button: 0, ...props } : props);
  target.dispatchEvent(e);
  return e;
}

/** The [cause, info] pairs that reached the error handler. */
function spyErrors(): () => [unknown, unknown][] {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  return () =>
    spy.mock.calls.map(([logged]) =>
      isVibeError(logged, 'VIBE5102') ? [logged.cause, logged.args.info] : [logged, undefined],
    );
}

describe('on', () => {
  test('adds the listener directly with the given options', () => {
    const el = document.createElement('div');
    const add = vi.spyOn(el, 'addEventListener');
    const fn = vi.fn<(e: Event) => void>();
    const options = { once: true, passive: true, capture: true };
    on(el, 'click', fn, options);
    expect(add).toHaveBeenCalledWith('click', expect.any(Function), options);
    triggerEvent(el, 'click');
    triggerEvent(el, 'click');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn.mock.calls[0][0]).toBeInstanceOf(Event);
  });

  test('reports a throwing handler as a native event handler error', () => {
    const reported = spyErrors();
    const el = document.createElement('div');
    const err = new Error('boom');
    on(el, 'click', () => {
      throw err;
    });
    triggerEvent(el, 'click');
    expect(reported()).toEqual([[err, 'native event handler']]);
  });

  test('reports a rejected promise as a native event handler error', async () => {
    const reported = spyErrors();
    const el = document.createElement('div');
    const err = new Error('later');
    on(el, 'click', () => Promise.reject(err));
    triggerEvent(el, 'click');
    await new Promise((r) => setTimeout(r));
    expect(reported()).toEqual([[err, 'native event handler']]);
  });
});

/** A promise that the test settles. */
function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => ([resolve, reject] = [yes, no]));
  return { promise, resolve, reject };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

const submitted = (handler: () => unknown) => {
  const form = document.createElement('form');
  const fn = vi.fn<(e: Event) => unknown>(handler);
  on(form, 'submit', withModifiers(fn, ['prevent']));
  return { form, fn };
};

const field = (type: string, state: Record<string, unknown>, parent?: Element) => {
  const el = document.createElement('input');
  el.type = type;
  el.name = 'a';
  for (const [key, value] of Object.entries(state)) setProp(el, key, value);
  (parent ?? document.createElement('div')).append(el);
  return el;
};

/** What the user does: the browser changes the field, then fires the event. */
const change = async (el: HTMLInputElement | HTMLSelectElement, key: string, value: unknown) => {
  Reflect.set(el, key, value);
  triggerEvent(el, 'change');
  await settled();
};

/** A select with the options `a` and `b`. */
const choice = (multiple = false) => {
  const el = document.createElement('select');
  el.multiple = multiple;
  for (const value of ['a', 'b']) el.add(new Option(value, value));
  on(el, 'change', () => {});
  return el;
};

describe('a submit handler that returns a promise', () => {
  it('ignores the next submit until the promise settles', async () => {
    const runs: ReturnType<typeof deferred>[] = [];
    const { form, fn } = submitted(() => {
      runs.push(deferred());
      return runs.at(-1)!.promise;
    });
    const logged = spyErrors();
    triggerEvent(form, 'submit');
    // The page does not load again.
    expect(triggerEvent(form, 'submit').defaultPrevented).toBe(true);
    expect(fn).toBeCalledTimes(1);
    runs[0].resolve(undefined);
    await runs[0].promise;
    triggerEvent(form, 'submit');
    expect(fn).toBeCalledTimes(2);
    runs[1].reject(new Error('offline'));
    await vi.waitFor(() =>
      expect(logged()).toEqual([[new Error('offline'), 'native event handler']]),
    );
    triggerEvent(form, 'submit');
    expect(fn).toBeCalledTimes(3);
  });

  it('runs each submit of a handler without a promise, and other events', () => {
    const { form, fn } = submitted(() => {});
    triggerEvent(form, 'submit');
    triggerEvent(form, 'submit');
    expect(fn).toBeCalledTimes(2);
    const click = vi.fn<() => Promise<void>>(() => new Promise(() => {}));
    on(form, 'click', click);
    triggerEvent(form, 'click');
    triggerEvent(form, 'click');
    expect(click).toBeCalledTimes(2);
  });

  it('VIBE5405: warns when the promise is still pending after ten seconds', () => {
    const { form, fn } = submitted(() => new Promise(() => {}));
    const submitAt = (timeStamp: number) => {
      const event = new Event('submit');
      Object.defineProperty(event, 'timeStamp', { value: timeStamp });
      form.dispatchEvent(event);
    };
    submitAt(1000);
    submitAt(10_000);
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    submitAt(13_000);
    expect(warned).toHaveBeenCalledTimes(1);
    expect(warned.mock.calls[0][0]).toContain('VIBE5405');
    expect(warned.mock.calls[0][0]).toContain('after 12 seconds');
    vi.stubGlobal('__DEV__', false);
    submitAt(14_000);
    expect(warned).toHaveBeenCalledTimes(1);
    expect(fn).toBeCalledTimes(1);
  });
});

describe('a field whose state did not change', () => {
  it('a checkbox shows its state after the handler', async () => {
    const done = ref(false);
    const el = document.createElement('input');
    el.type = 'checkbox';
    renderEffect(() => setProp(el, 'checked', done.value));
    let result: Promise<void> | undefined;
    let next = false;
    on(el, 'change', () => {
      done.value = next;
      return result;
    });
    await change(el, 'checked', true);
    expect(el.checked).toBe(false);
    next = true;
    await change(el, 'checked', true);
    expect(el.checked).toBe(true);

    // With a promise, it shows the choice of the user until the promise settles.
    const run = deferred<void>();
    result = run.promise;
    await change(el, 'checked', false);
    expect(el.checked).toBe(false);
    run.resolve();
    await settled();
    expect(el.checked).toBe(true);
  });

  it('waits for the useAsync() that the change runs again', async () => {
    let answer = deferred<boolean>();
    const scope = effectScope();
    const read = scope.run(() => useAsync(() => answer.promise))!;
    const el = document.createElement('input');
    el.type = 'checkbox';
    renderEffect(() => setProp(el, 'checked', read.data.value));
    on(el, 'change', () => void read.refresh());
    answer.resolve(false);
    await settled();
    answer = deferred<boolean>();
    await change(el, 'checked', true);
    expect(el.checked).toBe(true);
    answer.resolve(false);
    await settled();
    expect(el.checked).toBe(false);
    scope.stop();
  });

  it('a radio group shows its state', async () => {
    const form = document.createElement('form');
    document.body.append(form);
    const [one, two] = [true, false].map((checked) => field('radio', { checked }, form));
    const other = field('radio', { checked: false });
    document.body.append(other);
    on(two, 'change', () => {});
    await change(two, 'checked', true);
    expect([one.checked, two.checked, other.checked]).toEqual([true, false, false]);
    for (const name of ['', 'b']) {
      const alone = field('radio', { checked: false }, document.body);
      alone.name = name;
      on(alone, 'change', () => {});
      await change(alone, 'checked', true);
      expect(alone.checked).toBe(false);
    }
  });

  it('a select shows its state', async () => {
    const el = choice();
    setProp(el, 'value', 'b');
    await change(el, 'value', 'a');
    expect(el.value).toBe('b');
    const free = choice();
    await change(free, 'value', 'b');
    expect(free.value).toBe('b');
    const many = choice(true);
    setProp(many, 'value', 'b');
    await change(many, 'value', 'a');
    expect(many.value).toBe('a');
  });

  it('keeps the text of the user, a field without a bound state and other targets', async () => {
    const text = field('text', { value: 'a' });
    const box = field('checkbox', { value: 'a' });
    const free = field('checkbox', {});
    for (const el of [text, box, free]) on(el, 'change', () => {});
    await change(text, 'value', 'b');
    await change(box, 'checked', true);
    await change(free, 'checked', true);
    expect([text.value, box.checked, free.checked]).toEqual(['b', true, true]);
    const seen = vi.fn<() => void>();
    const area = document.createElement('textarea');
    const target = new EventTarget();
    for (const el of [area, target]) on(el, 'change', seen);
    area.dispatchEvent(new Event('change'));
    target.dispatchEvent(new Event('change'));
    await settled();
    expect(seen).toBeCalledTimes(2);
  });
});

describe('runtime-dom: v-on directive', () => {
  test('it should support "stop" and "prevent"', () => {
    const parent = document.createElement('div');
    const child = document.createElement('input');
    parent.appendChild(child);
    const childNextValue = withModifiers(vi.fn<(e: Event) => void>(), ['prevent', 'stop']);
    on(child, 'click', childNextValue);
    const parentNextValue = vi.fn<(e: Event) => void>();
    on(parent, 'click', parentNextValue);
    expect(triggerEvent(child, 'click').defaultPrevented).toBe(true);
    expect(parentNextValue).not.toBeCalled();
  });

  test('it should support "self"', () => {
    const parent = document.createElement('div');
    const child = document.createElement('input');
    parent.appendChild(child);
    const fn = vi.fn<(e: Event) => void>();
    const handler = withModifiers(fn, ['self']);
    on(parent, 'click', handler);
    triggerEvent(child, 'click');
    expect(fn).not.toBeCalled();
    triggerEvent(parent, 'click');
    expect(fn).toBeCalledTimes(1);
  });

  test('it should support key modifiers and system modifiers', () => {
    const keyNames = ['ctrl', 'shift', 'meta', 'alt'] as const;

    for (const keyName of keyNames) {
      const el = document.createElement('div');
      const fn = vi.fn<(e: Event) => void>();
      // <div @keyup[keyName].esc="test"/>
      const nextValue = withKeys(withModifiers(fn, [keyName]), ['esc', 'arrow-left']);
      on(el, 'keyup', nextValue);

      triggerEvent(el, 'keyup', { key: 'a' });
      expect(fn).not.toBeCalled();

      triggerEvent(el, 'keyup', { [`${keyName}Key`]: false, key: 'esc' });
      expect(fn).not.toBeCalled();

      triggerEvent(el, 'keyup', { [`${keyName}Key`]: true, key: 'Escape' });
      expect(fn).toBeCalledTimes(1);

      triggerEvent(el, 'keyup', { [`${keyName}Key`]: true, key: 'ArrowLeft' });
      expect(fn).toBeCalledTimes(2);
    }
  });

  test('it should support "exact" modifier', () => {
    const el = document.createElement('div');
    // Case 1: <div @keyup.exact="test"/>
    const fn1 = vi.fn<(e: Event) => void>();
    const next1 = withModifiers(fn1, ['exact']);
    on(el, 'keyup', next1);
    triggerEvent(el, 'keyup');
    expect(fn1.mock.calls.length).toBe(1);
    triggerEvent(el, 'keyup', { ctrlKey: true });
    expect(fn1.mock.calls.length).toBe(1);
    // Case 2: <div @keyup.ctrl.a.exact="test"/>
    const fn2 = vi.fn<(e: Event) => void>();
    const next2 = withKeys(withModifiers(fn2, ['ctrl', 'exact']), ['a']);
    on(el, 'keyup', next2);
    triggerEvent(el, 'keyup', { key: 'a' });
    expect(fn2).not.toBeCalled();
    triggerEvent(el, 'keyup', { key: 'a', ctrlKey: true });
    expect(fn2.mock.calls.length).toBe(1);
    // should not trigger if has other system modifiers
    triggerEvent(el, 'keyup', { key: 'a', ctrlKey: true, altKey: true });
    expect(fn2.mock.calls.length).toBe(1);
  });

  it('should support mouse modifiers', () => {
    const buttons = ['left', 'middle', 'right'] as const;
    const buttonCodes = { left: 0, middle: 1, right: 2 };
    for (const button of buttons) {
      const el = document.createElement('div');
      const fn = vi.fn<(e: Event) => void>();
      const handler = withModifiers(fn, [button]);
      on(el, 'mousedown', handler);
      for (const other of buttons.filter((b) => b !== button)) {
        triggerEvent(el, 'mousedown', { button: buttonCodes[other] });
      }
      expect(fn).not.toBeCalled();
      triggerEvent(el, 'mousedown', { button: buttonCodes[button] });
      expect(fn).toBeCalled();
      // A mouse modifier does not filter an event without a button.
      triggerEvent(el, 'mousedown');
      expect(fn).toBeCalledTimes(2);
    }
  });

  it('should handle multiple arguments when using modifiers', () => {
    const el = document.createElement('div');
    const fn = vi.fn<(e: Event, a: string, b: boolean) => void>();
    const handler = withModifiers(fn, ['ctrl']);
    const event = triggerEvent(el, 'click', { ctrlKey: true });
    handler(event, 'value', true);
    expect(fn).toBeCalledWith(event, 'value', true);
  });

  it('wraps a listener separately for different keys and modifiers', () => {
    const el1 = document.createElement('button');
    const el2 = document.createElement('button');
    const fn = vi.fn<(e: Event) => void>();
    const handler1 = withKeys(fn, ['a']);
    const handler2 = withKeys(fn, ['b']);
    expect(handler1 === handler2).toBe(false);
    on(el1, 'keyup', handler1);
    on(el2, 'keyup', handler2);
    triggerEvent(el1, 'keyup', { key: 'a' });
    triggerEvent(el2, 'keyup', { key: 'b' });
    expect(fn).toBeCalledTimes(2);
  });

  it('ignores an event without a key and an unknown modifier', () => {
    const el = document.createElement('div');
    const fn = vi.fn<(e: Event) => void>();
    on(el, 'keyup', withKeys(fn, ['a']));
    on(el, 'click', withModifiers(fn, ['unknown']));
    triggerEvent(el, 'keyup');
    expect(fn).not.toBeCalled();
    triggerEvent(el, 'click');
    expect(fn).toBeCalledTimes(1);
  });
});
