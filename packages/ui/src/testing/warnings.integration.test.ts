import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const VITEST = createRequire(import.meta.url)
  .resolve('vitest/package.json')
  .replace(/package\.json$/, 'vitest.mjs');
const FIXTURE = fileURLToPath(new URL('../../test/fixtures/warnings', import.meta.url));

function run(...args: string[]) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [VITEST, 'run', '--root', FIXTURE, ...args],
    { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', CI: '1' } },
  );
  return { status, stdout, stderr };
}

interface Report {
  testResults: {
    assertionResults: { title: string; status: string; failureMessages: string[] }[];
  }[];
}

it('fails each test with a warning that it does not expect', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibejs-warnings-'));
  const out = join(dir, 'report.json');
  run('--reporter=json', `--outputFile=${out}`, 'warnings.test.ts', 'no-import.test.ts');
  const report: Report = JSON.parse(readFileSync(out, 'utf8'));
  rmSync(dir, { recursive: true });
  const tests = report.testResults.flatMap((file) => file.assertionResults);
  expect(tests).toHaveLength(11);
  for (const { title, status } of tests) {
    expect(`${title} (${status})`).toMatch(/^(?:fails: .* \(failed\)|passes: .* \(passed\))$/);
  }
  const message = (title: string) =>
    tests.find((t) => t.title === `fails: ${title}`)!.failureMessages.join('\n');
  expect(message('a warning in mount')).toContain(
    '[VIBE5206] Nothing provides the injection key theme.',
  );
  expect(message('a warning in mount')).toContain('at <Reader>');
  expect(message('an error that only the console showed')).toContain(
    '[VIBE5102] An error thrown in a setup function was not handled. no data',
  );
  expect(message('an expected warning that does not appear')).toContain('[VIBE7209]');
  expect(message('another warning than the expected one')).toContain('[VIBE5006]');
});

it('fails the run on a warning outside of a test', () => {
  const { status, stdout, stderr } = run('outside.test.ts');
  expect(status).toBe(1);
  expect(stdout).toContain('1 passed');
  expect(stderr).toContain('[VIBE5006]');
});
