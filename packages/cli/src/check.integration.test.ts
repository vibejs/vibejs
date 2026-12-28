// The tool contract: the pinned real tools (tsc with the built
// @usevibejs/language-tools mapper, the built compiler, oxlint, oxfmt, vitest with coverage-v8)
// run through the built bin on copies of test/fixtures/broken and clean.
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import { parseCoverage, parseOxfmt, parseOxlint, parseTsc, parseVitest } from './check/parse.ts';
import type { CheckDiagnostic, CheckResult } from './output.ts';

const BIN = fileURLToPath(new URL('../dist/bin.js', import.meta.url));
const MODULES = fileURLToPath(new URL('../node_modules', import.meta.url));
const tool = (name: string) =>
  readFileSync(new URL(`../test/fixtures/tools/${name}`, import.meta.url), 'utf8');

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A temp copy of a fixture project with node_modules linked to the CLI's (a junction on Windows). */
function copy(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), `vibejs-${name}-`));
  dirs.push(dir);
  cpSync(new URL(`../test/fixtures/${name}`, import.meta.url), dir, { recursive: true });
  symlinkSync(MODULES, join(dir, 'node_modules'), 'junction');
  return dir;
}

// The child tools must not see the Vitest worker that runs this test.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !k.startsWith('VITEST')),
);

function check(
  cwd: string,
  ...args: string[]
): { status: number | null; r: CheckResult; missing: CheckDiagnostic[] } {
  const { status, stdout } = spawnSync(process.execPath, [BIN, 'check', '--json', ...args], {
    cwd,
    env,
    encoding: 'utf8',
  });
  const r: CheckResult = JSON.parse(stdout);
  // The fixtures have few settings; a test of its own looks at that.
  const diagnostics = r.diagnostics.filter((d) => d.code !== 'VIBE8713');
  return {
    status,
    r: { ...r, diagnostics },
    missing: r.diagnostics.filter((d) => d.code === 'VIBE8713'),
  };
}

/** Diagnostics without the enrichment (docs, fixes), in a stable order. */
const plain = (ds: CheckDiagnostic[]) =>
  ds
    .map(({ docs: _docs, fixes: _fixes, ...d }) => d)
    .toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

const out = (stdout: string, code: number) => ({ code, stdout, stderr: '' });

it('parses the real output on broken/ to the recorded diagnostics', { timeout: 60_000 }, () => {
  const recorded = [
    ...parseTsc(out(tool('tsc.txt'), 2), '/project')!,
    ...parseOxlint(out(tool('oxlint.json'), 1), '/project')!,
    ...parseOxfmt(out(tool('oxfmt.txt'), 1), '/project')!,
    ...parseVitest(tool('vitest.json'), '/project')!.diagnostics,
    ...parseCoverage(tool('coverage-final.json'), '/project')!.diagnostics,
    {
      source: 'vibejs',
      code: 'VIBE3005',
      severity: 'error',
      file: 'src/Macro.vibe',
      loc: 'src/Macro.vibe:3:1',
      range: { start: { line: 2, character: 0 }, end: { line: 2, character: 11 } },
      message: '`defineProps()` is called more than once.',
    } satisfies CheckDiagnostic,
  ];
  const { status, r } = check(copy('broken'));
  expect(status).toBe(1);
  expect(r.ok).toBe(false);
  expect(plain(r.diagnostics)).toEqual(plain(recorded));
  expect(r.diagnostics.find((d) => d.code === 'TS1241')!.docs).toMatch(/\/server\/handlers$/);
});

it('passes clean/, with its .vibe file, with full coverage', { timeout: 60_000 }, () => {
  const { status, r } = check(copy('clean'));
  expect(r.diagnostics).toEqual([]);
  expect(status).toBe(0);
  expect(r.ok).toBe(true);
  expect(r.steps.coverage).toMatchObject({ status: 'passed', filesBelow100: 0, branches: 100 });
});

it('names the settings of a new app that the project does not have', { timeout: 60_000 }, () => {
  const { status, missing } = check(copy('clean'));
  expect(status).toBe(0);
  expect(missing.map((d) => [d.file, d.severity])).toEqual([
    ['.oxlintrc.json', 'warning'],
    ['tsconfig.json', 'warning'],
    ['vitest.config.ts', 'warning'],
  ]);
});

it('applies the rules inside a .vibe file, with an exception', { timeout: 60_000 }, () => {
  const dir = copy('clean');
  writeFileSync(
    join(dir, 'src/Save.vibe'),
    `<script setup lang="ts">
import { createClient, defineContract, post } from '@usevibejs/contract';

const api = createClient(defineContract('/drafts', { save: post('/', { access: 'public', invalidates: [] }) }), { baseUrl: '/api' });
</script>

<template>
  <button @click="api.save()">Save</button>
  <!-- vibe-allow VIBE8701: only warms the cache -->
  <button @click="api.save()">Warm</button>
</template>
`,
  );
  const { status, r } = check(dir, '--only', 'types,rules');
  expect(r.diagnostics.map((d) => [d.code, d.loc])).toEqual([['VIBE8701', 'src/Save.vibe:8:19']]);
  expect(r.steps.rules).toMatchObject({ status: 'failed', errors: 1, exceptions: 1 });
  expect(status).toBe(1);
});

it('checks the module graph of the server without a tsconfig or a UI', { timeout: 60_000 }, () => {
  const dir = copy('app');
  const file = join(dir, 'server/src/app.module.ts');
  const text = readFileSync(file, 'utf8');
  expect(check(dir, '--only', 'app')).toMatchObject({
    status: 0,
    r: { steps: { app: { status: 'passed', errors: 0 }, types: { status: 'skipped' } } },
  });
  writeFileSync(file, text.replace('  @Handle(health.get)\n', ''));
  const missing = check(dir, '--only', 'app');
  expect(missing.status).toBe(1);
  expect(missing.r.diagnostics.map((d) => [d.code, d.loc])).toEqual([
    ['VIBE9303', 'server/src/app.module.ts:5:7'],
  ]);
  // Output of the app stays out of the JSON, an open handle does not keep the check running, and
  // the stack of a load error leads to the source line.
  const lines = `interface Unused {
  a: string;
}
console.log('loading');
setInterval(() => {}, 1000);
if (!process.env.NO_SUCH_VARIABLE) throw new Error('empty');
`;
  writeFileSync(file, text + lines);
  const failed = check(dir, '--only', 'app');
  const line = (text + lines).split('\n').findIndex((l) => l.startsWith('if (!process')) + 1;
  expect(failed.r.diagnostics.map((d) => [d.code, d.loc])).toEqual([
    ['VIBE8501', `server/src/app.module.ts:${line}:42`],
  ]);
});

it(
  'keeps coverage below 100% a warning with the thresholds opt-in on',
  {
    timeout: 60_000,
  },
  () => {
    const dir = copy('clean');
    const edit = (file: string, from: string, to: string) => {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text).toContain(from);
      writeFileSync(join(dir, file), text.replace(from, to));
    };
    edit('src/app.test.ts', '  expect(sign(-2)).toBe(-1);\n', '');
    edit('vitest.config.ts', '// thresholds', 'thresholds');
    const { status, r } = check(dir);
    expect(status).toBe(0);
    expect(r.ok).toBe(true);
    expect(r.diagnostics.map((d) => [d.code, d.severity, d.file])).toEqual([
      ['VIBE8302', 'warning', 'src/math.ts'],
    ]);
    expect(r.steps.coverage.filesBelow100).toBe(1);
  },
);

it('fails a vitest run with a leaked rejection and no failed test', { timeout: 60_000 }, () => {
  const dir = copy('clean');
  writeFileSync(
    join(dir, 'src/leak.test.ts'),
    "import { it } from 'vitest';\n\nit('leaks', async () => {\n  void Promise.reject(new Error('leaked'));\n  await new Promise((r) => setTimeout(r, 10));\n});\n",
  );
  const { status, r } = check(dir, '--only', 'test');
  expect(status).toBe(1);
  expect(r.ok).toBe(false);
  expect(r.diagnostics.map((d) => [d.source, d.code, d.file])).toEqual([
    ['vitest', 'test-failed', ''],
  ]);
  expect(r.diagnostics[0].message).toContain('leaked');
});

it('shows where a test fails and what it expected', { timeout: 60_000 }, () => {
  const dir = copy('clean');
  writeFileSync(
    join(dir, 'src/name.ts'),
    'export const name = (user: { name: string }) => user.name;\n',
  );
  writeFileSync(
    join(dir, 'src/name.test.ts'),
    `import { expect, it } from 'vitest';
import { name } from './name.ts';

it('compares', () => {
  const user = { id: 1, name: 'a name that is long', tags: ['a', 'b', 'c', 'd'] };
  expect(user).toEqual({ ...user, tags: ['a', 'b', 'c', 'e'] });
});
it('throws', () => {
  name(null as never);
});
`,
  );
  writeFileSync(
    join(dir, 'src/top.test.ts'),
    "import { name } from './name.ts';\n\nname(null as never);\n",
  );
  const { r } = check(dir, '--only', 'test');
  const found = r.diagnostics.map((d) => [d.loc, d.message]);
  expect(found).toHaveLength(3);
  expect(found).toContainEqual([
    'src/name.test.ts:6:16',
    expect.stringMatching(/\n- +"e",\n\+ +"d",/),
  ]);
  const thrown = expect.stringMatching(/^TypeError: .*'name'\)\nat src\/name\.ts:1:\d+$/);
  expect(found).toContainEqual(['src/name.test.ts:9:3', thrown]);
  expect(found).toContainEqual(['src/top.test.ts:3:1', thrown]);
});

it('reads the reports of a vitest config with its own root', { timeout: 60_000 }, () => {
  const dir = copy('clean');
  writeFileSync(
    join(dir, 'vitest.config.ts'),
    "import { defineConfig } from 'vitest/config';\n\nexport default defineConfig({\n  test: {\n    root: 'src',\n    include: ['**/*.test.ts'],\n    coverage: { provider: 'v8', include: ['**/*.ts'] },\n  },\n});\n",
  );
  const { status, r } = check(dir, '--only', 'test');
  expect(r.diagnostics).toEqual([]);
  expect(status).toBe(0);
  expect(r.steps.tests).toMatchObject({ status: 'passed', passed: 2 });
  expect(existsSync(join(dir, 'src/.vibejs'))).toBe(false);
});

it('--fix leaves no format and no fixable lint diagnostics', { timeout: 60_000 }, () => {
  const dir = copy('broken');
  check(dir, '--fix');
  const { r } = check(dir);
  expect(r.diagnostics.filter((d) => d.source === 'oxfmt' || d.source === 'oxlint')).toEqual([]);
  expect(r.steps).toMatchObject({ lint: { status: 'passed' }, format: { status: 'passed' } });
});

it(
  'reports a forwarded parse error once, without the type errors it suppresses',
  { timeout: 60_000 },
  () => {
    const dir = copy('clean');
    writeFileSync(
      join(dir, 'src/Hello.vibe'),
      `<script setup lang="ts">\nconst id = 'a'\n</script>\n\n<template>\n  <div :id="id" :id="id"></div>\n</template>\n`,
    );
    writeFileSync(join(dir, 'src/bad.ts'), "export const n: number = 'x';\n");
    const { status, r } = check(dir, '--only', 'types');
    expect(status).toBe(1);
    // The recorded line, with the message the compile step gives it.
    const [, vibe1102] = tool('tsc-vibe.txt').split('\n');
    const [recorded] = parseTsc(out(`${vibe1102}\n`, 2), '/project')!;
    expect(plain(r.diagnostics)).toEqual(
      plain([
        { ...recorded, message: 'The attribute `:id` appears more than once on this element.' },
      ]),
    );
    expect(r.diagnostics[0]).toMatchObject({
      source: 'tsc',
      code: 'VIBE1102',
      loc: 'src/Hello.vibe:6:17',
    });
    expect(r.diagnostics[0]).toMatchObject({
      message: 'The attribute `:id` appears more than once on this element.',
      docs: 'https://vibejs.org/v0/errors/VIBE1102',
      fixes: [
        'Remove the second `:id`.',
        'Merge both values into one `:id` attribute.',
        'this error stops type checking of its tsconfig project; fix it, then run `vibejs check --only types` again',
      ],
    });
  },
);
