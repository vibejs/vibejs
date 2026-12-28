import { isVibeError } from '@usevibejs/errors';
import { describe, expect, it, vi } from 'vitest';
import { effectScope } from '../reactivity/effectScope.ts';
import { ref } from '../reactivity/ref.ts';
import { expectWarning } from '../testing/expect-warning.ts';
import { flushPromises, mountComposable } from '../testing/mount.ts';
import { useAsync } from './async.ts';
import { inject } from './inject.ts';
import { nextTick } from './scheduler.ts';

/** A `fn` for `useAsync()` whose runs are settled by the test, with the signal of each run. */
function deferredRuns<T>(read: () => unknown = () => undefined) {
  interface Run {
    signal: AbortSignal;
    input: unknown;
    resolve(value: T): void;
    reject(reason: unknown): void;
  }
  const runs: Run[] = [];
  const fn = (signal: AbortSignal): Promise<T> => {
    const input = read();
    return new Promise((resolve, reject) => runs.push({ signal, input, resolve, reject }));
  };
  return { runs, fn };
}

const abortError = (): DOMException => new DOMException('The operation was aborted.', 'AbortError');

describe('useAsync', () => {
  it('lands only the latest result when a slow run is superseded by a fast one', async () => {
    const id = ref(1);
    const { runs, fn } = deferredRuns<string>(() => id.value);
    const { result } = mountComposable(() => useAsync(fn));
    id.value = 2;
    await nextTick();
    expect(runs.map((run) => run.input)).toEqual([1, 2]);
    expect(runs[0].signal.aborted).toBe(true);
    runs[1].resolve('fast');
    await flushPromises();
    expect(result.data.value).toBe('fast');
    expect(result.loading.value).toBe(false);
    runs[0].resolve('slow');
    await flushPromises();
    expect(result.data.value).toBe('fast');
    expect(result.loading.value).toBe(false);
  });

  it('reruns for a ref read before the first await, not for one read after it', async () => {
    const before = ref(0);
    const after = ref(0);
    let calls = 0;
    mountComposable(() =>
      useAsync(async () => {
        calls++;
        void before.value;
        await Promise.resolve();
        return after.value;
      }),
    );
    await flushPromises();
    expect(calls).toBe(1);
    after.value++;
    await flushPromises();
    expect(calls).toBe(1);
    before.value++;
    await flushPromises();
    expect(calls).toBe(2);
  });

  it('aborts the run in flight when the host unmounts, and ignores its settlement', async () => {
    const { runs, fn } = deferredRuns<string>();
    const host = mountComposable(() => useAsync(fn));
    host.unmount();
    expect(runs[0].signal.aborted).toBe(true);
    runs[0].resolve('late');
    await flushPromises();
    expect(host.result.data.value).toBeUndefined();
    expect(host.result.loading.value).toBe(true);
  });

  it('aborts the run in flight when its effect scope stops', async () => {
    const { runs, fn } = deferredRuns<string>();
    const scope = effectScope();
    const state = scope.run(() => useAsync(fn))!;
    scope.stop();
    expect(runs[0].signal.aborted).toBe(true);
    runs[0].reject(new Error('late'));
    await flushPromises();
    expect(state.data.value).toBeUndefined();
    expect(state.error.value).toBeUndefined();
    expect(state.loading.value).toBe(true);
  });

  it('leaves error undefined when an aborted run rejects with an AbortError', async () => {
    const id = ref(1);
    const { runs, fn } = deferredRuns<string>(() => id.value);
    const { result } = mountComposable(() => useAsync(fn));
    id.value = 2;
    await nextTick();
    runs[0].reject(abortError());
    await flushPromises();
    expect(result.error.value).toBeUndefined();
    expect(result.loading.value).toBe(true);
  });

  it('tracks loading, clears error on start and keeps data across runs and failures', async () => {
    const { runs, fn } = deferredRuns<string>();
    const { result } = mountComposable(() => useAsync(fn));
    expect(result.loading.value).toBe(true);
    expect(result.data.value).toBeUndefined();
    runs[0].resolve('first');
    await flushPromises();
    expect(result.loading.value).toBe(false);
    expect(result.data.value).toBe('first');

    const failure = new Error('boom');
    void result.refresh();
    await nextTick();
    expect(result.loading.value).toBe(true);
    expect(result.data.value).toBe('first');
    runs[1].reject(failure);
    await flushPromises();
    expect(result.error.value).toBe(failure);
    expect(result.data.value).toBe('first');
    expect(result.loading.value).toBe(false);

    void result.refresh();
    await nextTick();
    expect(result.error.value).toBeUndefined();
    expect(result.loading.value).toBe(true);
  });

  it('opens the result of the typed client into data and error', async () => {
    type Result =
      | { ok: true; data: string | undefined; response: Response }
      | { ok: false; error: { code: string }; response: Response | undefined };
    // These results come from no call of the client, so none of them got the signal.
    expectWarning('VIBE7302');
    const { runs, fn } = deferredRuns<Result>();
    const { result } = mountComposable(() => useAsync(fn));
    runs[0].resolve({ ok: true, data: 'one', response: new Response() });
    await flushPromises();
    expect([result.data.value, result.error.value]).toEqual(['one', undefined]);

    void result.refresh();
    await nextTick();
    runs[1].resolve({ ok: false, error: { code: 'NETWORK_ERROR' }, response: undefined });
    await flushPromises();
    expect([result.data.value, result.error.value]).toEqual([undefined, { code: 'NETWORK_ERROR' }]);
    expect(result.loading.value).toBe(false);

    void result.refresh();
    await nextTick();
    runs[2].resolve({ ok: true, data: undefined, response: new Response() });
    await flushPromises();
    expect([result.data.value, result.error.value]).toEqual([undefined, undefined]);
  });

  it.each([
    null,
    'text',
    [1],
    { ok: true, data: 1 },
    { ok: false, error: 'x' },
    { ok: true, response: 1 },
    { ok: false, data: 1, response: 1 },
    new Response(),
  ])('keeps a value that only resembles an API result: %o', async (value) => {
    const { result } = mountComposable(() => useAsync<unknown>(() => Promise.resolve(value)));
    await flushPromises();
    expect(result.data.value).toBe(value);
    expect(result.error.value).toBeUndefined();
  });

  it('holds a synchronous throw of fn in error', async () => {
    const failure = new Error('sync');
    const { result } = mountComposable(() =>
      useAsync((): Promise<string> => {
        throw failure;
      }),
    );
    await flushPromises();
    expect(result.error.value).toBe(failure);
    expect(result.loading.value).toBe(false);
  });

  it.each([
    ['a sync TypeError', () => String(Reflect.get({}, 'page').trim())],
    ['an async RangeError', async () => 'a'.repeat(-1)],
    ['a vibe.js error', async () => inject('missing')],
  ])('warns with VIBE7303 for a bug in fn and shows it in error: %s', async (_, bug) => {
    expectWarning('VIBE7303');
    const warnings: string[] = [];
    const { result } = mountComposable(() => useAsync(async () => bug()), {
      plugins: [(app) => (app.config.warnHandler = (msg) => warnings.push(msg))],
    });
    await flushPromises();
    expect(result.error.value).toBeInstanceOf(Error);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(String(result.error.value).split('\n')[0]);
    expect(warnings[0]).toMatch(/\.ts:\d+:\d+/);
  });

  it('warns without a place for a bug that has no stack, and not in production', async () => {
    expectWarning('VIBE7303');
    const bug = Object.assign(new TypeError('x is not a function'), { stack: undefined });
    mountComposable(() => useAsync(() => Promise.reject(bug)));
    await flushPromises();
    vi.stubGlobal('__DEV__', false);
    const { result } = mountComposable(() => useAsync(() => Promise.reject(bug)));
    await flushPromises();
    expect(result.error.value).toBe(bug);
  });

  it.each([new TypeError('Failed to fetch'), new Error('HTTP 500'), 'text'])(
    'does not warn for a failure: %s',
    async (failure) => {
      const { result } = mountComposable(() => useAsync(() => Promise.reject(failure)));
      await flushPromises();
      expect(result.error.value).toBe(failure);
    },
  );

  it('refresh() reruns fn and resolves once that run settles, even when it fails', async () => {
    const { runs, fn } = deferredRuns<string>();
    const { result } = mountComposable(() => useAsync(fn));
    runs[0].resolve('first');
    let refreshed = false;
    const done = result.refresh().then(() => (refreshed = true));
    await flushPromises();
    expect(runs).toHaveLength(2);
    expect(refreshed).toBe(false);
    runs[1].reject(new Error('boom'));
    await done;
    expect(refreshed).toBe(true);
  });

  it('refresh() resolves after a successful run has updated data', async () => {
    const { runs, fn } = deferredRuns<string>();
    const { result } = mountComposable(() => useAsync(fn));
    runs[0].resolve('first');
    const done = result.refresh();
    await nextTick();
    runs[1].resolve('second');
    await done;
    expect(result.data.value).toBe('second');
  });

  it('refresh() resolves when its run is superseded or the owner stops', async () => {
    const { runs, fn } = deferredRuns<string>();
    const host = mountComposable(() => useAsync(fn));
    const superseded = host.result.refresh();
    await nextTick();
    const next = host.result.refresh();
    await nextTick();
    await superseded;
    expect(runs[1].signal.aborted).toBe(true);
    const queued = host.result.refresh();
    host.unmount();
    await Promise.all([next, queued, host.result.refresh()]);
    expect(runs).toHaveLength(3);
  });

  it('refresh() called from fn before its first await joins that run and resolves', async () => {
    let calls = 0;
    let inner: Promise<void> | undefined;
    const { result } = mountComposable(() =>
      useAsync(async () => {
        calls++;
        if (calls === 2) inner = result.refresh();
        await Promise.resolve();
        return calls;
      }),
    );
    await flushPromises();
    await result.refresh();
    await inner;
    expect(calls).toBe(2);
    expect(result.data.value).toBe(2);
  });

  it('throws VIBE7301 with no owner scope', () => {
    let error: unknown;
    try {
      useAsync(() => Promise.resolve(1));
    } catch (thrown) {
      error = thrown;
    }
    expect(isVibeError(error, 'VIBE7301')).toBe(true);
  });
});

describe('useAsync and stale API calls', () => {
  type OnStale = (signal: AbortSignal | undefined) => void;

  /** A read of the typed client, with its interface to `useAsync()`: see `callFn` in the contract package. */
  function apiRead() {
    const listeners = new Set<OnStale>();
    let calls = 0;
    const read = Object.assign(
      (signal?: AbortSignal) => {
        const hook: unknown = signal && Reflect.get(signal, Symbol.for('vibejs.call'));
        if (typeof hook === 'function') hook(read);
        return Promise.resolve({ ok: true as const, data: ++calls, response: undefined });
      },
      {
        onStale(listener: OnStale) {
          listeners.add(listener);
          return () => void listeners.delete(listener);
        },
      },
    );
    return {
      read,
      listeners,
      calls: () => calls,
      /** What a successful change sent with `signal` does. */
      change: (signal?: AbortSignal) => [...listeners].forEach((listener) => listener(signal)),
    };
  }

  it('runs again once after several changes, and again after the next one', async () => {
    const { read, calls, change, listeners } = apiRead();
    const { result } = mountComposable(() => useAsync((signal) => read(signal)));
    await flushPromises();
    expect(result.data.value).toBe(1);
    change();
    change();
    await flushPromises();
    expect(result.data.value).toBe(2);
    change();
    await flushPromises();
    expect(result.data.value).toBe(3);
    expect(calls()).toBe(3);
    expect(listeners.size).toBe(1);
  });

  it('aborts and repeats a run in flight that a change makes stale', async () => {
    const { read, change } = apiRead();
    const signals: AbortSignal[] = [];
    const { runs, fn } = deferredRuns<string>();
    const { result } = mountComposable(() =>
      useAsync((signal) => {
        void read(signal);
        signals.push(signal);
        return fn(signal);
      }),
    );
    change();
    await flushPromises();
    expect(runs).toHaveLength(2);
    expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
    runs[0].resolve('old');
    runs[1].resolve('new');
    await flushPromises();
    expect(result.data.value).toBe('new');
  });

  it.each([
    ['before the run starts', 0, 'fast'],
    ['while it is in progress', 3, 'slow'],
    ['when it is over', 20, 'fast'],
  ])('loads once when a refresh() follows the change %s', async (_, ticks, speed) => {
    const { read, calls, change } = apiRead();
    const { result } = mountComposable(() =>
      useAsync(async (signal) => {
        const value = await read(signal);
        if (speed === 'slow') await flushPromises();
        return value;
      }),
    );
    await flushPromises();
    await flushPromises();
    change();
    for (let i = 0; i < ticks; i++) await Promise.resolve();
    await result.refresh();
    expect(result.data.value).toBe(2);
    await flushPromises();
    expect(calls()).toBe(2);
    // Later it is a request of its own again.
    await result.refresh();
    expect(calls()).toBe(3);
  });

  it('waits for the run of the last change when refresh() follows two of them', async () => {
    const { read, calls, change } = apiRead();
    const { result } = mountComposable(() => useAsync((signal) => read(signal)));
    await flushPromises();
    change();
    await nextTick();
    change();
    await result.refresh();
    expect(result.data.value).toBe(3);
    expect(calls()).toBe(3);
  });

  it('does not run again after the owner stops, also with a change just before', async () => {
    const { read, calls, change, listeners } = apiRead();
    const mounted = mountComposable(() =>
      useAsync(async (signal) => {
        await read(signal);
        await flushPromises();
        return read(signal);
      }),
    );
    change();
    mounted.unmount();
    expect(listeners.size).toBe(0);
    await flushPromises();
    await flushPromises();
    // Only the first run made calls. The aborted run made its second call, which must not listen.
    expect(calls()).toBe(2);
    expect(listeners.size).toBe(0);
  });

  it('does not run again for a change that the run itself makes', async () => {
    const { read, calls, change } = apiRead();
    mountComposable(() =>
      useAsync(async (signal) => {
        const result = await read(signal);
        change(signal);
        return result;
      }),
    );
    await flushPromises();
    await flushPromises();
    expect(calls()).toBe(1);
  });

  it.each([true, false])(
    'warns with VIBE7302 only in dev builds when the call has no signal (dev: %s)',
    async (dev) => {
      vi.stubGlobal('__DEV__', dev);
      // Without this line a warning fails the test.
      if (dev) expectWarning('VIBE7302');
      const { read } = apiRead();
      const { result } = mountComposable(() => useAsync(() => read()));
      await flushPromises();
      expect(result.data.value).toBe(1);
    },
  );
});
