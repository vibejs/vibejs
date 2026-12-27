// Warnings of the runtime fail the test in which they appear.
import type { ErrorCode, VibeError } from '@usevibejs/errors';
import { TestRunner } from 'vitest';
import { vibeError } from '../errors.gen.ts';
import { setReporter } from '../warn.ts';

type Test = NonNullable<ReturnType<typeof TestRunner.getCurrentTest>>;

interface Warnings {
  received: VibeError[];
  expected: Set<ErrorCode>;
}

const tests = new WeakMap<Test, Warnings>();

/**
 * The warnings of `test`, which are checked when it finishes. Vitest runs the hook that was
 * registered first last, so `mount()` calls this before it registers its unmount.
 */
export function watchWarnings(test: Test): Warnings {
  let warnings = tests.get(test);
  if (!warnings) {
    warnings = { received: [], expected: new Set() };
    const { received, expected } = warnings;
    // Throws once the hooks of the finished test run.
    test.context.onTestFinished(() => {
      tests.delete(test);
      const unexpected = received.filter((error) => !expected.has(error.code));
      if (unexpected.length) {
        unexpected[0].message = [...new Set(unexpected.map((e) => e.message))].join('\n\n');
        throw unexpected[0];
      }
      for (const code of expected) {
        if (!received.some((e) => e.code === code)) throw vibeError('VIBE7209', { code });
      }
    });
    tests.set(test, warnings);
  }
  return warnings;
}

setReporter((error, trace) => {
  const [title, ...lines] = error.message.split('\n');
  const cause = error.cause instanceof Error ? ` ${error.cause.message}` : '';
  error.message = [title + cause, ...lines, ...(trace ? [trace] : [])].join('\n');
  const test = TestRunner.getCurrentTest();
  try {
    if (test) {
      watchWarnings(test).received.push(error);
      return;
    }
  } catch {
    // The hooks of the finished test already run, so its warnings were checked.
  }
  // There is no test to fail, so the run fails: Vitest reports the rejection.
  void Promise.reject(error);
});

/**
 * Says that the running test causes the warning `code`, which would fail the test otherwise. The
 * test fails when the warning does not appear. It covers each warning with this code in the test.
 */
export function expectWarning(code: ErrorCode): void {
  const test = TestRunner.getCurrentTest();
  if (!test) throw vibeError('VIBE7210', { code });
  watchWarnings(test).expected.add(code);
}
