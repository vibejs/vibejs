import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TestCase, TestModule, Vitest } from 'vitest/node';
import FailureReporter, { PROJECTS } from './reporter.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

const reporter = new FailureReporter();

/** The stack of a test's error after the reporter. */
function stackOf(message: string, diff?: string) {
  const errors = [{ message, diff, stack: `Error: ${message}\n    at x:1:1` }];
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only result() is read
  reporter.onTestCaseResult({ result: () => ({ errors }) } as unknown as TestCase);
  return errors[0].stack.replace(`Error: ${message}\n    at x:1:1`, '');
}

describe('FailureReporter', () => {
  it('writes the settings of the projects for the check', () => {
    const root = mkdtempSync(join(tmpdir(), 'vibejs-reporter-'));
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const configs = [
      { exclude: ['e2e/**'], expect: { requireAssertions: true }, restoreMocks: true },
      { exclude: [], expect: {}, restoreMocks: false },
    ];
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the configs are read
    const vitest = { projects: configs.map((config) => ({ config })) } as unknown as Vitest;
    reporter.onInit(vitest);
    const written = readFileSync(join(root, PROJECTS), 'utf8');
    rmSync(root, { recursive: true });
    expect(JSON.parse(written)).toEqual([
      { exclude: ['e2e/**'], requireAssertions: true, restoreMocks: true },
      { exclude: [], requireAssertions: false, restoreMocks: false },
    ]);
  });

  it('adds the difference to a message that does not show both values in full', () => {
    const cut = 'expected { a: 1, …(2) } to deeply equal { a: 1, …(2) }';
    expect(stackOf(cut, '- Expected\n+ Received\n\n  {\n-   "b": 1,\n+   "b": 2,\n  }')).toBe(
      '\n- Expected\n+ Received\n  {\n-   "b": 1,\n+   "b": 2,\n  }',
    );
    const long = [
      '\u001b[32m- Expected\u001b[39m',
      ...Array.from({ length: 10 }, (_, i) => `  ${i}`),
      '+ 1',
    ];
    expect(stackOf('Snapshot `a 1` mismatched', long.join('\n'))).toBe('\n- Expected\n+ 1');
  });

  it('leaves a message with both values, and an error without a difference', () => {
    expect(stackOf('expected 1 to be 2 // Object.is equality', '- 2\n+ 1')).toBe('');
    expect(stackOf('boom')).toBe('');
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only result() is read
    const passed = { result: () => ({ errors: undefined }) } as unknown as TestCase;
    expect(() => reporter.onTestCaseResult(passed)).not.toThrow();
  });

  it('makes the stack of a failed file its message', () => {
    const errors = [{ message: 'boom', stack: 'Error: boom\n    at a:1:1' }, { message: 'text' }];
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only errors() is read
    reporter.onTestModuleEnd({ errors: () => errors } as unknown as TestModule);
    expect(errors.map((e) => e.message)).toEqual(['Error: boom\n    at a:1:1', 'text']);
  });
});
