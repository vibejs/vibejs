import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { Reporter, TestCase, TestModule, Vitest } from 'vitest/node';
import type { TestSettings } from './settings.ts';

/** Relative to the project, where `vibejs check` starts Vitest. */
export const PROJECTS = '.vibejs/check/vitest-projects.json';

/** More lines of a difference than this are cut to the changed ones. */
const LINES = 10;

/**
 * A Vitest reporter that `vibejs check` runs before the JSON one, which writes only `stack` for a
 * test and only `message` for a file. It adds the difference to the first and the stack to the
 * second. The settings of the projects are for VIBE8713 and VIBE8305.
 */
// oxlint-disable-next-line import/no-default-export -- Vitest loads a reporter by its default export
export default class FailureReporter implements Reporter {
  onInit({ projects }: Vitest): void {
    const settings = projects.map(({ config }): TestSettings => ({
      exclude: config.exclude,
      requireAssertions: config.expect.requireAssertions === true,
      restoreMocks: config.restoreMocks,
    }));
    const file = join(process.cwd(), PROJECTS);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(settings));
  }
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
