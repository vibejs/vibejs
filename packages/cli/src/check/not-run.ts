import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vibeError } from '../errors.gen.ts';
import type { CheckDiagnostic } from '../output.ts';
import { applyExceptions, diagnose } from '../rules/engine.ts';
import type { NotRun } from './parse.ts';

/**
 * VIBE8305 for each test that did not run: `skip`, `skipIf()`, `todo` and `ctx.skip()`. A comment
 * `// vibe-allow VIBE8305: reason` before it is an exception. The comment can stay when the test
 * runs, because `skipIf()` depends on the machine.
 */
export function reportNotRun(root: string, tests: readonly NotRun[]): CheckDiagnostic[] {
  return [...new Set(tests.map(({ file }) => file))].flatMap((file) => {
    const text = readFileSync(join(root, file), 'utf8');
    const lines = text.split('\n');
    const findings = tests
      .filter((test) => test.file === file)
      .map(({ name, isTodo, location }) => {
        const { line, column } = location ?? { line: 1, column: 1 };
        const start =
          lines.slice(0, line - 1).join('\n').length + Math.min(line - 1, 1) + column - 1;
        const how = isTodo ? 'has no code yet' : 'is skipped';
        return { start, end: start, error: vibeError('VIBE8305', { name, how }) };
      });
    return applyExceptions(text, findings, (code) => code === 'VIBE8305')
      .findings.filter(({ error }) => error.code !== 'VIBE8791')
      .map((finding) => diagnose(file, text, finding));
  });
}
