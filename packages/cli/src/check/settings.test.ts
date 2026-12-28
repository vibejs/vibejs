import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { LINT_CONFIG } from '../../test/app.ts';
import type { CheckDiagnostic } from '../output.ts';
import {
  COMPILER_OPTIONS,
  compilerSettings,
  LINT_RULES,
  lintSettings,
  testSettings,
} from './settings.ts';

const TEMPLATE = new URL('../../../create-vibejs/templates/fullstack/', import.meta.url);
const template = (file: string) => readFileSync(new URL(file, TEMPLATE), 'utf8');

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'vibejs-settings-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const short = (ds: CheckDiagnostic[]) => ds.map((d) => [d.code, d.severity, d.loc, d.message]);
const lint = (config: object) => lintSettings(root, JSON.stringify(config));

it('has the settings of a new app', () => {
  expect(JSON.parse(template('.oxlintrc.json')).rules).toEqual(LINT_RULES);
  expect(JSON.parse(template('tsconfig.base.json')).compilerOptions).toMatchObject(
    Object.fromEntries(COMPILER_OPTIONS.map((name) => [name, true])),
  );
  const tests = template('vitest.config.ts');
  expect(tests).toContain('expect: { requireAssertions: true },\n    restoreMocks: true,');
});

it('names the lint rules that the app does not have, with the code to add', () => {
  const all = JSON.parse(LINT_CONFIG);
  expect(lint(all)).toEqual([]);
  // `off` is a decision, and so is a rule with other options.
  expect(lint({ ...all, rules: { ...all.rules, 'no-empty': 'allow', eqeqeq: 'deny' } })).toEqual(
    [],
  );
  const { eqeqeq: _, 'promise/no-multiple-resolved': __, ...rules } = all.rules;
  const found = lint({ ...all, rules });
  expect(short(found)).toEqual([
    [
      'VIBE8713',
      'warning',
      '.oxlintrc.json:1:1',
      expect.stringContaining('does not have `eslint/eqeqeq`, `promise/no-multiple-resolved`.'),
    ],
  ]);
  expect(found[0].fixes![0]).toBe(
    'In `.oxlintrc.json`, add `"eslint/eqeqeq": ["error","always",{"null":"ignore"}], "promise/no-multiple-resolved": "error"` to `rules`, with "promise" in `plugins`.',
  );
});

it('tells the parameters of `no-unused-vars` from the rule of a category', () => {
  const all = JSON.parse(LINT_CONFIG);
  const withUnused = (value: unknown) => ({
    ...all,
    rules: { ...all.rules, 'no-unused-vars': value },
  });
  expect(lint(withUnused('deny'))[0].message).toContain('`eslint/no-unused-vars`');
  expect(lint(withUnused('allow'))).toEqual([]);
});

it('names five of many rules, and the types that some of them need', () => {
  const [found] = lint({});
  expect(found.message).toMatch(
    / does not have `typeAware`, (`[^`]+`, ){3}`[^`]+` and \d\d more\./,
  );
  expect(found.fixes![0]).toContain('install `oxlint-tsgolint`');
  // The lint step itself reports a config that oxlint cannot read.
  expect(lintSettings(root, 'Failed to parse')).toEqual([]);
});

it('names the compiler options once for all tsconfig files', () => {
  const file = 'ui/tsconfig.json';
  // `false` is a decision of the app.
  const set = { noFallthroughCasesInSwitch: false };
  expect(compilerSettings(root, [{ file, options: set }])).toEqual([]);
  const found = compilerSettings(root, [
    { file: 'server/tsconfig.json', options: set },
    { file, options: {} },
    { file: 'contracts/tsconfig.json', options: {} },
  ]);
  expect(short(found)).toEqual([
    [
      'VIBE8713',
      'warning',
      'ui/tsconfig.json:1:1',
      expect.stringContaining('`noFallthroughCasesInSwitch`.'),
    ],
  ]);
});

it('names the options of Vitest that no config file mentions', () => {
  const on = { exclude: [], requireAssertions: true, restoreMocks: true };
  expect(testSettings(root, [on])).toEqual([]);
  expect(testSettings(root, [on, { ...on, restoreMocks: false }])[0]).toMatchObject({
    file: 'vitest.config.ts',
    message: expect.stringContaining('`restoreMocks`.'),
  });
  writeFileSync(join(root, 'vite.config.js'), '');
  writeFileSync(join(root, 'vitest.config.js'), 'test: { restoreMocks: false }');
  const off = { exclude: [], requireAssertions: false, restoreMocks: false };
  const [found] = testSettings(root, [off]);
  expect(found.file).toBe('vitest.config.js');
  expect(found.fixes![0]).toContain('add `expect: { requireAssertions: true }` to `test`');
});
