import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { CheckDiagnostic } from '../output.ts';
import { inVibe, readScripts, restoreScripts, writeScripts } from './scripts.ts';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'vibejs-scripts-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const write = (path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const read = (path: string) => readFileSync(join(root, path), 'utf8');

/** A finding of oxlint in line 3. */
const at = (
  code: string,
  message: string,
  file = 'ui/src/App.vibe.script.ts',
): CheckDiagnostic => ({
  source: 'oxlint',
  code,
  severity: 'error',
  file,
  loc: `${file}:3:7`,
  range: { start: { line: 2, character: 6 }, end: { line: 2, character: 7 } },
  message,
});

const APP = `<!-- é -->
<script setup lang="ts" generic="T extends Array<string>">
import TodoItem from './TodoItem.vibe';
const vFocus = 1;
</script>

<template><todo-item v-focus /></template>
`;

it('copies each script with its positions for oxlint, and without the rest for oxfmt', () => {
  write('ui/src/App.vibe', APP);
  write('ui/src/Empty.vibe', '<template><p>a</p></template>\n');
  write('ui/src/Blank.vibe', '<script setup lang="ts">\n</script>\n');
  write('ui/src/Line.vibe', '<script setup lang="ts">const a = 1;</script>\n');
  const scripts = readScripts(root, [
    'ui/src/App.vibe',
    'ui/src/Empty.vibe',
    'ui/src/Blank.vibe',
    'ui/src/Line.vibe',
  ]);
  expect(scripts.map((s) => s.file)).toEqual(['ui/src/App.vibe', 'ui/src/Line.vibe']);
  writeScripts(root, 'out', scripts);
  const lint = read('out/scripts/lint/ui/src/App.vibe.script.ts');
  expect(lint).toHaveLength(APP.indexOf('</script>'));
  expect(lint.indexOf('import')).toBe(APP.indexOf('import'));
  expect(lint.slice(0, APP.indexOf('import')).trim()).toBe('');
  expect(read('out/scripts/format/ui/src/App.vibe.script.ts')).toMatch(
    /^import .*\nconst vFocus = 1;\n$/,
  );
  expect(read('out/scripts/format/ui/src/Line.vibe.script.ts')).toBe('const a = 1;');
});

it('copies the configs, and points a relative path in them to the original', () => {
  write('App.vibe', APP);
  write('ui/App.vibe', APP);
  write('ui/tsconfig.json', '{}');
  write('.oxlintrc.json', '{ "extends": ["./base.json", "x"], "ignorePatterns": ["./a"] }');
  write('ui/.oxfmtrc.jsonc', '{ "semi": false }');
  writeScripts(root, 'out', readScripts(root, ['App.vibe', 'ui/App.vibe']));
  expect(JSON.parse(read('out/scripts/lint/.oxlintrc.json'))).toEqual({
    extends: [join(root, 'base.json'), 'x'],
    ignorePatterns: ['./a'],
  });
  expect(read('out/scripts/format/ui/.oxfmtrc.jsonc')).toBe('{ "semi": false }');
  expect(JSON.parse(read('out/scripts/lint/ui/tsconfig.json'))).toMatchObject({
    extends: join(root, 'ui/tsconfig.json'),
    compilerOptions: { rootDirs: [root, join(root, 'out/scripts/lint')] },
    files: [join(root, 'out/scripts/lint/macros.d.ts')],
  });
  expect(read('out/scripts/lint/macros.d.ts')).toContain(
    '  const defineProps: typeof tooling.defineProps;\n',
  );
});

it('puts a formatted script back and keeps the rest of the file', () => {
  const crlf =
    '<script setup lang="ts">\r\nconst a  = 1;\r\n</script>\r\n<template>a</template>\r\n';
  write('A.vibe', crlf);
  write('B.vibe', APP);
  write('C.vibe', '<script setup lang="ts">const c  = 1</script>');
  const scripts = readScripts(root, ['A.vibe', 'B.vibe', 'C.vibe']);
  writeScripts(root, 'out', scripts);
  write('out/scripts/format/A.vibe.script.ts', 'const a = 1;\r\n');
  write('out/scripts/format/C.vibe.script.ts', 'const c = 1;\n');
  restoreScripts(root, 'out', scripts);
  expect(read('A.vibe')).toBe(crlf.replace('a  =', 'a ='));
  expect(read('B.vibe')).toBe(APP);
  expect(read('C.vibe')).toBe('<script setup lang="ts">\nconst c = 1;\n</script>');
});

it('moves findings to the .vibe file, without those about a variable that the template uses', () => {
  write('ui/src/App.vibe', APP);
  const scripts = readScripts(root, ['ui/src/App.vibe']);
  const kept = inVibe(
    [
      at('eslint(no-unused-vars)', "Identifier 'TodoItem' is imported but never used."),
      at('eslint(no-unused-vars)', "Variable 'vFocus' is declared but never used."),
      at('typescript(consistent-type-imports)', 'Imports are only used as types.'),
      at('eslint(no-unused-vars)', "Variable 'other' is declared but never used."),
      at('eslint(no-debugger)', 'Unexpected.'),
      at('typescript(tsconfig-error)', 'Invalid tsconfig', 'ui/tsconfig.json'),
    ],
    scripts,
  );
  expect(kept.map((d) => [d.file, d.loc, d.code])).toEqual([
    ['ui/src/App.vibe', 'ui/src/App.vibe:3:7', 'eslint(no-unused-vars)'],
    ['ui/src/App.vibe', 'ui/src/App.vibe:3:7', 'eslint(no-debugger)'],
    ['ui/tsconfig.json', 'ui/tsconfig.json:3:7', 'typescript(tsconfig-error)'],
  ]);
});
