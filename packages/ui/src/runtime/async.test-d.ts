import { expectTypeOf } from 'vitest';
import type { ShallowRef } from '../reactivity/ref.ts';
import { useAsync } from './async.ts';

interface Problem {
  readonly code: 'TODO_NOT_FOUND' | 'NETWORK_ERROR';
}
// A union shaped like the typed client's `ApiResult`.
type Result =
  | { readonly ok: true; readonly data: { title: string }; readonly response: Response }
  | { readonly ok: false; readonly error: Problem; readonly response: Response | undefined };
declare const call: (input: undefined, options: { signal: AbortSignal }) => Promise<Result>;

// An API result is opened: the data of a success and the typed failure.
const todo = useAsync((signal) => call(undefined, { signal }));
expectTypeOf(todo.data).toEqualTypeOf<Readonly<ShallowRef<{ title: string } | undefined>>>();
expectTypeOf(todo.error).toEqualTypeOf<Readonly<ShallowRef<Problem | undefined>>>();
expectTypeOf(todo.loading).toEqualTypeOf<Readonly<ShallowRef<boolean>>>();
expectTypeOf<ReturnType<typeof todo.refresh>>().toEqualTypeOf<Promise<void>>();

// Everything else stays as it is, and `error` holds whatever was thrown.
declare const own: () => Promise<{ ok: true; data: number } | { ok: false; error: string }>;
const other = useAsync(own);
expectTypeOf(other.data).toEqualTypeOf<
  Readonly<ShallowRef<{ ok: true; data: number } | { ok: false; error: string } | undefined>>
>();
expectTypeOf(other.error).toEqualTypeOf<Readonly<ShallowRef<unknown>>>();
const response = useAsync(() => fetch('/'));
expectTypeOf(response.data).toEqualTypeOf<Readonly<ShallowRef<Response | undefined>>>();
// oxlint-disable-next-line typescript/no-explicit-any -- `any` is what `Response.json()` gives
const json = useAsync(async (): Promise<any> => (await fetch('/')).json());
expectTypeOf(json.data.value).toBeAny();
expectTypeOf(json.error).toEqualTypeOf<Readonly<ShallowRef<unknown>>>();

// The refs are read-only.
// @ts-expect-error data is read-only
todo.data.value = undefined;
// @ts-expect-error error is read-only
todo.error.value = undefined;
// @ts-expect-error loading is read-only
todo.loading.value = false;
