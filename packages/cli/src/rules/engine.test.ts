import { beforeAll, expect, it } from 'vitest';
import { runOn, type RuleRun } from '../../test/rules.ts';

const files = {
  'src/api.ts': `import { createClient, defineContract, get } from '@usevibejs/contract';
import * as z from 'zod';
const todos = defineContract('/todos', { list: get('/', { access: 'public', response: z.string() }) });
export const api = createClient({ todos }, { baseUrl: '/api' });
`,
  'src/allowed.ts': `import { api } from './api.ts';
export function load() {
  // vibe-allow VIBE8701: warms the cache, a failure changes nothing
  void api.todos.list();
  // vibe-allow VIBE8701
  void api.todos.list();
  // vibe-allow
  // vibe-allow VIBE8701: nothing to suppress
  return api.todos.list();
}
`,
  'src/crlf.ts': [
    `import { api } from './api.ts';`,
    `// vibe-allow VIBE8701: a Windows line`,
    `void api.todos.list();`,
    `// vibe-allow VIBE8702: another rule`,
    `void api.todos.list();`,
    ``,
  ].join('\r\n'),
  'src/Template.vibe': `<script setup lang="ts">
import { api } from './api.ts';
</script>

<template>
  <!-- vibe-allow VIBE8701: the button only warms the cache -->
  <button
    title="a > b"
    @click="api.todos.list()"
  >
    <i @focus="api.todos.list()">x</i>
  </button>
</template>
`,
  'src/app-step.ts': '// vibe-allow VIBE8505: read by the app step\nexport {};\n',
  'src/skipped.test.ts': `import { api } from './api.ts';
void api.todos.list();
`,
  'src/skipped.test-d.ts': `import { api } from './api.ts';
void api.todos.list();
`,
};

const project = (config: object) =>
  JSON.stringify({ extends: '../tsconfig.options.json', ...config });

let run: RuleRun;
beforeAll(async () => {
  run = await runOn(files);
}, 60_000);

const at = (file: string) =>
  run.diagnostics.filter((d) => d.file === file).map((d) => [d.code, d.loc.slice(file.length + 1)]);

it('suppresses the errors of the next line, and only with a reason', () => {
  expect(at('src/allowed.ts')).toEqual([
    ['VIBE8701', '6:8'],
    ['VIBE8790', '5:3'],
    ['VIBE8790', '7:3'],
    ['VIBE8791', '8:3'],
  ]);
  expect(run.exceptions).toBe(3);
});

it('reads exceptions in files with CRLF lines', () => {
  expect(at('src/crlf.ts')).toEqual([
    ['VIBE8701', '5:6'],
    ['VIBE8791', '4:1'],
  ]);
});

it('covers the start tag after an HTML comment, not its children', () => {
  expect(at('src/Template.vibe')).toEqual([['VIBE8701', '11:16']]);
});

it('leaves the exceptions of the app step to it', () => {
  expect(at('src/app-step.ts')).toEqual([]);
});

it('does not check test files', () => {
  expect(at('src/skipped.test.ts')).toEqual([]);
  expect(at('src/skipped.test-d.ts')).toEqual([]);
});

it('gives the range, the message, the docs and the fixes of an error', () => {
  expect(run.diagnostics.find((d) => d.file === 'src/Template.vibe')).toEqual({
    source: 'vibejs',
    code: 'VIBE8701',
    severity: 'error',
    file: 'src/Template.vibe',
    loc: 'src/Template.vibe:11:16',
    range: { start: { line: 10, character: 15 }, end: { line: 10, character: 31 } },
    message: 'The result of `api.todos.list()` is never read, so a failed request goes unnoticed.',
    docs: 'https://vibejs.org/v0/errors/VIBE8701',
    fixes: expect.arrayContaining([expect.stringContaining('await api.todos.list()')]),
  });
});

it(
  'follows the references of tsconfig.json and reads each file once',
  { timeout: 60_000 },
  async () => {
    const { diagnostics } = await runOn({
      ...files,
      'src/tsconfig.json': project({ include: ['.'], references: [{ path: '..' }] }),
      'src/tsconfig.again.json': project({ files: ['allowed.ts'] }),
      'tsconfig.json': JSON.stringify({
        files: [],
        references: [{ path: 'src' }, { path: 'src/tsconfig.again.json' }],
      }),
    });
    expect(diagnostics.filter((d) => d.file === 'src/allowed.ts')).toHaveLength(4);
  },
);

it('fails on a tsconfig file that TypeScript cannot read', async () => {
  await expect(runOn({ 'tsconfig.json': '{ "include": ' })).rejects.toThrow('tsconfig.json: ');
});
