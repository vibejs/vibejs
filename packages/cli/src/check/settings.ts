import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vibeError } from '../errors.gen.ts';
import type { CheckDiagnostic } from '../output.ts';
import { diagnose } from '../rules/engine.ts';

/** The lint rules of a new app. A test keeps them equal to the template of `create-vibejs`. */
export const LINT_RULES: Record<string, unknown> = {
  'eslint/array-callback-return': 'error',
  'eslint/eqeqeq': ['error', 'always', { null: 'ignore' }],
  'eslint/no-empty': 'error',
  'eslint/no-prototype-builtins': 'error',
  'eslint/no-self-compare': 'error',
  'eslint/no-template-curly-in-string': 'error',
  'eslint/no-unmodified-loop-condition': 'error',
  'eslint/no-unreachable-loop': 'error',
  'eslint/no-unused-vars': [
    'error',
    { args: 'all', argsIgnorePattern: '^_', ignoreRestSiblings: true },
  ],
  'eslint/prefer-promise-reject-errors': 'error',
  'oxc/misrefactored-assign-op': 'error',
  'promise/no-multiple-resolved': 'error',
  'typescript/ban-ts-comment': 'error',
  'typescript/no-explicit-any': 'error',
  'typescript/no-floating-promises': 'error',
  'typescript/no-misused-promises': ['error', { checksVoidReturn: false }],
  'typescript/only-throw-error': 'error',
  'typescript/prefer-nullish-coalescing': [
    'error',
    { ignorePrimitives: { boolean: true, string: true } },
  ],
  'typescript/return-await': ['error', 'error-handling-correctness-only'],
  'typescript/switch-exhaustiveness-check': 'error',
  'typescript/unbound-method': 'off',
  'typescript/use-unknown-in-catch-callback-variable': 'error',
  'unicorn/no-accessor-recursion': 'error',
  'unicorn/no-array-fill-with-reference-type': 'error',
  'unicorn/require-number-to-fixed-digits-argument': 'error',
  'vitest/expect-expect': ['error', { assertFunctionNames: ['expect', 'expect*'] }],
  'vitest/no-commented-out-tests': 'error',
};

/** The compiler options of a new app that `strict` does not have. */
export const COMPILER_OPTIONS = ['noFallthroughCasesInSwitch'] as const;

export interface TsConfig {
  file: string;
  options: { [name in (typeof COMPILER_OPTIONS)[number]]?: unknown };
}

/** What `check/reporter.ts` writes about the projects of Vitest. */
export interface TestSettings {
  exclude: string[];
  requireAssertions: boolean;
  restoreMocks: boolean;
}

/** The VIBE8713 warning for the settings `names` that `file` does not have. */
function missing(root: string, file: string, names: string[], fix: string): CheckDiagnostic[] {
  if (!names.length) return [];
  const shown = names.slice(0, 5).map((name) => `\`${name}\``);
  const more = names.length > 5 ? ` and ${names.length - 5} more` : '';
  const error = vibeError('VIBE8713', { file, names: `${shown.join(', ')}${more}`, fix });
  const text = existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : '';
  return [{ ...diagnose(file, text, { start: 0, end: 0, error }), severity: 'warning' }];
}

/** Reads the output of `oxlint --print-config`: a rule that the app turns off is in it too. */
export function lintSettings(root: string, printed: string): CheckDiagnostic[] {
  let config: { rules?: Record<string, unknown>; options?: { typeAware?: boolean } | null };
  try {
    config = JSON.parse(printed);
  } catch {
    // The lint step reports a config that oxlint cannot read.
    return [];
  }
  const { rules = {}, options } = config;
  const names = Object.keys(LINT_RULES).filter((name) => {
    const value = rules[name.replace(/^eslint\//, '')];
    // The category `correctness` has this rule too, but without a look at the parameters.
    if (name === 'eslint/no-unused-vars' && typeof value === 'string') return value !== 'allow';
    // A rule that a new app turns off is no loss.
    return value === undefined && LINT_RULES[name] !== 'off';
  });
  const parts = [];
  if (names.length) {
    const lines = names.map((name) => `"${name}": ${JSON.stringify(LINT_RULES[name])}`);
    const plugins = new Set(names.map((name) => name.split('/')[0]).filter((p) => p !== 'eslint'));
    const list = plugins.size
      ? `, with ${[...plugins].map((p) => `"${p}"`).join(', ')} in \`plugins\``
      : '';
    parts.push(`add \`${lines.join(', ')}\` to \`rules\`${list}`);
  }
  // Without it the rules that need types do not run, and nothing says so.
  if (!options?.typeAware) {
    names.unshift('typeAware');
    parts.push('add `"options": { "typeAware": true }`, and install `oxlint-tsgolint`');
  }
  return missing(root, '.oxlintrc.json', names, parts.join('; '));
}

/** Reads the options of the tsconfig files with sources, after their `extends`. One finding: they share a base. */
export function compilerSettings(root: string, configs: readonly TsConfig[]): CheckDiagnostic[] {
  for (const { file, options } of configs) {
    const names = COMPILER_OPTIONS.filter((name) => options[name] === undefined);
    if (!names.length) continue;
    const code = names.map((name) => `"${name}": true`).join(', ');
    const fix = `add \`${code}\` to its \`compilerOptions\`, or to those of the file it extends`;
    return missing(root, file, names, fix);
  }
  return [];
}

const TEST_CODE = {
  requireAssertions: 'expect: { requireAssertions: true }',
  restoreMocks: 'restoreMocks: true',
};

/** Reads what the reporter wrote. `false` in the config file itself is a decision of the app. */
export function testSettings(root: string, projects: readonly TestSettings[]): CheckDiagnostic[] {
  // Vitest reads its own config before that of Vite.
  const file = globSync('{vitest,vite}.config.{ts,mts,cts,js,mjs,cjs}', { cwd: root })
    .toSorted()
    .at(-1);
  const text = file ? readFileSync(join(root, file), 'utf8') : '';
  const names = (['requireAssertions', 'restoreMocks'] as const).filter(
    (name) => !text.includes(name) && projects.some((project) => !project[name]),
  );
  const code = names.map((name) => TEST_CODE[name]).join(', ');
  const fix = `add \`${code}\` to \`test\`, and \`extends: true\` to each entry of \`projects\``;
  return missing(root, file ?? 'vitest.config.ts', names, fix);
}
