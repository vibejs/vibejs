import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { copyApp, edit, lineColumn, vibejs } from './app.ts';

const root = copyApp();

it('passes vibejs check with no diagnostics and 100% coverage per file', () => {
  const r = vibejs(root, 'check', '--json');
  const result = JSON.parse(r.stdout);
  expect(result).toMatchObject({
    ok: true,
    diagnostics: [],
    steps: {
      types: { status: 'passed' },
      rules: { status: 'passed', exceptions: 0 },
      app: { status: 'passed', exceptions: 0 },
      lint: { status: 'passed' },
      format: { status: 'passed' },
      tests: { status: 'passed', failed: 0 },
      coverage: { status: 'passed', filesBelow100: 0 },
    },
  });
  expect(result.steps.tests.passed).toBeGreaterThan(0);
  expect(r.status).toBe(0);
  // The .vibe files are measured, not dropped from the report.
  const report = JSON.parse(
    readFileSync(join(root, '.vibejs/check/coverage/coverage-final.json'), 'utf8'),
  );
  for (const file of ['App.vibe', 'pages/TodoPage.vibe', 'pages/TodosPage.vibe']) {
    // A missing entry throws here.
    expect(Object.keys(report[join(root, 'ui/src', file)].statementMap)).not.toHaveLength(0);
  }
}, 300_000);

it('reports a type error seeded in the App.vibe template at its line and column', () => {
  edit(root, 'ui/src/App.vibe', '<RouterLink to="/">', '<RouterLink :to="1">');
  const source = readFileSync(join(root, 'ui/src/App.vibe'), 'utf8');
  const r = vibejs(root, 'check', '--only', 'types', '--json');
  expect(JSON.parse(r.stdout).diagnostics).toEqual([
    expect.objectContaining({
      source: 'tsc',
      code: 'TS2322',
      file: 'ui/src/App.vibe',
      // The error is on the bound attribute's name.
      loc: `ui/src/App.vibe:${lineColumn(source, 'to="1"')}`,
    }),
  ]);
  expect(r.status).toBe(1);
}, 120_000);

it('lints a prop with its type, and compiles a .vibe file that no test loads', () => {
  writeFileSync(
    join(root, 'ui/src/Label.vibe'),
    `<script setup lang="ts">
const { todo } = defineProps<{ todo: { title: string } }>();
const label = \`Todo \${todo}\`;
const right = \`Todo \${todo.title}\`;
</script>

<template>
  <p>{{ label }} {{ right }}</p>
  <p>{{ }}</p>
</template>
`,
  );
  const r = vibejs(root, 'check', '--only', 'types,lint', '--json');
  const diagnostics: { code: string; loc: string }[] = JSON.parse(r.stdout).diagnostics;
  // The type error of the test before is in another file.
  const here = diagnostics.filter((d) => d.loc.startsWith('ui/src/Label'));
  expect(here.map((d) => [d.code, d.loc])).toEqual([
    ['VIBE1201', 'ui/src/Label.vibe:9:9'],
    ['typescript(no-base-to-string)', 'ui/src/Label.vibe:3:23'],
    ['typescript(restrict-template-expressions)', 'ui/src/Label.vibe:3:23'],
  ]);
}, 120_000);
