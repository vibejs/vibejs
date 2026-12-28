import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogEntry } from '../catalog.gen.ts';
import type { Ctx, ExecResult } from '../ctx.ts';
import { compilerSrc, installCompiler, LINT_CONFIG } from '../../test/app.ts';
import { checkApp } from '../check/app.ts';
import { PROJECTS } from '../check/reporter.ts';
import { exitCode, type CheckDiagnostic, type CheckResult } from '../output.ts';
import { runRules } from '../rules/engine.ts';
import { check, enrich } from './check.ts';

// The rules have their own tests, on the real TypeScript; the stub installed here has no API.
vi.mock('../rules/engine.ts', async (original) => ({
  ...(await original()),
  runRules: vi.fn<typeof runRules>(),
}));
vi.mock('../check/app.ts', () => ({ checkApp: vi.fn<typeof checkApp>() }));

const fixtures = new URL('../../test/fixtures/', import.meta.url);
const tool = (name: string) => readFileSync(new URL(`tools/${name}`, fixtures), 'utf8');

type Tool = 'tsc' | 'oxlint' | 'oxfmt' | 'vitest';
type Reply = (args: string[], cwd: string) => ExecResult | Promise<ExecResult>;

let root: string;

function write(path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

/** Installs a stub package: only its package.json, which is all resolveTool reads. */
function install(pkg: string, version: string, bin?: string): void {
  write(`node_modules/${pkg}/package.json`, JSON.stringify({ name: pkg, version, bin }));
}

// Transforming the compiler tree once, here, keeps it out of the first test's timeout.
beforeAll(() => import(pathToFileURL(compilerSrc).href), 60_000);

beforeEach(() => {
  vi.mocked(runRules)
    .mockReset()
    .mockResolvedValue({ diagnostics: [], exceptions: 0, tsconfigs: [] });
  vi.mocked(checkApp).mockReset().mockResolvedValue(undefined);
  root = mkdtempSync(join(tmpdir(), 'vibejs-check-'));
  // broken/ holds the sources the recorded output points into (TS1241 reads its line). Its .vibe
  // files, which the compile step reads, join only the tests that call vibeSeeds().
  cpSync(new URL('broken', fixtures), root, {
    recursive: true,
    filter: (src) => !src.endsWith('.vibe'),
  });
  install('typescript', '7.1.2', 'bin/tsc');
  install('oxlint', '1.88.0', 'bin/oxlint');
  install('oxfmt', '0.73.0', 'bin/oxfmt');
  install('vitest', '5.0.5', 'vitest.mjs');
  install('@vitest/coverage-v8', '5.0.5');
  install('@usevibejs/language-tools', '0.0.0');
  installCompiler(root);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Adds the .vibe files of broken/: src/App.vibe (a TS2322 in tsc.txt) and src/Macro.vibe (VIBE3005). */
const vibeSeeds = () =>
  cpSync(new URL('broken/src', fixtures), join(root, 'src'), { recursive: true });

const result = (stdout: string, code = 0, stderr = ''): ExecResult => ({ code, stdout, stderr });

/** Writes the Vitest reports the way `vitest run` does, with /project replaced by the root. */
const vitestWrites =
  (report: string | undefined, coverage: string | undefined, code = 1, stderr = ''): Reply =>
  (args, cwd) => {
    expect(args).toContain(`--outputFile.json=${join(cwd, '.vibejs/check/vitest.json')}`);
    const at = (s: string) => s.replaceAll('/project', JSON.stringify(cwd).slice(1, -1));
    if (report !== undefined) write('.vibejs/check/vitest.json', at(report));
    if (coverage !== undefined) write('.vibejs/check/coverage/coverage-final.json', at(coverage));
    return result('', code, stderr);
  };

const BROKEN: Record<Tool, Reply> = {
  tsc: () => result(tool('tsc.txt'), 2),
  oxlint: () => result(tool('oxlint.json'), 1),
  oxfmt: () => result(tool('oxfmt.txt'), 1),
  vitest: vitestWrites(tool('vitest.json'), tool('coverage-final.json')),
};

const EMPTY_REPORT = JSON.stringify({
  numPassedTests: 2,
  numFailedTests: 0,
  numPendingTests: 0,
  numTodoTests: 0,
  testResults: [],
});

const CLEAN: Record<Tool, Reply> = {
  tsc: () => result(''),
  oxlint: () => result('{"diagnostics": []}'),
  oxfmt: () => result(''),
  vitest: vitestWrites(EMPTY_REPORT, '{}', 0),
};

/** What `oxlint --print-config` prints. */
let lintConfig = LINT_CONFIG;

/** Runs `vibejs check` against the temp root; `calls` lists each tool run with its arguments. */
async function run(
  values: Record<string, string | boolean> = {},
  replies: Record<string, Reply> = BROKEN,
  copies: Record<string, Reply> = CLEAN,
) {
  const calls: string[][] = [];
  /** The runs on the copies of the scripts in .vibe files. */
  const copyCalls: string[][] = [];
  const ctx: Ctx = {
    version: '1.2.3',
    agent: { active: true },
    consent: undefined,
    docsDir: '',
    cwd: join(root, 'src'),
    now: () => 0,
    async exec(file, [bin, ...args], { cwd }) {
      expect(file).toBe(process.execPath);
      const name = basename(bin, '.mjs');
      if (args[0] === '--print-config') return result(lintConfig);
      const dir = name === 'oxlint' ? 'lint' : 'format';
      expect([root, join(root, '.vibejs/check/scripts', dir)]).toContain(cwd);
      if (cwd !== root) {
        copyCalls.push([name, ...args]);
        return copies[name](args, cwd);
      }
      calls.push([name, ...args]);
      return replies[name](args, cwd);
    },
    out: () => {},
    err: () => {},
    untilSignal: vi.fn<Ctx['untilSignal']>(),
  };
  const r = await check.run({ values, positionals: [] }, ctx);
  return { r, calls, copyCalls };
}

/** A finding of oxlint in the copy of App.vibe. */
const inCopy = (code: string, message: string) => ({
  code,
  message,
  severity: 'error',
  filename: 'src/App.vibe.script.ts',
  labels: [{ span: { line: 2, column: 7, length: 1 } }],
});

/** A test in the report of Vitest. */
const test = (fullName: string, status: string, line?: number) => ({
  fullName,
  status,
  failureMessages: [],
  ...(line && { location: { line, column: 1 } }),
});

describe('the recorded output of broken/', () => {
  beforeEach(vibeSeeds);

  it('gives exactly the eight seeded diagnostics, enriched, in order, with exit 1', async () => {
    const { r } = await run();
    expect(exitCode(r)).toBe(1);
    expect(r.diagnostics.map((d) => [d.source, d.code, d.loc])).toEqual([
      ['vibejs', 'VIBE3005', 'src/Macro.vibe:3:1'],
      ['tsc', 'TS2322', 'src/App.vibe:6:11'],
      ['tsc', 'TS1241', 'src/handler.ts:29:4'],
      ['tsc', 'TS2322', 'src/math.ts:1:14'],
      ['vitest', 'test-failed', 'src/app.test.ts:11:19'],
      ['oxlint', 'unicorn(no-useless-spread)', 'src/math.ts:2:22'],
      ['oxfmt', 'VIBE8303', 'src/math.ts'],
      ['coverage', 'VIBE8302', 'src/math.ts:5:3'],
    ]);
    // The snapshot pins every field and the key order of the envelope.
    expect(JSON.stringify(r, null, 2)).toMatchSnapshot();
  });

  it('renders each diagnostic with its continuation lines and one line per step for people', async () => {
    const { r } = await run();
    expect(check.human(r)).toMatchSnapshot();
  });
});

describe('enrich', () => {
  const ts1241 = {
    source: 'tsc',
    code: 'TS1241',
    severity: 'error',
    file: 'a.ts',
    loc: 'a.ts:2:4',
    range: { start: { line: 1, character: 3 }, end: { line: 1, character: 3 } },
    message: 'Unable to resolve signature of method decorator when called as an expression.',
  } satisfies CheckDiagnostic;
  const entry: CatalogEntry = {
    code: 'VIBE6001',
    package: 'language-tools',
    title: 'Unknown directive',
    message: 'Unknown directive {name}.',
    fixes: ['Remove it.'],
    body: '',
    docs: 'https://vibejs.org/v0/errors/VIBE6001',
    retired: false,
  };

  it('links TS1241 on an @Handle( line to the handler docs with the C9 fix', () => {
    expect(enrich(ts1241, [], '  @Handle(users.get)')).toEqual({
      ...ts1241,
      docs: 'https://vibejs.org/v0/server/handlers',
      fixes: [
        'the handler must be `(ctx: Ctx<typeof contract.route>)` and return the route response type; do not cast or use `any`',
      ],
    });
  });

  it('says how unknown JSON gets a type', () => {
    const d = { ...ts1241, code: 'TS2571', message: "Object is of type 'unknown'." };
    expect(enrich(d, [], '  const a = JSON.parse(text).a;').fixes![0]).toContain('v.parse(');
    expect(enrich(d, [], '  const a = (await request.json()).a;').fixes).toHaveLength(2);
    expect(enrich(d, [], '  const a = error.message;')).toBe(d);
    expect(enrich(d, [])).toBe(d);
  });

  it.each([['  @Other(x)'], [undefined]])('leaves TS1241 on the line %j unchanged', (line) => {
    expect(enrich(ts1241, [], line)).toBe(ts1241);
  });

  it('says how a string becomes TrustedHtml', () => {
    const message = "Type 'string' is not assignable to type 'string & MadeByTrustHtml'.";
    const d = { ...ts1241, code: 'TS2322', message };
    expect(enrich(d, [])).toEqual({
      ...d,
      docs: 'https://vibejs.org/v0/ui/template-syntax#trusted-html',
      fixes: [
        'show text with `{{ text }}`; for HTML, sanitize it and pass `trustHtml(sanitize(html))` from `@usevibejs/ui`',
      ],
    });
    const other = { ...d, message: "Type 'string' is not assignable to type 'number'." };
    expect(enrich(other, [])).toBe(other);
  });

  it('gives a VIBE code of the catalog its docs and fixes, and passes others through', () => {
    const vibe = { ...ts1241, code: 'VIBE6001' };
    expect(enrich(vibe, [entry])).toEqual({ ...vibe, docs: entry.docs, fixes: ['Remove it.'] });
    const unknown = { ...ts1241, code: 'VIBE6999' };
    expect(enrich(unknown, [entry])).toBe(unknown);
    const lint = { ...ts1241, code: 'eslint(no-debugger)' };
    expect(enrich(lint, [entry], '@Handle(')).toBe(lint);
    const failed = {
      ...ts1241,
      code: 'test-failed',
      message: 'QueryError: [QUERY001] No QueryClient was provided.',
    };
    const library = { ...entry, code: 'QUERY001' };
    expect(enrich(failed, [entry, library])).toEqual({
      ...failed,
      docs: entry.docs,
      fixes: ['Remove it.'],
    });
    const compiled = { ...vibe, fixes: ['Remove `v-bogus`.'] };
    expect(enrich(compiled, [entry])).toBe(compiled);
  });

  it('drops catalog fixes that still hold a {placeholder}', () => {
    const vibe = { ...ts1241, code: 'VIBE6001' };
    const templated = { ...entry, fixes: ['Remove `{name}`.', 'Remove it.'] };
    expect(enrich(vibe, [templated]).fixes).toEqual(['Remove it.']);
  });

  it('does not enrich TS1241 when its file cannot be read', async () => {
    const { r } = await run(
      { only: 'types' },
      { ...CLEAN, tsc: () => result('missing.ts(1,1): error TS1241: Unable to resolve.\n', 2) },
    );
    expect(r.diagnostics[0]).not.toHaveProperty('docs');
  });
});

describe('coverage below 100%', () => {
  it('is a warning only: ok, exit 0, one VIBE8302 per file, with the thresholds off', async () => {
    const vitest = vitestWrites(EMPTY_REPORT, tool('coverage-final.json'), 0);
    const { r, calls } = await run({}, { ...CLEAN, vitest });
    // The user's thresholds opt-in never fails vitest (C9).
    expect(calls.find(([name]) => name === 'vitest')).toEqual(
      expect.arrayContaining([
        '--coverage.thresholds.100=false',
        '--coverage.thresholds.lines=0',
        '--coverage.thresholds.functions=0',
        '--coverage.thresholds.branches=0',
        '--coverage.thresholds.statements=0',
      ]),
    );
    expect(r.ok).toBe(true);
    expect(exitCode(r)).toBe(0);
    expect(r.diagnostics.map((d) => [d.code, d.severity, d.file])).toEqual([
      ['VIBE8302', 'warning', 'src/math.ts'],
    ]);
    expect(r.steps.coverage).toMatchObject({ status: 'passed', warnings: 1, filesBelow100: 1 });
    expect(r.next).toEqual(['vibejs explain VIBE8302']);
  });

  it('gives a clean project ok with no next commands', async () => {
    const { r } = await run({}, CLEAN);
    expect(r).toMatchObject({ ok: true, diagnostics: [] });
    expect(r.next).toBeUndefined();
    expect(r.steps.coverage).toMatchObject({ lines: 100, filesBelow100: 0 });
    expect(r.steps.tests).toMatchObject({ status: 'passed', passed: 2 });
  });
});

it('gives a vitest exit without a failed test (an unhandled error) one error and exit 1', async () => {
  const noise = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join('\n');
  const vitest = vitestWrites(EMPTY_REPORT, '{}', 1, noise);
  const { r } = await run({ only: 'test' }, { ...CLEAN, vitest });
  expect(exitCode(r)).toBe(1);
  expect(r.error).toBeUndefined();
  expect(r.diagnostics).toHaveLength(1);
  expect(r.diagnostics[0]).toMatchObject({ source: 'vitest', code: 'test-failed', loc: '' });
  expect(r.diagnostics[0].message.split('\n')).toEqual([
    '`vitest` exited with code 1 without a failed test.',
    ...noise.split('\n').slice(0, 40),
  ]);
  expect(r.steps.tests).toMatchObject({ status: 'failed', errors: 1, passed: 2, failed: 0 });
});

describe('required tools', () => {
  it.each([
    ['vitest', () => rmSync(join(root, 'node_modules/vitest'), { recursive: true }), 'vitest'],
    [
      '@vitest/coverage-v8',
      () => rmSync(join(root, 'node_modules/@vitest'), { recursive: true }),
      '@vitest/coverage-v8',
    ],
    ['typescript 7.0.2', () => install('typescript', '7.0.2', 'bin/tsc'), 'typescript@latest'],
    ['typescript 6.0.3', () => install('typescript', '6.0.3', 'bin/tsc'), 'typescript@latest'],
    ['oxlint without a bin', () => install('oxlint', '1.88.0'), 'oxlint'],
  ])(
    '%s gives VIBE8005 with the install command, exit 2 and no tool run',
    async (_, setup, pkg) => {
      setup();
      write('pnpm-lock.yaml', '');
      const { r, calls } = await run();
      const command = `pnpm add -D ${pkg}`;
      expect(calls).toEqual([]);
      expect(exitCode(r)).toBe(2);
      expect(r).toMatchObject({ ok: false, next: [command], error: { code: 'VIBE8005' } });
      expect(r.error!.fixes).toEqual([`Run \`${command}\` in the project root.`]);
    },
  );

  it('names every missing package in one error, and the 7.1 minimum for typescript alone', async () => {
    install('typescript', '7.0.2', 'bin/tsc');
    expect((await run()).r.error!.message).toBe(
      '`typescript` is missing or older than 7.1; install it with `npm install -D typescript@latest`.',
    );
    rmSync(join(root, 'node_modules/oxlint'), { recursive: true });
    expect((await run()).r.error!.message).toBe(
      '`typescript, oxlint` is missing or older than the required version; install it with `npm install -D typescript@latest oxlint`.',
    );
  });

  it('checks only the tools of the selected steps', async () => {
    rmSync(join(root, 'node_modules/vitest'), { recursive: true });
    install('typescript', '7.0.2', 'bin/tsc');
    const { r } = await run({ only: 'lint' });
    expect(r.error).toBeUndefined();
  });

  it.each(['7.1.0-dev.20261015.1', '7.1.0', '8.0.0'])('lets typescript %s pass', async (v) => {
    install('typescript', v, 'bin/tsc');
    expect((await run({ only: 'types' }, CLEAN)).r.ok).toBe(true);
  });

  it('needs a stable TypeScript 7.1 for the rules, and names a missing tool once', async () => {
    install('typescript', '7.1.0-dev.20261015.1', 'bin/tsc');
    const { r } = await run({}, CLEAN);
    expect(r.error).toMatchObject({ code: 'VIBE8005', message: expect.stringContaining('7.1') });
    install('typescript', '7.0.2', 'bin/tsc');
    expect((await run({}, CLEAN)).r.next).toEqual(['npm install -D typescript@latest']);
  });
});

const uninstall = (pkg: string) => rmSync(join(root, 'node_modules', pkg), { recursive: true });

describe('settings that a new app has and this one does not', () => {
  afterEach(() => {
    lintConfig = LINT_CONFIG;
  });

  it('are one warning for each tool, and the check passes', async () => {
    lintConfig = '{}';
    vi.mocked(runRules).mockResolvedValue({
      diagnostics: [],
      exceptions: 0,
      tsconfigs: [{ file: 'tsconfig.json', options: {} }],
    });
    const { r } = await run(
      {},
      {
        ...CLEAN,
        vitest: (args, cwd) => {
          write(
            PROJECTS,
            '[{ "exclude": ["src/**"], "requireAssertions": false, "restoreMocks": false }]',
          );
          return CLEAN.vitest(args, cwd);
        },
      },
    );
    expect(r.ok).toBe(true);
    expect(r.diagnostics.map((d) => [d.code, d.severity, d.file])).toEqual([
      ['VIBE8713', 'warning', '.oxlintrc.json'],
      ['VIBE8713', 'warning', 'tsconfig.json'],
      ['VIBE8713', 'warning', 'vitest.config.ts'],
    ]);
    expect(r.steps).toMatchObject({
      rules: { status: 'passed', warnings: 1 },
      lint: { status: 'passed', warnings: 1 },
      tests: { status: 'passed', warnings: 1 },
    });
  });
});

describe('.vibe files', () => {
  it.each([
    [['@usevibejs/language-tools']],
    [['@usevibejs/compiler']],
    [['@usevibejs/language-tools', '@usevibejs/compiler']],
  ])('need %j: VIBE8005 with one install command, exit 2, nothing run', async (pkgs) => {
    vibeSeeds();
    pkgs.forEach(uninstall);
    write('pnpm-lock.yaml', '');
    const { r, calls } = await run();
    const command = `pnpm add -D ${pkgs.join(' ')}`;
    expect(calls).toEqual([]);
    expect(exitCode(r)).toBe(2);
    expect(r).toMatchObject({ ok: false, next: [command], error: { code: 'VIBE8005' } });
    expect(r.error!.message).toContain(`\`${pkgs.join(', ')}\``);
    expect(r.error!.fixes).toEqual([`Run \`${command}\` in the project root.`]);
  });

  it('are not needed without .vibe files outside node_modules, dist and dot directories', async () => {
    for (const dir of ['node_modules/x', 'dist', '.cache']) write(`${dir}/A.vibe`, '<template>');
    uninstall('@usevibejs/language-tools');
    uninstall('@usevibejs/compiler');
    expect((await run({}, CLEAN)).r.ok).toBe(true);
  });

  it('are linted and formatted through copies of their scripts', async () => {
    vibeSeeds();
    const { r, copyCalls } = await run({ only: 'lint,format' }, CLEAN, {
      oxlint: () =>
        result(JSON.stringify({ diagnostics: [inCopy('eslint(no-debugger)', 'No.')] }), 1),
      oxfmt: () => result('src/Macro.vibe.script.ts\n', 1),
    });
    const files = [
      '--no-error-on-unmatched-pattern',
      'src/App.vibe.script.ts',
      'src/Macro.vibe.script.ts',
    ];
    expect(copyCalls).toEqual([
      ['oxlint', '--format', 'json', ...files],
      ['oxfmt', '--list-different', '!contracts.lock.json', ...files],
    ]);
    expect(r.diagnostics.map((d) => [d.code, d.loc, d.message])).toEqual([
      ['eslint(no-debugger)', 'src/App.vibe:2:7', 'No.'],
      ['VIBE8303', 'src/Macro.vibe', '`src/Macro.vibe` is not formatted.'],
    ]);
  });

  it('get the formatted script with --fix', async () => {
    vibeSeeds();
    const before = readFileSync(join(root, 'src/Macro.vibe'), 'utf8');
    const { r } = await run({ only: 'format', fix: true }, CLEAN, {
      oxfmt: (args, cwd) => {
        if (args.includes('--write'))
          writeFileSync(join(cwd, 'src/App.vibe.script.ts'), 'const a = 1;\n');
        return result('');
      },
    });
    expect(r.ok).toBe(true);
    expect(readFileSync(join(root, 'src/App.vibe'), 'utf8')).toMatch(
      /^<script setup lang="ts">\nconst a = 1;\n<\/script>/,
    );
    expect(readFileSync(join(root, 'src/Macro.vibe'), 'utf8')).toBe(before);
  });

  it('are not needed by --only lint', async () => {
    vibeSeeds();
    uninstall('@usevibejs/language-tools');
    expect((await run({ only: 'lint' }, CLEAN)).r.ok).toBe(true);
  });

  it('--only types runs tsc and the compile step, which counts in steps.types', async () => {
    vibeSeeds();
    const { r, calls } = await run({ only: 'types' });
    expect(calls.map(([name]) => name)).toEqual(['tsc']);
    expect(r.diagnostics.map((d) => [d.source, d.code])).toEqual([
      ['vibejs', 'VIBE3005'],
      ['tsc', 'TS2322'],
      ['tsc', 'TS1241'],
      ['tsc', 'TS2322'],
    ]);
    expect(r.steps.types).toEqual({ status: 'failed', errors: 4, warnings: 0, ms: 0 });
    expect(r.steps.lint.status).toBe('skipped');
    expect(r.steps.tests.status).toBe('skipped');
  });

  it('reports a forwarded parse error once, from tsc, with the suppression fix', async () => {
    const [, vibe1102] = tool('tsc-vibe.txt').split('\n');
    write(
      'src/Hello.vibe',
      `<script setup lang="ts">\nconst id = 'a'\n</script>\n\n<template>\n  <div :id="id" :id="id"></div>\n</template>\n`,
    );
    const { r } = await run({ only: 'types' }, { ...CLEAN, tsc: () => result(`${vibe1102}\n`, 2) });
    expect(exitCode(r)).toBe(1);
    expect(r.diagnostics).toHaveLength(1);
    expect(r.diagnostics[0]).toMatchObject({
      source: 'tsc',
      code: 'VIBE1102',
      loc: 'src/Hello.vibe:6:17',
      docs: 'https://vibejs.org/v0/errors/VIBE1102',
      message: 'The attribute `:id` appears more than once on this element.',
      fixes: [
        'Remove the second `:id`.',
        'Merge both values into one `:id` attribute.',
        'this error stops type checking of its tsconfig project; fix it, then run `vibejs check --only types` again',
      ],
    });
  });

  it('reports a compile error that tsc did not (no mapper, or outside include) once, from vibejs', async () => {
    write(
      'src/Hello.vibe',
      `<script setup lang="ts">\nconst id = 'a'\n</script>\n\n<template>\n  <div :id="id" :id="id"></div>\n</template>\n`,
    );
    const { r } = await run({ only: 'types' }, CLEAN);
    expect(exitCode(r)).toBe(1);
    expect(r.diagnostics).toHaveLength(1);
    expect(r.diagnostics[0]).toMatchObject({
      source: 'vibejs',
      code: 'VIBE1102',
      loc: 'src/Hello.vibe:6:17',
      docs: 'https://vibejs.org/v0/errors/VIBE1102',
      fixes: ['Remove the second `:id`.', 'Merge both values into one `:id` attribute.'],
    });
  });

  it('reports an expression that tsc accepts and the compiler does not', async () => {
    write('src/Hello.vibe', '<template>\n  <p>{{ }}</p>\n</template>\n');
    const { r } = await run({ only: 'types' }, CLEAN);
    expect(r.diagnostics.map((d) => [d.source, d.code, d.loc])).toEqual([
      ['vibejs', 'VIBE1201', 'src/Hello.vibe:2:9'],
    ]);
  });

  it('skips a directory named *.vibe', async () => {
    mkdirSync(join(root, 'src/assets.vibe'), { recursive: true });
    uninstall('@usevibejs/language-tools');
    uninstall('@usevibejs/compiler');
    expect((await run({ only: 'types' }, CLEAN)).r.ok).toBe(true);
  });

  // Creating a file symlink on Windows needs a privilege that CI runners lack.
  it.skipIf(process.platform === 'win32')(
    'compiles a .vibe file reached through a symlink',
    async () => {
      write(
        '.shared/Macro.vibe',
        `<script setup lang="ts">\nconst id = 'a'\n</script>\n\n<template>\n  <div :id="id" :id="id"></div>\n</template>\n`,
      );
      symlinkSync(join(root, '.shared/Macro.vibe'), join(root, 'src/Hello.vibe'));
      symlinkSync(join(root, 'missing'), join(root, 'src/Broken.vibe'));
      const { r } = await run({ only: 'types' }, CLEAN);
      expect(r.diagnostics.map((d) => `${d.code} ${d.loc}`)).toEqual([
        'VIBE1102 src/Hello.vibe:6:17',
      ]);
    },
  );

  it('gives a mapper code outside the catalog only the suppression fix', async () => {
    const { r } = await run(
      { only: 'types' },
      { ...CLEAN, tsc: () => result('a.vibe(1,1): error VIBE6999: X.\n', 2) },
    );
    expect(r.diagnostics[0].fixes).toHaveLength(1);
  });
});

describe('unreadable tool output', () => {
  const noise = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join('\n');

  it('gives exit 2 and VIBE8301 with 40 output lines and keeps the other diagnostics', async () => {
    const { r } = await run({}, { ...BROKEN, tsc: () => result('', 134, noise) });
    expect(exitCode(r)).toBe(2);
    expect(r.error).toMatchObject({
      code: 'VIBE8301',
      message: '`tsc` exited with code 134 and output that vibejs check cannot read.',
    });
    const [crash, ...rest] = r.diagnostics;
    expect(crash).toMatchObject({ source: 'vibejs', code: 'VIBE8301', file: '', loc: '' });
    expect(crash.message.split('\n')).toEqual([
      '`tsc` exited with code 134 and output that vibejs check cannot read.',
      ...noise.split('\n').slice(0, 40),
    ]);
    expect(rest.map((d) => d.source)).toEqual(['vitest', 'oxlint', 'oxfmt', 'coverage']);
    expect(r.steps.types).toMatchObject({ status: 'failed', errors: 1 });
  });

  it('reads the output from stdout when stderr is empty, for each tool', async () => {
    const { r } = await run(
      {},
      {
        tsc: () => result('?', 2),
        oxlint: () => result('not json', 1),
        oxfmt: () => result('', 2),
        vitest: vitestWrites(EMPTY_REPORT, 'not json', 0),
      },
    );
    expect(r.diagnostics.map((d) => d.message.split('\n'))).toEqual([
      ['`tsc` exited with code 2 and output that vibejs check cannot read.', '?'],
      ['`oxlint` exited with code 1 and output that vibejs check cannot read.', 'not json'],
      ['`oxfmt` exited with code 2 and output that vibejs check cannot read.', ''],
      ['`vitest` exited with code 0 and output that vibejs check cannot read.', ''],
    ]);
    expect(r.error!.message).toContain('`tsc`');
    expect(r.steps.coverage.status).toBe('failed');
  });

  it('never reads a stale vitest.json: no new report is VIBE8301', async () => {
    write('.vibejs/check/vitest.json', tool('vitest.json'));
    const { r } = await run(
      {},
      { ...CLEAN, vitest: () => result('', 1, 'Error: Cannot find module vitest.config.ts') },
    );
    expect(exitCode(r)).toBe(2);
    expect(r.diagnostics).toHaveLength(1);
    expect(r.diagnostics[0].message).toContain('Cannot find module vitest.config.ts');
    expect(r.steps.coverage.status).toBe('skipped');
    expect(existsSync(join(root, '.vibejs/check/vitest.json'))).toBe(false);
  });
});

const lint = (severity: string, line: number) => ({
  message: severity,
  code: 'eslint(x)',
  severity,
  filename: 'a.ts',
  labels: [{ span: { offset: 0, length: 1, line, column: 1 } }],
});
const failure = (line: number) => ({
  status: 'failed',
  failureMessages: ['Error: x'],
  location: { line, column: 1 },
});

describe('ordering and the cap', () => {
  // 25 diagnostics: 8 tsc errors over two files, 3 failed tests, 6 oxlint (3 errors, 3
  // warnings), 5 unformatted files and 3 partially covered files.
  const tsc = ['b.ts(2,1)', 'a.ts(3,5)', 'a.ts(3,2)', 'b.ts(1,1)', 'a.ts(1,1)', 'c.ts(1,1)']
    .concat(['a.ts(3,2)', 'b.ts(9,9)'])
    .map((at) => `${at}: error TS2322: E.`)
    .join('\n');
  const oxlint = JSON.stringify({
    diagnostics: [1, 2, 3].flatMap((line) => [lint('warning', line), lint('error', line)]),
  });
  const report = JSON.stringify({
    numPassedTests: 0,
    numFailedTests: 3,
    numPendingTests: 0,
    numTodoTests: 0,
    testResults: [
      {
        name: '/project/a.test.ts',
        status: 'failed',
        message: '',
        assertionResults: [failure(3), failure(1), failure(2)],
      },
    ],
  });
  const partial = { statementMap: { 0: { start: { line: 1, column: 0 }, end: { line: 1 } } } };
  const file = { ...partial, fnMap: {}, branchMap: {}, s: { 0: 0 }, f: {}, b: {} };
  const coverage = JSON.stringify({
    '/project/x.ts': file,
    '/project/y.ts': file,
    '/project/z.ts': file,
  });
  const MANY: Record<Tool, Reply> = {
    tsc: () => result(tsc, 2),
    oxlint: () => result(oxlint, 1),
    oxfmt: () => result('e.ts\nd.ts\nc.ts\nb.ts\na.ts\n', 1),
    vitest: vitestWrites(report, coverage),
  };

  it('shows 20 by default, errors first by source, file, line and column', async () => {
    const { r } = await run({}, MANY);
    expect(r.truncated).toEqual({ shown: 20, total: 25 });
    expect(r.diagnostics.map((d) => `${d.source} ${d.severity} ${d.loc}`)).toEqual([
      'tsc error a.ts:1:1',
      'tsc error a.ts:3:2',
      'tsc error a.ts:3:2',
      'tsc error a.ts:3:5',
      'tsc error b.ts:1:1',
      'tsc error b.ts:2:1',
      'tsc error b.ts:9:9',
      'tsc error c.ts:1:1',
      'vitest error a.test.ts:1:1',
      'vitest error a.test.ts:2:1',
      'vitest error a.test.ts:3:1',
      'oxlint error a.ts:1:1',
      'oxlint error a.ts:2:1',
      'oxlint error a.ts:3:1',
      'oxfmt error a.ts',
      'oxfmt error b.ts',
      'oxfmt error c.ts',
      'oxfmt error d.ts',
      'oxfmt error e.ts',
      'oxlint warning a.ts:1:1',
    ]);
    expect(r.steps).toMatchObject({
      types: { errors: 8, warnings: 0 },
      lint: { errors: 3, warnings: 3 },
      format: { errors: 5 },
      tests: { errors: 3, failed: 3 },
      coverage: { warnings: 3, filesBelow100: 3 },
    });
    expect(r.next).toEqual(['vibejs explain VIBE8303', 'vibejs check --fix']);
    expect(check.human(r)).toContain('\n(20 of 25 diagnostics shown)\n');
  });

  it('shows --max diagnostics', async () => {
    const { r } = await run({ max: '5' }, MANY);
    expect(r.diagnostics).toHaveLength(5);
    expect(r.truncated).toEqual({ shown: 5, total: 25 });
    // No VIBE code among the five shown.
    expect(r.next).toEqual(['vibejs check --fix']);
  });
});

describe('options', () => {
  it.each([
    [{ only: 'types,bogus' }, 'bogus'],
    [{ only: '' }, ''],
    [{ max: '0' }, '0'],
    [{ max: '1.5' }, '1.5'],
    [{ max: 'x' }, 'x'],
  ])('%j gives VIBE8004 naming the value', async (values, name) => {
    const { r, calls } = await run(values);
    expect(calls).toEqual([]);
    expect(exitCode(r)).toBe(2);
    expect(r.error).toMatchObject({
      code: 'VIBE8004',
      message: `Unknown command or option \`${name}\`.`,
    });
  });

  it('--fix runs oxlint --fix, then oxfmt --write, then the check', async () => {
    const { calls } = await run({ fix: true }, CLEAN);
    expect(calls.slice(0, 2)).toEqual([
      ['oxlint', '--fix'],
      ['oxfmt', '--write', '!contracts.lock.json'],
    ]);
    expect(calls.slice(2).map(([name]) => name)).toEqual(['tsc', 'oxlint', 'oxfmt', 'vitest']);
  });

  it('--fix with --only types fixes nothing', async () => {
    const { calls } = await run({ fix: true, only: 'types' }, CLEAN);
    expect(calls).toEqual([['tsc', '-b', '--pretty', 'false', '--runExternalCode']]);
  });

  it('--only types runs only tsc and skips the other steps', async () => {
    const { r, calls } = await run({ only: 'types' });
    expect(calls.map(([name]) => name)).toEqual(['tsc']);
    expect(r.steps).toEqual({
      types: { status: 'failed', errors: 3, warnings: 0, ms: 0 },
      rules: { status: 'skipped', errors: 0, warnings: 0, ms: 0, exceptions: 0 },
      app: { status: 'skipped', errors: 0, warnings: 0, ms: 0, exceptions: 0 },
      lint: { status: 'skipped', errors: 0, warnings: 0, ms: 0 },
      format: { status: 'skipped', errors: 0, warnings: 0, ms: 0 },
      tests: { status: 'skipped', errors: 0, warnings: 0, ms: 0, passed: 0, failed: 0, skipped: 0 },
      coverage: {
        status: 'skipped',
        errors: 0,
        warnings: 0,
        ms: 0,
        lines: 0,
        branches: 0,
        functions: 0,
        statements: 0,
        filesBelow100: 0,
      },
    });
  });

  it('starts all four tools before any of them finishes', async () => {
    const started: string[] = [];
    const finish: (() => void)[] = [];
    const deferred =
      (name: string, reply: Reply): Reply =>
      (args, cwd) => {
        started.push(name);
        return new Promise((resolve) => {
          finish.push(() => resolve(reply(args, cwd)));
        });
      };
    const replies = Object.fromEntries(
      Object.entries(CLEAN).map(([name, reply]) => [name, deferred(name, reply)]),
    );
    const pending = run({}, replies);
    await expect.poll(() => started).toHaveLength(4);
    for (const done of finish) done();
    expect((await pending).r.ok).toBe(true);
  });
});

it('fails with VIBE8001 outside a project', async () => {
  rmSync(join(root, 'package.json'));
  const { r } = await run();
  expect(exitCode(r)).toBe(2);
  expect(r).toMatchObject({ ok: false, error: { code: 'VIBE8001' } });
  expect(r.error!.message).toContain(join(root, 'src'));
});

it('times each step and the whole run with ctx.now', async () => {
  let t = 0;
  const calls: string[] = [];
  const ctx: Ctx = {
    version: '1.2.3',
    agent: { active: true },
    consent: undefined,
    docsDir: '',
    cwd: root,
    now: () => (t += 10),
    exec: async (_, [bin]) => {
      calls.push(bin);
      return CLEAN.tsc([], root);
    },
    out: () => {},
    err: () => {},
    untilSignal: vi.fn<Ctx['untilSignal']>(),
  };
  const r: CheckResult = await check.run({ values: { only: 'types' }, positionals: [] }, ctx);
  expect(calls).toHaveLength(1);
  expect(r.steps.types.ms).toBe(10);
  expect(r.durationMs).toBe(30);
});

const finding: CheckDiagnostic = {
  source: 'vibejs',
  code: 'VIBE8701',
  severity: 'error',
  file: 'src/math.ts',
  loc: 'src/math.ts:1:1',
  range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
  message: 'The result is never read.',
  docs: 'https://vibejs.org/v0/errors/VIBE8701',
  fixes: ['Read the result.'],
};

describe('the app step', () => {
  it('is skipped without a server and by the other steps', async () => {
    const { r } = await run({}, CLEAN);
    expect(checkApp).toHaveBeenCalledExactlyOnceWith(root);
    expect(r).toMatchObject({ ok: true, steps: { app: { status: 'skipped' } } });
    await run({ only: 'types' }, CLEAN);
    expect(checkApp).toHaveBeenCalledTimes(1);
  });

  it('fails the check with its errors and counts the exceptions', async () => {
    const found = { ...finding, code: 'VIBE9303' };
    vi.mocked(checkApp).mockResolvedValue({ diagnostics: [found], exceptions: 1 });
    const { r, calls } = await run({ only: 'app' });
    expect(calls).toEqual([]);
    expect(exitCode(r)).toBe(1);
    expect(r.diagnostics).toEqual([found]);
    expect(r.steps.app).toEqual({ status: 'failed', errors: 1, warnings: 0, ms: 0, exceptions: 1 });
  });

  it('passes a complete app', async () => {
    vi.mocked(checkApp).mockResolvedValue({ diagnostics: [], exceptions: 0 });
    const { r } = await run({ only: 'app' });
    expect(r).toMatchObject({ ok: true, steps: { app: { status: 'passed' } } });
  });
});

describe('the rules step', () => {
  it('fails the check with its errors and counts the exceptions', async () => {
    vi.mocked(runRules).mockResolvedValue({ diagnostics: [finding], exceptions: 2, tsconfigs: [] });
    const { r } = await run({}, CLEAN);
    expect(exitCode(r)).toBe(1);
    expect(r.diagnostics).toContainEqual(finding);
    expect(r.steps.rules).toEqual({
      status: 'failed',
      errors: 1,
      warnings: 0,
      ms: 0,
      exceptions: 2,
    });
    expect(r.next).toEqual(['vibejs explain VIBE8701']);
    expect(check.human(r)).toContain('rules: failed (1 errors, 0 warnings, 0 ms, exceptions 2)');
  });

  it('runs alone with --only rules, which compiles nothing', async () => {
    vibeSeeds();
    const { r, calls } = await run({ only: 'rules' });
    expect(calls).toEqual([]);
    expect(runRules).toHaveBeenCalledExactlyOnceWith(root);
    expect(r).toMatchObject({ ok: true, diagnostics: [] });
    expect(r.steps.types.status).toBe('skipped');
    expect(r.steps.rules.status).toBe('passed');
  });

  it('is skipped by the other steps', async () => {
    const { r } = await run({ only: 'types' }, CLEAN);
    expect(runRules).not.toHaveBeenCalled();
    expect(r.steps.rules.status).toBe('skipped');
  });

  it('reports a TypeScript that fails to start as VIBE8301', async () => {
    vi.mocked(runRules).mockRejectedValue(new Error('no config'));
    const { r } = await run({ only: 'rules' });
    expect(r).toMatchObject({
      ok: false,
      error: { code: 'VIBE8301' },
      steps: { rules: { errors: 1 } },
    });
    expect(r.diagnostics[0].message).toContain('Error: no config');
  });
});

it('reports each test that did not run, unless a comment gives the reason', async () => {
  const source = [
    "it.skip('a', () => {});",
    "it.todo('b');",
    '// vibe-allow VIBE8305: needs Windows',
    "it.skipIf(true)('c', () => {});",
    '// vibe-allow VIBE8305: not on this machine',
    "it('d', () => {});",
    '// vibe-allow VIBE8305',
    '',
  ].join('\n');
  write('src/off.test.ts', source);
  const report = JSON.stringify({
    ...JSON.parse(EMPTY_REPORT),
    testResults: [
      {
        name: join(root, 'src/off.test.ts'),
        status: 'passed',
        message: '',
        assertionResults: [
          test('a', 'skipped', 1),
          test('b', 'todo', 2),
          test('c', 'skipped', 4),
          test('d', 'passed', 6),
          test('e', 'skipped'),
        ],
      },
    ],
  });
  const { r } = await run({ only: 'test' }, { ...CLEAN, vitest: vitestWrites(report, '{}', 0) });
  expect(r.ok).toBe(false);
  expect(r.diagnostics.map((d) => [d.code, d.loc, d.message])).toEqual([
    ['VIBE8305', 'src/off.test.ts:1:1', 'The test "a" is skipped, so it checks nothing.'],
    ['VIBE8305', 'src/off.test.ts:1:1', 'The test "e" is skipped, so it checks nothing.'],
    ['VIBE8305', 'src/off.test.ts:2:1', 'The test "b" has no code yet, so it checks nothing.'],
    ['VIBE8790', 'src/off.test.ts:7:1', expect.any(String)],
  ]);
});
