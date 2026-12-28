// Upstream: vuejs/core@bf5f0dd877dd3c23ce85c2cbc1dd771567e84c8c packages/runtime-core/src/errorHandling.ts (MIT)
import { vibeError } from '../errors.gen.ts';
import { isFunction } from '../shared.ts';
import { formatTrace, logError } from '../warn.ts';
import { serverRender } from './hydrateState.ts';
import type { ComponentInstance, LifecycleHook } from './instance.ts';

/** Where an error was thrown; the same strings in dev and prod builds. */
export type ErrorInfo =
  | 'setup function'
  | 'render effect'
  | 'watcher getter'
  | 'watcher callback'
  | 'watcher cleanup'
  | 'scheduler flush'
  | 'native event handler'
  | 'component event handler'
  | `${LifecycleHook} hook`
  | 'errorCaptured hook'
  | 'template ref';

/**
 * The one place errors of user code end up. The `onErrorCaptured` hooks of the ancestors of
 * `instance` see it first, nearest first, and one that returns `false` stops it; then the app's
 * `config.errorHandler`; else it is logged as VIBE5102, in dev with the source position `loc` and
 * the component trace. It never rethrows: an error of a hook
 * goes on from the hook's component as `'errorCaptured hook'`, and an error of the app handler is
 * logged as VIBE5102.
 *
 * In a server render only a hook that returns `false` handles an error: the browser then renders
 * the component. Any other error rejects the render, after the app's handler saw it.
 */
export function handleError(
  err: unknown,
  instance: ComponentInstance | null,
  info: ErrorInfo,
  loc?: string,
): void {
  for (let cur = instance?.parent; cur; cur = cur.parent) {
    for (const hook of cur.errorCaptured) {
      const args: [unknown, ComponentInstance | null, string] = [err, instance, info];
      if (callWithErrorHandling(hook, cur, 'errorCaptured hook', args) !== false) continue;
      if (serverRender) instance!.failed = true;
      return;
    }
  }
  const handler = instance?.appContext.config.errorHandler;
  if (serverRender) serverRender.error ??= [err];
  if (!handler) {
    if (serverRender) return;
    const details = __DEV__ ? [loc && `at ${loc}`, formatTrace(instance)] : [];
    logError(vibeError('VIBE5102', { info }, { cause: err }), details.filter(Boolean).join('\n'));
    return;
  }
  try {
    handler(err, instance, info);
  } catch (handlerErr) {
    logError(vibeError('VIBE5102', { info: 'config.errorHandler' }, { cause: handlerErr }));
  }
}

/** Calls `fn`; an error it throws goes to `handleError` and the call returns `undefined`. */
export function callWithErrorHandling<A extends unknown[], R>(
  fn: (...args: A) => R,
  instance: ComponentInstance | null,
  info: ErrorInfo,
  args?: A,
): R | undefined {
  try {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- without args, `fn` takes none
    return fn(...(args ?? ([] as unknown[] as A)));
  } catch (err) {
    handleError(err, instance, info);
    return undefined;
  }
}

/** Like `callWithErrorHandling`; the rejection of a returned promise goes to `handleError` too. */
export function callWithAsyncErrorHandling<A extends unknown[], R>(
  fn: (...args: A) => R,
  instance: ComponentInstance | null,
  info: ErrorInfo,
  args?: A,
): R | undefined {
  const result = callWithErrorHandling(fn, instance, info, args);
  if (result instanceof Promise) {
    result.catch((err: unknown) => {
      handleError(err, instance, info);
    });
  }
  return result;
}

/**
 * Calls a listener, or each one of merged listeners (an array), with `this` as `self`. An error in
 * one does not stop the others. Returns a promise that waits for all of them when one returns a
 * promise.
 * shortcut: `stopImmediatePropagation()` in one does not skip the merged ones after it; patch the
 * event as Vue does when an app needs it.
 */
export function callHandlers(
  handler: unknown,
  instance: ComponentInstance | null,
  info: ErrorInfo,
  args: unknown[],
  self?: unknown,
): Promise<unknown> | undefined {
  const results = [handler]
    .flat(Infinity)
    .filter(isFunction)
    .map((fn) => callWithAsyncErrorHandling(() => Reflect.apply(fn, self, args), instance, info));
  return results.some((r) => r instanceof Promise) ? Promise.allSettled(results) : undefined;
}
