// The type contract that the virtual TypeScript of a .vibe file is checked against (CONTRACTS C4).
// It only declares types: the compiler replaces the macros, and the helpers exist only in the
// virtual code. Every name here is a lockstep ABI with the language tools; it carries no semver
// promise.
// oxlint-disable typescript/no-explicit-any, typescript/no-empty-object-type -- C4 states these signatures
import type {
  Component,
  ComponentSignature,
  EmitFn,
  EmitsToProps,
  Handle,
  ModelRef,
} from './component.ts';
import type {
  EventHandlers,
  Events,
  HTMLAttributes,
  IntrinsicElementAttributes,
  ReservedProps,
} from './dom-types.ts';
import { vibeError } from './errors.gen.ts';
import type { ComputedRef, WritableComputedRef } from './reactivity/computed.ts';
import type { Ref, ShallowUnwrapRef } from './reactivity/ref.ts';

// Macros

/**
 * Declares the props of the component: `const { title = 'List' } = defineProps<{ title?: string }>()`.
 * Destructured props stay reactive, and a destructure default is the prop default.
 */
export declare function defineProps<P extends object = {}>(): Readonly<P>;
/** Declares the events as a record of payload tuples: `defineEmits<{ pick: [id: string] }>()`. */
export declare function defineEmits<E extends Record<string, unknown[]> = {}>(): EmitFn<E>;
/** Declares the slots and the props each one receives: `defineSlots<{ item?: (props: { item: Item }) => unknown }>()`. */
export declare function defineSlots<
  S extends Record<string, ((props: never) => unknown) | undefined> = {},
>(): Readonly<S>;
/**
 * Declares a two-way bound prop: `modelValue` by default, or the named one. The ref reads the prop
 * and writing it emits `update:<name>`. Destructure it for the modifiers: `const [m, mods] = defineModel()`.
 */
export declare function defineModel<T, M extends PropertyKey = string>(
  o: { required: true } | { default: () => T },
): ModelRef<T, M>;
export declare function defineModel<T, M extends PropertyKey = string>(o?: {
  required?: false;
}): ModelRef<T | undefined, M>;
export declare function defineModel<T, M extends PropertyKey = string>(
  name: string,
  o: { required: true } | { default: () => T },
): ModelRef<T, M>;
export declare function defineModel<T, M extends PropertyKey = string>(
  name: string,
  o?: { required?: false },
): ModelRef<T | undefined, M>;
/** Sets the value that a template ref to this component holds. */
export declare function defineExpose<X extends object>(exposed: X): X;
/** Sets the component name and whether fallthrough attributes land on the root element. */
export declare function defineOptions(o: { name?: string; inheritAttrs?: boolean }): void;

// Helpers of the virtual code

type Tags = {
  readonly [K in keyof IntrinsicElementAttributes]: IntrinsicElementAttributes[K] &
    EventHandlers<Events>;
};
// Not `export declare const`: the declaration emitter drops the types that an ambient variable
// references, and Node's type stripping keeps the `export { tags }` of a local `declare const`.
/** The attributes and event handlers of each intrinsic element. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the module throws before any read
export const tags: Tags = undefined as never;
/** Checks the attributes of an intrinsic element: `el(tags.div)({ id: e })`. */
export declare function el<A>(attrs: A): (props: A & ReservedProps<Element | null>) => void;
/** Accepts any attribute of a custom element; `on*` handlers receive an `Event`. */
export declare function customElement(props: {
  [k: string]: unknown;
  [k: `on${string}`]: ((event: Event) => unknown) | undefined;
}): void;
/** The signature of a component: called with its props, it returns its handle. */
export declare function component<C extends Component<any>>(
  c: C,
): NonNullable<C[typeof ComponentSignature]>;
/** The loose signature of `<component :is>`: its props and slots are not checked. */
export declare function dynamicComponent(
  c: Component<any> | null | undefined,
): (props: {
  [k: string]: unknown;
  [k: `on${string}`]: ((...args: unknown[]) => unknown) | undefined;
}) => Handle<
  Record<string, ((props: Record<string, unknown>) => unknown) | undefined>,
  unknown,
  Record<string, unknown[]>
>;
/** The template view of the setup bindings: refs are unwrapped one level. */
export declare function unrefs<S extends object>(setup: S): Readonly<ShallowUnwrapRef<S>>;
/**
 * The write targets of the template. Refs are writable with their setter type, and so are the
 * `let` bindings `L`, which a `:ref` function writes. Everything else is readonly: computed refs,
 * consts, other `let` bindings, props and imports.
 */
export declare function writable<S extends object, L extends keyof S>(setup: S): Writable<S, L>;
/** The template globals: the props, plus `$attrs`, `$slots`, `$emit` and `$props`. */
export declare function ctx<P, E extends Record<string, unknown[]>, S>(): Readonly<P> & {
  readonly $attrs: Record<string, unknown>;
  readonly $slots: Readonly<S>;
  readonly $emit: EmitFn<E>;
  readonly $props: Readonly<P>;
};
/** The items of a `v-for` source: `[value, index]`, or `[value, key, index]` for an object. */
export declare function vFor(source: number): Iterable<[value: number, index: number]>;
export declare function vFor(source: string): Iterable<[value: string, index: number]>;
export declare function vFor<T>(
  source: Iterable<T> | ArrayLike<T> | null | undefined,
): Iterable<[value: T, index: number]>;
export declare function vFor<T extends object>(
  source: T,
): Iterable<[value: T[keyof T], key: keyof T & string, index: number]>;
/** The props a slot passes, for a scoped slot's destructure: `const [{ item }] = slotParams(slot)`. */
export declare function slotParams<P>(slot: ((props: P) => unknown) | undefined): [props: P];
/** A `<slot>` outlet of a component with `defineSlots`: checks the props it passes. */
export declare function slot<S, K extends keyof S>(): NonNullable<S[K]>;
/** What the `number` modifier of `v-model` makes of the value that a component emits. */
export declare function toNumber<T>(value: T): T extends string ? number | undefined : T;
/**
 * Checks a value that the page prints, as in `{{ value }}`: text, or a value with its own text. An
 * object, a function or a promise has none.
 */
export declare function text<T>(value: T & Printed<NoText<T> | Falsy<T>>): T;
/** Checks a value inside a template string of the template, which also prints `undefined`. */
export declare function piece<T>(value: T & Printed<NoText<T> | Falsy<T> | Missing<T>>): T;
/** Checks that a template ref target holds the element or component it is set on. */
export declare function templateRef<T>(target: { readonly value: T }, el: NoInfer<T>): void;
/** The type of the default export of a .vibe module. */
export declare function defineComponent<
  P,
  E extends Record<string, unknown[]>,
  S,
  X,
  M,
>(): Component<(props: PropsOf<P, E, M>) => Handle<S, X, E>>;

type PropsOf<P, E extends Record<string, unknown[]>, M> = P &
  M &
  EmitsToProps<E> &
  Omit<HTMLAttributes, keyof P | keyof M | keyof EmitsToProps<E>> &
  ReservedProps;

type Primitive = string | number | bigint | boolean | null | undefined | void;
declare const fix: unique symbol;
/** The type that a value without a text does not have; `Fix` is what the type error says. */
interface HasNoText<Fix extends string> {
  readonly [fix]: Fix;
}
type Printed<Fix extends string> = [Fix] extends [never] ? unknown : HasNoText<Fix>;
type IsAny<T> = 0 extends 1 & T ? true : false;

/** Why a value of `T` has no text, for each member of a union; `never` when it has one. */
type NoText<T, All = T> =
  IsAny<T> extends true
    ? never
    : unknown extends T
      ? never
      : T extends Primitive
        ? never
        : T extends Ref<infer V>
          ? NoText<V>
          : T extends (...args: never) => unknown
            ? // `string | (() => string)`: such a value is most often the string.
              [Extract<All, string>] extends [never]
              ? 'Call the function, as in {{ name() }}'
              : never
            : T extends PromiseLike<unknown>
              ? 'Await the promise in the script, for example with useAsync(), and show its value'
              : T extends Date
                ? 'Format the date, as in {{ date.toLocaleDateString("en") }}'
                : T extends readonly unknown[]
                  ? 'Join the list, as in {{ list.join(", ") }}, or show each item with v-for'
                  : // A type that declares `toString()`, such as `URL`, has its own text.
                    'toString' extends keyof T
                    ? never
                    : 'An object prints as JSON. Show one of its properties';

/** `condition && value` prints the condition when it is false or 0. */
type Falsy<T> =
  IsAny<T> extends true
    ? never
    : [T] extends [boolean | null | undefined | void]
      ? never
      : false extends T
        ? true extends T
          ? never
          : 'The text is "false" when the condition is false. Write v-if, or {{ condition ? value : "" }}'
        : 0 extends T
          ? number extends T
            ? never
            : [Extract<T, string>] extends [never]
              ? never
              : 'The text is "0" when the number is 0. Write v-if, or {{ count > 0 ? value : "" }}'
          : never;

type Missing<T> =
  IsAny<T> extends true
    ? never
    : unknown extends T
      ? never
      : T extends null | undefined | void
        ? 'The text is "undefined" when the value is missing. Wait for the value with v-if, or give a default, as in ${name ?? ""}'
        : never;

// A WritableComputedRef is also a ComputedRef, so it is checked first.
type IsWritable<V, K, L> = K extends L
  ? true
  : V extends WritableComputedRef<any, any>
    ? true
    : V extends ComputedRef
      ? false
      : V extends Ref
        ? true
        : false;

// S appears only in the setter, so it is inferred only from the same interface. ShallowRef and
// ModelRef fall back to the getter type, which their setters take.
type Setter<V> =
  V extends WritableComputedRef<any, infer S>
    ? S
    : V extends Ref<infer T, infer S>
      ? unknown extends S
        ? T
        : S
      : V;

type Writable<S, L extends keyof S> = {
  -readonly [K in keyof S as IsWritable<S[K], K, L> extends true ? K : never]: K extends L
    ? S[K]
    : Setter<S[K]>;
} & {
  readonly [
    K in keyof S as IsWritable<S[K], K, L> extends true ? never : K
  ]: ShallowUnwrapRef<S>[K];
};

throw vibeError('VIBE5900');
