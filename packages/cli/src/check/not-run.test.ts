import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { reportNotIncluded } from './not-run.ts';

let root: string;
const write = (path: string, text = "import { it } from 'vitest';\nit('a', () => {});\n") => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'vibejs-not-run-'));
  write('vitest.config.ts', '');
  write('ui/src/Page.test.ts');
  write('ui/src/Page.spec.ts');
  write('ui/tests/page.test.ts');
  // Left out on purpose, and for other tools.
  write('test/dev.integration.test.ts');
  write('e2e/page.spec.ts', "import { test } from '@playwright/test';\n");
  write('node_modules/a/a.test.ts');
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const settings = { requireAssertions: true, restoreMocks: true };
const projects = [
  { ...settings, exclude: ['**/node_modules/**'] },
  { ...settings, exclude: ['**/*.integration.test.ts'] },
];

it('reports a test file that no project includes', () => {
  const found = reportNotIncluded(root, ['ui/src/Page.test.ts'], projects);
  expect(found.map((d) => [d.code, d.severity, d.loc])).toEqual([
    ['VIBE8305', 'error', 'ui/src/Page.spec.ts:1:1'],
    ['VIBE8305', 'error', 'ui/tests/page.test.ts:1:1'],
  ]);
  expect(found[0].message).toBe(
    'No project of the Vitest config includes the test file `ui/src/Page.spec.ts`, so it checks nothing.',
  );
});

it('reports nothing with a second config, or without the settings of the run', () => {
  expect(reportNotIncluded(root, [], [])).toEqual([]);
  write('vitest.e2e.config.ts', '');
  expect(reportNotIncluded(root, [], projects)).toEqual([]);
});
