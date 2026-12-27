# Async

## VIBE7301: useAsync called with no owner scope

> useAsync() was called with no owner scope, so nothing could abort its runs or stop it.

`useAsync()` belongs to the component or the effect scope that calls it: its runs are aborted and its watcher stops when that owner unmounts or stops. Called outside of one, nothing would ever stop it, so it throws instead.

### Fix

- Call `useAsync()` in a component's `setup`, or in a composable that `setup` calls.
- Outside of a component, call it inside `effectScope().run()` and stop the scope when the data is no longer needed.

## VIBE7302: API call without the signal of useAsync

> useAsync() got the result of an API call that did not get its signal, so a change never loads this data again.

`useAsync()` learns through its `signal` which routes its function calls. It uses this to load the data again after a change that makes one of them stale, and to stop the request when the component unmounts. A call without the signal does neither. The same happens for a signal that is made from it, such as `AbortSignal.any([signal, other])`, and for a function that only looks like the API client, such as a fake in a test. This is a warning in development builds.

### Fix

- Pass the signal to the call, in the options after the input.
- In a test, create the real client with a fake `fetch` instead of a fake client.
