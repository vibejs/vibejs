import { vibeError } from '../errors.gen.ts';
import { activeEffectScope, onScopeDispose } from '../reactivity/effectScope.ts';
import { shallowRef, type ShallowRef } from '../reactivity/ref.ts';
import { onWatcherCleanup, watchEffect } from './watch.ts';

const release = (waiters: (() => void)[]): void => waiters.forEach((resolve) => resolve());

/** The two results of the typed client, by their shape: this package does not depend on it. */
interface Success<D> {
  readonly ok: true;
  readonly data: D;
  readonly response: unknown;
}
interface Failure<E> {
  readonly ok: false;
  readonly error: E;
  readonly response: unknown;
}

/** What `data` holds when `fn` resolves to `T`: the data of an API result, or `T` itself. */
type DataOf<T> = T extends Success<infer D> ? D : T extends Failure<unknown> ? never : T;
type FailureOf<T> = T extends Failure<infer E> ? E : never;
/** What `error` holds: the failure of an API result, or whatever `fn` throws. */
type ErrorOf<T> = [FailureOf<T>] extends [never] ? unknown : FailureOf<T> | undefined;

/** Whether `value` is a result of the typed client; a `Response` has `ok` but no `response`. */
const isApiResult = (value: unknown): value is Success<unknown> | Failure<unknown> =>
  typeof value === 'object' &&
  value !== null &&
  'ok' in value &&
  'response' in value &&
  (value.ok ? 'data' : 'error') in value;

/**
 * Loads data with `fn` and keeps it current: `fn` runs again, after the previous run is aborted,
 * when a reactive value that it read before its first `await` changes, and the current run is
 * aborted when the owner scope stops. An aborted run never touches `data`, `error` or `loading`.
 * A result of the typed client is opened: `data` holds the data of a success and `error` the HTTP
 * or network failure, which clears `data`. `error` also holds what `fn` throws. `refresh()` runs
 * `fn` again and resolves, never rejects, once that run is over; called from `fn` before its first
 * `await`, it joins the run that is starting.
 *
 * @example
 * const { data: todo, error } = useAsync((signal) =>
 *   api.todos.one({ params: { id: route.params.id } }, { signal }),
 * );
 * // In the template: <p v-if="error">{{ error.code }}</p><h1 v-else-if="todo">{{ todo.title }}</h1>
 */
export function useAsync<T>(fn: (signal: AbortSignal) => Promise<T>): {
  readonly data: Readonly<ShallowRef<DataOf<T> | undefined>>;
  readonly error: Readonly<ShallowRef<ErrorOf<T>>>;
  readonly loading: Readonly<ShallowRef<boolean>>;
  refresh(): Promise<void>;
} {
  const scope = activeEffectScope;
  if (!scope) throw vibeError('VIBE7301');
  const data = shallowRef<unknown>(undefined);
  const error = shallowRef<unknown>(undefined);
  const loading = shallowRef(false);
  const runs = shallowRef(0);
  // The `refresh()` calls that wait for the next run.
  let pending: (() => void)[] = [];
  // The waiters of the run whose synchronous part is executing, if any.
  let starting: (() => void)[] | undefined;

  watchEffect(() => {
    void runs.value;
    const waiters = pending;
    pending = [];
    const controller = new AbortController();
    onWatcherCleanup(() => {
      controller.abort();
      release(waiters);
    });
    loading.value = true;
    error.value = undefined;
    const settle = (apply: () => void): void => {
      if (!controller.signal.aborted) {
        apply();
        loading.value = false;
      }
      release(waiters);
    };
    starting = waiters;
    // The executor runs now, so `fn` is tracked and a synchronous throw becomes a rejection.
    new Promise<T>((resolve) => resolve(fn(controller.signal))).then(
      (value) =>
        settle(() => {
          if (isApiResult(value)) {
            data.value = value.ok ? value.data : undefined;
            if (!value.ok) error.value = value.error;
          } else data.value = value;
        }),
      (reason: unknown) => settle(() => (error.value = reason)),
    );
    starting = undefined;
  });
  onScopeDispose(() => release(pending));

  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the run above opens the result
    data: data as Readonly<ShallowRef<DataOf<T> | undefined>>,
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the run above opens the result
    error: error as Readonly<ShallowRef<ErrorOf<T>>>,
    loading,
    refresh() {
      if (!scope.active) return Promise.resolve();
      // A watcher does not trigger itself, so a call from inside the run joins it.
      const waiters = starting ?? pending;
      if (!starting) runs.value++;
      return new Promise((resolve) => waiters.push(resolve));
    },
  };
}
