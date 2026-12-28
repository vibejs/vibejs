import { globSync, readFileSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import { vibeError } from '../errors.gen.ts';
import type { CheckDiagnostic } from '../output.ts';
import { applyExceptions, diagnose } from '../rules/engine.ts';
import type { NotRun } from './parse.ts';
import type { TestSettings } from './settings.ts';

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
        const what = `The test "${name}" ${isTodo ? 'has no code yet' : 'is skipped'}`;
        const fix = isTodo
          ? 'write the test that `todo` announces'
          : 'remove `skip` and fix the test';
        return { start, end: start, error: vibeError('VIBE8305', { what, fix }) };
      });
    return applyExceptions(text, findings, (code) => code === 'VIBE8305')
      .findings.filter(({ error }) => error.code !== 'VIBE8791')
      .map((finding) => diagnose(file, text, finding));
  });
}

const OUTSIDE = ['**/node_modules/**', '**/dist/**', '**/.*/**'];

/**
 * VIBE8305 for each file with tests for Vitest that no project includes. `ran` has the files of the
 * run. A file that `exclude` names is left out on purpose.
 */
export function reportNotIncluded(
  root: string,
  ran: readonly string[],
  projects: readonly TestSettings[],
): CheckDiagnostic[] {
  // Another config can be for the files that this one leaves out.
  const configs = globSync('**/vitest*.{ts,mts,cts,js,mjs,cjs}', { cwd: root, exclude: OUTSIDE });
  if (configs.length > 1 || !projects.length) return [];
  const exclude = projects.flatMap((project) => project.exclude);
  return globSync('**/*.{test,spec}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}', {
    cwd: root,
    exclude: OUTSIDE,
  })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => !ran.includes(file) && !exclude.some((glob) => matchesGlob(file, glob)))
    .toSorted()
    .flatMap((file) => {
      const text = readFileSync(join(root, file), 'utf8');
      // Playwright and `node:test` use the same names.
      if (!/\bfrom\s*['"]vitest['"]/.test(text)) return [];
      const what = `No project of the Vitest config includes the test file \`${file}\``;
      const fix =
        'rename or move the file so that an `include` of `vitest.config.ts` matches it, or add its path there; when another command runs it, add it to `exclude`';
      const error = vibeError('VIBE8305', { what, fix });
      return [diagnose(file, text, { start: 0, end: 0, error })];
    });
}
