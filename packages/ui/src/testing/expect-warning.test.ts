import type { VibeError } from '@usevibejs/errors';
import { afterEach, expect, it, TestRunner, vi } from 'vitest';
import { vibeError } from '../errors.gen.ts';
import { logError, setReporter, warn } from '../warn.ts';
import { expectWarning } from './expect-warning.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Runs `fn` as the body of a test, and returns the message of the error the test ends with. */
function runTest(fn: () => void): string | undefined {
  const finished: (() => void)[] = [];
  const context = { onTestFinished: (hook: () => void) => finished.push(hook) };
  const current = vi.spyOn(TestRunner, 'getCurrentTest');
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the part that is used
  current.mockReturnValue({ context } as unknown as ReturnType<typeof TestRunner.getCurrentTest>);
  try {
    fn();
    for (const hook of finished) hook();
  } catch (error) {
    return error instanceof Error ? error.message : undefined;
  } finally {
    current.mockRestore();
  }
  return undefined;
}

const missing = (key: string) => vibeError('VIBE5206', { key });

/** Runs a test that expects VIBE5206 and also gets the warnings `others`. */
const runExpecting = (...others: VibeError[]) =>
  runTest(() => {
    expectWarning('VIBE5206');
    for (const error of [missing('a'), ...others]) warn(error);
  });

it('fails a test with each different warning', () => {
  const message = runTest(() => {
    warn(missing('a'));
    warn(missing('a'));
    warn(missing('b'));
  });
  expect(message?.match(/\[VIBE5206\].*/g)).toEqual([
    '[VIBE5206] Nothing provides the injection key a.',
    '[VIBE5206] Nothing provides the injection key b.',
  ]);
});

it('passes with an expected warning, and fails with the others', () => {
  expect(runExpecting()).toBeUndefined();
  expect(runExpecting(vibeError('VIBE5005'))).toMatch(/^\[VIBE5005\]/);
});

it('fails when the expected warning does not appear', () => {
  const code = 'VIBE5206';
  expect(runTest(() => expectWarning(code))).toBe(vibeError('VIBE7209', { code }).message);
  vi.spyOn(TestRunner, 'getCurrentTest').mockReturnValue(undefined);
  expect(() => expectWarning(code)).toThrow(vibeError('VIBE7210', { code }).message);
});

it('fails with an unhandled error, its cause and where it was thrown', () => {
  const error = vibeError('VIBE5102', { info: 'watcher callback' }, { cause: new Error('oops') });
  const message = runTest(() => logError(error, 'at <App>'));
  expect(message).toMatch(/^\[VIBE5102\] .* not handled\. oops\n(?:.*\n)+at <App>$/);
});

it('rejects outside of a test and after its hooks ran', () => {
  const reject = vi.spyOn(Promise, 'reject').mockResolvedValue(undefined);
  const current = vi.spyOn(TestRunner, 'getCurrentTest').mockReturnValue(undefined);
  const first = missing('a');
  warn(first);
  expect(reject).toHaveBeenLastCalledWith(first);
  const onTestFinished = vi.fn<() => void>().mockThrow(new Error('called inside a test hook'));
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the part that is used
  current.mockReturnValue({ context: { onTestFinished } } as unknown as ReturnType<
    typeof TestRunner.getCurrentTest
  >);
  const second = missing('b');
  warn(second);
  expect(reject).toHaveBeenLastCalledWith(second);
});

it('calls the handler of the app too, and prints nothing', () => {
  const print = vi.spyOn(console, 'warn');
  const warnHandler = vi.fn<(msg: string) => void>();
  expect(runTest(() => warn(missing('a'), null, { warnHandler }))).toMatch(/^\[VIBE5206\]/);
  expect(warnHandler).toHaveBeenCalledOnce();
  expect(print).not.toHaveBeenCalled();
});

it('prints again without a reporter', () => {
  setReporter(undefined);
  const print = vi.spyOn(console, 'warn').mockImplementation(() => {});
  warn(missing('a'));
  expect(print).toHaveBeenCalledOnce();
});
