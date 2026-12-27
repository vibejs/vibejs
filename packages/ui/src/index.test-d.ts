// oxlint-disable typescript/no-generated-empty-object-type -- the default component's records are `{}`
// The public type surface: every type of the C4 contract and the public API is exported from the
// package entry, so a missing export fails `tsc -b`.
import { expectTypeOf } from 'vitest';
import type {
  App,
  AppConfig,
  ClassValue,
  Component,
  ComponentEmits,
  ComponentExposed,
  ComponentHandle,
  ComponentProps,
  ComponentSlots,
  ComputedRef,
  CSSProperties,
  DeepReadonly,
  EffectScope,
  EmitFn,
  EmitsToProps,
  Handle,
  HTMLAttributes,
  InjectionKey,
  IntrinsicElementAttributes,
  MaybeRef,
  MaybeRefOrGetter,
  ModelRef,
  OnCleanup,
  Plugin,
  Raw,
  Reactive,
  Ref,
  ReservedProps,
  SetupContext,
  ShallowReactive,
  ShallowRef,
  ShallowUnwrapRef,
  Slot,
  Slots,
  StyleValue,
  TemplateRef,
  ToRef,
  ToRefs,
  UnwrapNestedRefs,
  UnwrapRef,
  WatchCallback,
  WatchHandle,
  WatchOptions,
  WatchSource,
  WatchStopHandle,
  WritableComputedRef,
} from './index.ts';

type Exported = [
  App,
  AppConfig,
  ClassValue,
  Component,
  ComponentEmits<Component>,
  ComponentExposed<Component>,
  ComponentHandle,
  ComponentProps<Component>,
  ComponentSlots<Component>,
  ComputedRef,
  CSSProperties,
  DeepReadonly<object>,
  EffectScope,
  EmitFn<Record<string, unknown[]>>,
  EmitsToProps<Record<string, unknown[]>>,
  Handle,
  HTMLAttributes,
  InjectionKey<unknown>,
  IntrinsicElementAttributes,
  MaybeRef,
  MaybeRefOrGetter,
  ModelRef<unknown>,
  OnCleanup,
  Plugin,
  Raw<object>,
  Reactive<object>,
  Ref,
  ReservedProps,
  SetupContext,
  ShallowReactive<object>,
  ShallowRef,
  ShallowUnwrapRef<object>,
  Slot,
  Slots,
  StyleValue,
  TemplateRef,
  ToRef<unknown>,
  ToRefs,
  UnwrapNestedRefs<object>,
  UnwrapRef<unknown>,
  WatchCallback,
  WatchHandle,
  WatchOptions,
  WatchSource,
  WatchStopHandle,
  WritableComputedRef<unknown>,
];
expectTypeOf<Exported>().not.toBeAny();

// CSSProperties is the csstype object form of a style value, with custom properties.
expectTypeOf<CSSProperties>().toExtend<StyleValue>();
expectTypeOf<{ color: 'red'; '--gap': 2 }>().toExtend<CSSProperties>();
// @ts-expect-error an unknown CSS property
const style: CSSProperties = { colour: 'red' };
expectTypeOf(style).toEqualTypeOf<CSSProperties>();
// A number is a value of unitless properties only: the browser drops `width: 100`.
expectTypeOf<{
  width: 0;
  lineHeight: 1.5;
  zIndex: 2;
  'stroke-width': 2;
}>().toExtend<CSSProperties>();
expectTypeOf<{ width: number }>().not.toExtend<CSSProperties>();
expectTypeOf<{ 'margin-top': number }>().not.toExtend<CSSProperties>();
