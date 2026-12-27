import { stripVTControlCharacters } from 'node:util';
import type { Reporter, TestCase, TestModule } from 'vitest/node';

/** More lines of a difference than this are cut to the changed ones. */
const LINES = 10;

/**
 * A Vitest reporter that `vibejs check` runs before the JSON one, which writes only `stack` for a
 * test and only `message` for a file. It adds the difference to the first and the stack to the
 * second.
 */
// oxlint-disable-next-line import/no-default-export -- Vitest loads a reporter by its default export
export default class FailureReporter implements Reporter {
  onTestCaseResult(test: TestCase): void {
    for (const error of test.result().errors ?? []) {
      // Vitest cuts long values in the message with `…`.
      if (!error.diff || /\bexpected [^…]+$/.test(error.message)) continue;
      const diff = stripVTControlCharacters(error.diff);
      const lines = diff.split('\n').filter((line) => line.trim());
      const shown = lines.length > LINES ? lines.filter((line) => /^[-+]/.test(line)) : lines;
      error.stack = [error.stack, ...shown].join('\n');
    }
  }
  onTestModuleEnd(module: TestModule): void {
    for (const error of module.errors()) error.message = error.stack ?? error.message;
  }
}
