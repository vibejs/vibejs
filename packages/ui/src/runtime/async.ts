import { isVibeError } from '@usevibejs/errors';
import { vibeError } from '../errors.gen.ts';
import { activeEffectScope, onScopeDispose } from '../reactivity/effectScope.ts';
import { shallowRef, type ShallowRef } from '../reactivity/ref.ts';
import { warn } from '../warn.ts';
import { reads } from './fields.ts';
import { currentInstance } from './instance.ts';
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

// The typed client hands each call that gets a signal to the function under this key.
const CALL = Symbol.for('vibejs.call');
interface ApiCall {
  /** Runs `listener` after a change, sent with `signal`, that makes the data of this call old. */
  onStale(listener: (signal: AbortSignal | undefined) => void): () => void;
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

/** What the browsers and Node say in the `TypeError` of a `fetch()` that got no answer. */
const NO_ANSWER =
  /^(?:Failed to fetch|fetch failed|Load failed|NetworkError|network error|terminated|The (?:Internet|network) connection)/i;

/** Whether `reason` comes from a mistake in the code and not from a request or a `throw` of the app. */
const isBug = (reason: unknown): reason is Error =>
  isVibeError(reason) ||
  (reason instanceof Error &&
    /^(?:Type|Reference|Range)Error$/.test(reason.name) &&
    !NO_ANSWER.test(reason.message));

/** The first line of the stack that is in the code of the app. */
const placeOf = ({ stack = '' }: Error): string =>
  stack.split('\n').find((line) => /:\d+:\d+\)?$/.test(line) && !line.includes('/node_modules/')) ??
  '';

/**
 * Loads data with `fn` and keeps it current: `fn` runs again, after the previous run is aborted,
 * when a reactive value that it read before its first `await` changes, and the current run is
 * aborted when the owner scope stops. An aborted run never touches `data`, `error` or `loading`.
 * A result of the typed client is opened: `data` holds the data of a success and `error` the HTTP
 * or network failure, which clears `data`. `error` also holds what `fn` throws. `fn` also runs again
 * after a successful call of the same client whose route names, in `invalidates`, a route that `fn`
 * called with its signal. A `TypeError` and the like is a bug and also warns. `refresh()` runs `fn` again and resolves, never rejects, once that run is
 * over; called from `fn` before its first `await`, it joins the run that is starting.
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
  const instance = currentInstance;
  if (!scope) throw vibeError('VIBE7301');
  const data = shallowRef<unknown>(undefined);
  const error = shallowRef<unknown>(undefined);
  const loading = shallowRef(false);
  const runs = shallowRef(0);
  // The `refresh()` calls that wait for the next run.
  let pending: (() => void)[] = [];
  // The waiters of the run whose synchronous part is executing, if any.
  let starting: (() => void)[] | undefined;
  // The waiters of the run in progress, if any.
  let running: (() => void)[] | undefined;
  // Whether a change just made the data stale, and whether the last run started after it. A
  // `refresh()` in the code that awaits the change joins that run; the timer ends this.
  let changed = false;
  let joins = false;

  watchEffect(() => {
    void runs.value;
    const waiters = pending;
    pending = [];
    const controller = new AbortController();
    const { signal } = controller;
    const stops: (() => void)[] = [];
    let called = false;
    Object.assign(signal, {
      [CALL](call: ApiCall) {
        called = true;
        if (signal.aborted) return;
        stops.push(
          call.onStale((by) => {
            // A change that this run makes itself would start it again without end.
            if (by === signal) return;
            runs.value++;
            changed = true;
            joins = false;
            setTimeout(() => (changed = joins = false));
          }),
        );
      },
    });
    onWatcherCleanup(() => {
      controller.abort();
      stops.forEach((stop) => stop());
      release(waiters);
    });
    loading.value = true;
    error.value = undefined;
    const settle = (apply: () => void): void => {
      if (!signal.aborted) {
        apply();
        loading.value = false;
        running = undefined;
      }
      release(waiters);
    };
    starting = running = waiters;
    joins = changed;
    // The executor runs now, so `fn` is tracked and a synchronous throw becomes a rejection.
    const run = new Promise<T>((resolve) => resolve(fn(signal))).then(
      (value) =>
        settle(() => {
          if (isApiResult(value)) {
            data.value = value.ok ? value.data : undefined;
            if (!value.ok) error.value = value.error;
            if (__DEV__ && !called) warn(vibeError('VIBE7302'), instance);
          } else data.value = value;
        }),
      (reason: unknown) =>
        settle(() => {
          error.value = reason;
          if (!__DEV__ || !isBug(reason)) return;
          const [text] = String(reason).split('\n');
          const args = { error: text, place: placeOf(reason).trim() };
          warn(vibeError('VIBE7303', args, { cause: reason }), instance);
        }),
    );
    reads.add(run);
    void run.finally(() => reads.delete(run));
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
      const joinsChange = joins;
      changed = joins = false;
      if (!scope.active || (joinsChange && !running)) return Promise.resolve();
      // A watcher does not trigger itself, so a call from inside the run joins it.
      const joined = joinsChange ? running : starting;
      if (!joined) runs.value++;
      return new Promise((resolve) => (joined ?? pending).push(resolve));
    },
  };
}
