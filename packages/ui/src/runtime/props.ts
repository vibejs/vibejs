// Upstream: vuejs/core@bf5f0dd877dd3c23ce85c2cbc1dd771567e84c8c packages/runtime-core/src/componentEmits.ts (MIT)
// Upstream: vuejs/core@bf5f0dd877dd3c23ce85c2cbc1dd771567e84c8c packages/runtime-core/src/helpers/useModel.ts (MIT)
//
// Props, attrs and emits read the getters a parent passes, so a read tracks the parent's state.
import type { EmitFn, ModelRef } from '../component.ts';
import { vibeError } from '../errors.gen.ts';
import { computed } from '../reactivity/computed.ts';
import { ref, shallowRef, type Ref } from '../reactivity/ref.ts';
import {
  camelize,
  capitalize,
  hasChanged,
  hyphenate,
  isMergedKey,
  isObject,
  toNumber,
} from '../shared.ts';
import { warn } from '../warn.ts';
import { callHandlers } from './errorHandling.ts';
import { setupInstance, type ComponentInstance } from './instance.ts';
import { watchSyncEffect } from './watch.ts';

/** The props a parent passes: a getter per key, and `$` for `v-bind` objects (the last one wins; `class`, `style` and listeners merge). */
export type RawProps = Record<string, () => unknown> & { $?: (() => Record<string, unknown>)[] };

const isListener = (key: string): boolean => /^on[^a-z]/.test(key);

/** The `$` sources of `raw`. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `$` is the only non-getter key
const sources = (raw: RawProps | null): (() => unknown)[] =>
  (raw?.$ as (() => unknown)[] | undefined) ?? [];

/**
 * The getter of the first of `names` that `raw` holds: in the last `$` object that has one, else
 * static. `class`, `style` and listeners merge instead: the static value, then each `$` object's
 * in order, so inherited attributes (the last source) add classes and win per style key. More
 * than one value is an array.
 */
function findRaw(raw: RawProps | null, names: readonly string[]): (() => unknown) | undefined {
  if (!raw) return undefined;
  const dynamic = sources(raw);
  if (isMergedKey(names[0])) {
    // `v-bind="$attrs"` on a root component is also what it inherits: the same object, or the same
    // value of a copy, counts once.
    const objects = [...new Set(dynamic.map((get) => get()))].filter(isObject);
    for (const name of names) {
      const values: unknown[] = Object.hasOwn(raw, name) ? [raw[name]()] : [];
      for (const source of objects) {
        if (name in source && !values.includes(source[name])) values.push(source[name]);
      }
      if (values.length) return () => (values.length === 1 ? values[0] : values);
    }
    return undefined;
  }
  for (let i = dynamic.length - 1; i >= 0; i--) {
    const source = dynamic[i]();
    if (!isObject(source)) continue;
    for (const name of names) if (name in source) return () => source[name];
  }
  for (const name of names) if (name !== '$' && Object.hasOwn(raw, name)) return raw[name];
  return undefined;
}

/** Every key of `raw`, static and in `$` objects. */
function rawKeys(raw: RawProps | null): string[] {
  const keys = new Set<string>();
  for (const key in raw) if (key !== '$') keys.add(key);
  for (const source of sources(raw)) {
    const value = source();
    if (isObject(value)) for (const key in value) keys.add(key);
  }
  return [...keys];
}

const descriptor = (value: unknown): PropertyDescriptor => ({
  value,
  enumerable: true,
  configurable: true,
});

/**
 * An enumerable, getter-backed view of the keys of `raw` that `accept` takes: attrs and slot props.
 * With `keepListeners`, a listener stays the same function until what its getter reads changes.
 */
export function rawView(
  raw: RawProps | null,
  accept: (key: string) => boolean = () => true,
  keepListeners = false,
): Record<string, unknown> {
  const listeners = new Map<string, Ref<unknown>>();
  const read = (key: string): unknown => {
    if (!keepListeners || !isListener(key)) return findRaw(raw, [key])!();
    let listener = listeners.get(key);
    if (!listener) listeners.set(key, (listener = computed(() => findRaw(raw, [key])?.())));
    return listener.value;
  };
  const has = (key: string | symbol): key is string =>
    typeof key === 'string' && accept(key) && !!findRaw(raw, [key]);
  return new Proxy(
    {},
    {
      get: (_, key) => (has(key) ? read(key) : undefined),
      has: (_, key) => has(key),
      ownKeys: () => rawKeys(raw).filter((key) => accept(key)),
      getOwnPropertyDescriptor: (_, key) => (has(key) ? descriptor(read(key)) : undefined),
    },
  );
}

/**
 * The props of `instance`: a key is a prop when its camelCase form is in `__propKeys`. A prop
 * reads the last `$` object that has it, else its getter (by its camelCase or hyphenated key); an
 * `undefined` value falls back to the `__defaults` factory, run once per instance. The view is
 * shallow, reactive and readonly to `watch()` and `toRefs()`; a write warns VIBE5203.
 */
export function createProps(instance: ComponentInstance): Record<string, unknown> {
  const { def, rawProps } = instance;
  const keys = new Set(def.__propKeys);
  const defaults = new Map<string, unknown>();
  const propKey = (key: string | symbol): string | undefined => {
    const camel = typeof key === 'string' ? camelize(key) : '';
    return keys.has(camel) ? camel : undefined;
  };
  const get = (key: string): unknown => {
    const value = findRaw(rawProps, [key, hyphenate(key)])?.();
    const factory = def.__defaults?.[key];
    if (value !== undefined || !factory) return value;
    if (!defaults.has(key)) defaults.set(key, factory());
    return defaults.get(key);
  };
  return new Proxy(
    {},
    {
      get: (_, key) => {
        if (key === '__v_isReactive' || key === '__v_isReadonly' || key === '__v_isShallow') {
          return true;
        }
        const prop = propKey(key);
        return prop === undefined ? undefined : get(prop);
      },
      set: (_, key) => {
        if (__DEV__) warn(vibeError('VIBE5203', { key: String(key) }), instance);
        return true;
      },
      has: (_, key) => propKey(key) !== undefined,
      ownKeys: () => [...keys],
      getOwnPropertyDescriptor: (_, key) => {
        const prop = propKey(key);
        return prop === undefined ? undefined : descriptor(get(prop));
      },
    },
  );
}

/** Whether `key` is the `on*` listener of a declared event. */
function isEmitListener(emits: readonly string[], key: string): boolean {
  if (!isListener(key)) return false;
  const event = key.slice(2);
  return [event.charAt(0).toLowerCase() + event.slice(1), hyphenate(event), event].some((e) =>
    emits.includes(e),
  );
}

/** The attributes of `instance`: the keys a parent passes that are neither props nor declared listeners. */
export function createAttrs(instance: ComponentInstance): Record<string, unknown> {
  const keys = new Set(instance.def.__propKeys);
  const emits = instance.def.__emits ?? [];
  return rawView(
    instance.rawProps,
    (key) => !keys.has(camelize(key)) && !isEmitListener(emits, key),
    // `v-bind="{ ...$attrs }"` on the root holds the listeners that the root also inherits.
    true,
  );
}

/** Whether `instance` has attributes to pass on, now or later (a `v-bind` object). */
export const hasFallthrough = (instance: ComponentInstance): boolean =>
  !!instance.rawProps?.$ || Object.keys(instance.attrs).length > 0;

/** The modifiers of the model `name`: `modelModifiers` for `modelValue`, else `<name>Modifiers`. */
function modifiersOf(instance: ComponentInstance, name: string): Record<string, unknown> {
  const names =
    name === 'modelValue'
      ? ['modelModifiers']
      : [`${name}Modifiers`, `${camelize(name)}Modifiers`, `${hyphenate(name)}Modifiers`];
  const modifiers = findRaw(instance.rawProps, names)?.();
  return isObject(modifiers) ? modifiers : {};
}

/**
 * The `emit` of `instance`: calls the parent's `on<Event>` listener (as written, camelCase, or for
 * `update:x` hyphenated) with the arguments, routing errors as `'component event handler'`.
 * `update:x` applies the `trim` and `number` modifiers of the model. An event that `__emits`
 * does not declare warns VIBE5202.
 */
export function createEmit(instance: ComponentInstance): EmitFn<Record<string, unknown[]>> {
  return (event, ...args): unknown => {
    if (__DEV__ && !instance.def.__emits?.includes(event)) {
      warn(vibeError('VIBE5202', { name: instance.name ?? 'Anonymous', event }), instance);
    }
    const names = [`on${capitalize(event)}`, `on${capitalize(camelize(event))}`];
    let values: unknown[] = args;
    if (event.startsWith('update:')) {
      names.push(`on${capitalize(hyphenate(event))}`);
      const { trim, number } = modifiersOf(instance, event.slice(7));
      if (trim) values = values.map((a) => (typeof a === 'string' ? a.trim() : a));
      if (number) values = values.map((a) => (typeof a === 'string' ? toNumber(a) : a));
    }
    const handler = findRaw(instance.rawProps, names)?.();
    // For `@submit="emit('save')"`: the form waits for the handler of the parent.
    return callHandlers(handler, instance, 'component event handler', values);
  };
}

/**
 * `defineModel(name)`: a ref of the prop `name` whose writes emit `update:<name>`. While the
 * parent does not bind both the prop and its `onUpdate:<name>` listener, the ref keeps the written
 * value itself. Destructuring gives the ref and the modifiers: `const [model, modifiers] = ...`.
 * Codegen emits it in setup: `const model = useModel(__props, 'modelValue')`.
 */
export function useModel(props: Record<string, unknown>, name: string): ModelRef<unknown> {
  const instance = setupInstance('useModel');
  if (!instance) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- outside setup, a plain ref stands in
    return ref() as ModelRef<unknown>;
  }
  const local = shallowRef<unknown>(undefined);
  watchSyncEffect(() => {
    local.value = props[name];
  });
  const names = [name, camelize(name), hyphenate(name)];
  const model = {
    __v_isRef: true,
    get value() {
      return local.value;
    },
    set value(value: unknown) {
      if (!hasChanged(value, local.value)) return;
      const bound =
        findRaw(instance.rawProps, names) &&
        findRaw(
          instance.rawProps,
          names.map((n) => `onUpdate:${n}`),
        );
      if (!bound) local.value = value;
      instance.ctx.emit(`update:${name}`, value);
    },
    *[Symbol.iterator]() {
      yield model;
      yield modifiersOf(instance, name);
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a ref that also destructures
  return model as unknown as ModelRef<unknown>;
}

/** The fallthrough attributes of the component whose setup is running; VIBE5205 outside setup. */
export function useAttrs(): Record<string, unknown> {
  return setupInstance('useAttrs')?.attrs ?? {};
}
