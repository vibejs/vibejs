import { readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Diagnostic } from '@usevibejs/compiler';
import { DOCS_BASE, type VibeError } from '@usevibejs/errors';
import type { CatalogEntry } from '../catalog.gen.ts';
import { checkApp } from '../check/app.ts';
import {
  parseCompiler,
  parseCoverage,
  parseOxfmt,
  parseOxlint,
  parseTsc,
  parseVitest,
} from '../check/parse.ts';
import { reportNotIncluded, reportNotRun } from '../check/not-run.ts';
import {
  copies,
  copyName,
  inVibe,
  readScripts,
  restoreScripts,
  writeScripts,
} from '../check/scripts.ts';
import { PROJECTS } from '../check/reporter.ts';
import {
  compilerSettings,
  lintSettings,
  testSettings,
  type TestSettings,
} from '../check/settings.ts';
import type { CommandDef } from '../command.ts';
import { LOCK } from '../contract/lock.ts';
import type { Ctx, ExecResult } from '../ctx.ts';
import { vibeError } from '../errors.gen.ts';
import { projectCatalog } from '../library-errors.ts';
import {
  envelopeError,
  type CheckDiagnostic,
  type CheckResult,
  type JsonEnvelope,
  type Step,
} from '../output.ts';
import {
  findRoot,
  installCommand,
  packageManager,
  projectCompiler,
  resolveTool,
  vibeFiles,
} from '../project.ts';
import { runRules } from '../rules/engine.ts';

const STEPS = ['types', 'rules', 'app', 'lint', 'format', 'test'] as const;
type StepName = (typeof STEPS)[number];

/** The packages each step runs, with the bin it runs (`''`: loaded by the bin before it). */
const TOOLS: Record<StepName, [pkg: string, bin: string][]> = {
  types: [['typescript', 'tsc']],
  // Loaded in this process, through its API.
  rules: [['typescript', '']],
  // Vite is a peer dependency of the CLI.
  app: [],
  lint: [['oxlint', 'oxlint']],
  format: [['oxfmt', 'oxfmt']],
  test: [
    ['vitest', 'vitest'],
    ['@vitest/coverage-v8', ''],
  ],
};

/** The types and rules steps also need these when the project has `.vibe` files: the mapper and the compiler. */
const VIBE_TOOLS: [pkg: string, bin: string][] = [
  ['@usevibejs/language-tools', ''],
  ['@usevibejs/compiler', ''],
];

const OUT = '.vibejs/check';
/** `vibejs contract accept` writes it, and the formatter would change its bytes. */
const NOT_FORMATTED = `!${LOCK}`;
/** The arguments of each step; `dist` has the built CLI. Report paths are absolute: Vitest resolves them against its own `root`. */
const args = (
  root: string,
  dist: string,
): Record<Exclude<StepName, 'rules' | 'app'>, string[]> => ({
  types: ['-b', '--pretty', 'false', '--runExternalCode'],
  lint: ['--format', 'json'],
  format: ['--list-different', NOT_FORMATTED],
  test: [
    'run',
    '--coverage',
    '--includeTaskLocation',
    // One `.only` turns the other tests of its file off.
    '--allowOnly=false',
    `--reporter=${join(dist, 'check/reporter.js')}`,
    '--reporter=json',
    // The JSON report omits unhandled errors; this reporter prints them on stderr.
    '--reporter=dot',
    `--outputFile.json=${join(root, OUT, 'vitest.json')}`,
    '--coverage.reporter=json',
    `--coverage.reportsDirectory=${join(root, OUT, 'coverage')}`,
    // Coverage is still written when a test fails.
    '--coverage.reportOnFailure',
    // C9: below 100% is a VIBE8302 warning, so the user's thresholds never fail the run.
    ...['100=false', 'lines=0', 'functions=0', 'branches=0', 'statements=0'].map(
      (t) => `--coverage.thresholds.${t}`,
    ),
  ],
});

/** TypeScript 7.1 runs content mappers. A 7.1 prerelease does too, but its API lacks what the rules use. */
const tsTooOld = (version: string, step: StepName) => {
  const [major, minor] = version.split('.').map(Number);
  return (
    major < 7 || (major === 7 && minor < 1) || (step === 'rules' && version.startsWith('7.1.0-'))
  );
};

const TS1241_FIX =
  'the handler must be `(ctx: Ctx<typeof contract.route>)` and return the route response type; do not cast or use `any`';

const UNKNOWN_JSON_FIXES = [
  "nothing has checked this value, so check it with a schema: `v.parse(Settings, JSON.parse(text))`, with `import * as v from 'valibot'`",
  'in a test, where a wrong value only fails the test, name the type: `(await request.json()) as { name: string }`',
];

const TRUSTED_HTML_FIX =
  'show text with `{{ text }}`; for HTML, sanitize it and pass `trustHtml(sanitize(html))` from `@usevibejs/ui`';

/** tsc type-checks nothing more in a tsconfig project once the mapper reports a diagnostic in it. */
const SUPPRESSED_FIX =
  'this error stops type checking of its tsconfig project; fix it, then run `vibejs check --only types` again';

/** The entry of the code of `d`, or of the error that failed a test: `VibeError: [VIBE9102] …`. */
const entryOf = (d: CheckDiagnostic, catalog: readonly CatalogEntry[]) => {
  const thrown = /^(?:\w+: )?\[(\w+)\] /.exec(d.message)?.[1];
  return catalog.find((e) => e.code === d.code) ?? catalog.find((e) => e.code === thrown);
};

/**
 * Adds docs and fixes: from the catalog for a code of vibe.js or of a library, from a static map for TS1241 on
 * `@Handle(`, for JSON that nothing has checked and for a string where `TrustedHtml` is needed. A diagnostic with fixes (the compiler's, interpolated) keeps them.
 */
export function enrich(
  d: CheckDiagnostic,
  catalog: readonly CatalogEntry[],
  sourceLine?: string,
): CheckDiagnostic {
  const entry = !d.fixes && entryOf(d, catalog);
  // A fix with a `{placeholder}` left in it is a template, not advice.
  if (entry)
    return { ...d, docs: entry.docs, fixes: entry.fixes.filter((f) => !/\{\w+\}/.test(f)) };
  if (d.code === 'TS1241' && sourceLine?.trimStart().startsWith('@Handle(')) {
    return { ...d, docs: new URL('../server/handlers', DOCS_BASE).href, fixes: [TS1241_FIX] };
  }
  if (/'unknown'/.test(d.message) && /\bJSON\.parse\(|\.json\(\)/.test(sourceLine ?? '')) {
    return { ...d, fixes: UNKNOWN_JSON_FIXES };
  }
  if (/^TS23(?:22|45)$/.test(d.code) && /MadeByTrustHtml|TrustedHtml/.test(d.message)) {
    const docs = new URL('../ui/template-syntax#trusted-html', DOCS_BASE).href;
    return { ...d, docs, fixes: [TRUSTED_HTML_FIX] };
  }
  return d;
}

const sameStart = (a: CheckDiagnostic, b: CheckDiagnostic) =>
  a.file === b.file &&
  a.code === b.code &&
  a.range.start.line === b.range.start.line &&
  a.range.start.character === b.range.start.character;

const SEVERITY = ['error', 'warning', 'info'];
const SOURCE = ['vibejs', 'tsc', 'vitest', 'oxlint', 'coverage', 'oxfmt'];

const order = (a: CheckDiagnostic, b: CheckDiagnostic) =>
  SEVERITY.indexOf(a.severity) - SEVERITY.indexOf(b.severity) ||
  SOURCE.indexOf(a.source) - SOURCE.indexOf(b.source) ||
  (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) ||
  a.range.start.line - b.range.start.line ||
  a.range.start.character - b.range.start.character;

const read = (file: string) => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
};

const sourceLine = (root: string, d: CheckDiagnostic) =>
  read(join(root, d.file))?.split(/\r?\n/)[d.range.start.line];

const ZERO = { line: 0, character: 0 };

/** The first 40 lines of a tool's output: stderr, or stdout when stderr is empty. */
const output = (r: ExecResult) =>
  (r.stderr.trim() || r.stdout.trim()).split(/\r?\n/).slice(0, 40).join('\n');

/** An error diagnostic without a location. */
const unplaced = (source: CheckDiagnostic['source'], code: string, message: string) =>
  ({
    source,
    code,
    severity: 'error',
    file: '',
    loc: '',
    range: { start: ZERO, end: ZERO },
    message,
  }) satisfies CheckDiagnostic;

/** The VIBE8301 error of a tool whose output did not parse, and its diagnostic with 40 lines of that output. */
function unreadable(tool: string, r: ExecResult): [VibeError, CheckDiagnostic] {
  const e = vibeError('VIBE8301', { tool, exitCode: r.code });
  return [e, unplaced('vibejs', 'VIBE8301', `${envelopeError(e).message}\n${output(r)}`)];
}

/** A step over its diagnostics; `undefined` diagnostics mean it did not run. */
const step = (ds: CheckDiagnostic[] | null | undefined, ms = 0): Step => {
  const errors = ds?.filter((d) => d.severity === 'error').length ?? 0;
  const status = !ds ? 'skipped' : errors ? 'failed' : 'passed';
  return { status, errors, warnings: (ds?.length ?? 0) - errors, ms };
};

const TOTALS = { lines: 0, branches: 0, functions: 0, statements: 0, filesBelow100: 0 };

function failed(ctx: Ctx, error: JsonEnvelope['error'], next?: string[]): CheckResult {
  const skipped = step(undefined);
  return {
    ok: false,
    command: 'check',
    version: ctx.version,
    next,
    error,
    durationMs: 0,
    steps: {
      types: skipped,
      rules: { ...skipped, exceptions: 0 },
      app: { ...skipped, exceptions: 0 },
      lint: skipped,
      format: skipped,
      tests: { ...skipped, passed: 0, failed: 0, skipped: 0 },
      coverage: { ...skipped, ...TOTALS },
    },
    diagnostics: [],
  };
}

const usage = (ctx: Ctx, name: string) =>
  failed(ctx, envelopeError(vibeError('VIBE8004', { name })), ['vibejs check --help']);

export const check: CommandDef<CheckResult> = {
  name: 'check',
  summary:
    'Type-check, apply the framework rules, check the module graph and the contract of the server, lint, format-check and test the project with coverage, concurrently.',
  usage: 'vibejs check [--only types,rules,app,lint,format,test] [--fix] [--max N]',
  examples: ['vibejs check', 'vibejs check --only types,lint', 'vibejs check --fix --max 50'],
  options: {
    only: {
      type: 'string',
      description: 'Run only these steps: types, rules, app, lint, format, test.',
    },
    fix: { type: 'boolean', description: 'Apply lint fixes and format the files first.' },
    max: { type: 'string', description: 'Show at most N diagnostics (default 20).' },
  },
  positionals: [],
  async run({ values }, ctx) {
    const only = typeof values.only === 'string' ? values.only.split(',') : [...STEPS];
    const bad = only.find((s) => !(STEPS as readonly string[]).includes(s));
    if (bad !== undefined) return usage(ctx, bad);
    const max = typeof values.max === 'string' ? values.max : '20';
    if (!/^[1-9]\d*$/.test(max)) return usage(ctx, max);

    const root = findRoot(ctx.cwd);
    if (!root) return failed(ctx, envelopeError(vibeError('VIBE8001', { cwd: ctx.cwd })));

    const bins: Partial<Record<StepName, string>> = {};
    const missing = new Set<string>();
    const vibe = only.some((s) => s !== 'app' && s !== 'test') ? vibeFiles(root) : [];
    for (const s of STEPS.filter((name) => only.includes(name))) {
      const typed = s === 'types' || s === 'rules';
      const tools = typed && vibe.length ? [...TOOLS[s], ...VIBE_TOOLS] : TOOLS[s];
      for (const [pkg, bin] of tools) {
        const tool = resolveTool(root, pkg, bin);
        if (!tool || (bin && !tool.bin) || (pkg === 'typescript' && tsTooOld(tool.version, s))) {
          missing.add(pkg);
        } else if (bin) bins[s] = tool.bin;
      }
    }
    if (missing.size) {
      // Without a tag, npm keeps the range of a TypeScript that package.json already lists.
      const pkgs = [...missing].map((pkg) => (pkg === 'typescript' ? 'typescript@latest' : pkg));
      const install = installCommand(packageManager(root), pkgs);
      // The 7.1 minimum is TypeScript's alone: name it only when typescript is the one package.
      const names = [...missing].join(', ');
      const minimum = names === 'typescript' ? '7.1' : 'the required version';
      const e = vibeError('VIBE8005', { tool: names, minimum, install });
      return failed(ctx, envelopeError(e), [install]);
    }

    const start = ctx.now();
    const exec = (bin: string, argv: string[], cwd = root) =>
      ctx.exec(process.execPath, [bin, ...argv], { cwd });
    /** Runs oxlint or oxfmt on the copies of the scripts in `.vibe` files. */
    const execScripts = (s: 'lint' | 'format', bin: string, argv: string[]) => {
      const files = scripts.map(({ file }) => copyName(file));
      const all = [...argv, '--no-error-on-unmatched-pattern', ...files];
      return files.length ? exec(bin, all, join(root, copies(OUT)[s])) : undefined;
    };
    let scripts = bins.lint || bins.format ? readScripts(root, vibe) : [];

    if (values.fix) {
      if (bins.lint) await exec(bins.lint, ['--fix']);
      if (bins.format) {
        await exec(bins.format, ['--write', NOT_FORMATTED]);
        writeScripts(root, OUT, scripts);
        await execScripts('format', bins.format, ['--write']);
        restoreScripts(root, OUT, scripts);
        scripts = readScripts(root, vibe);
      }
    }
    // A report left by an earlier run is never read.
    rmSync(join(root, OUT), { recursive: true, force: true });
    if (scripts.length) writeScripts(root, OUT, scripts);
    const pending = Promise.all(
      STEPS.map(async (s) => {
        const bin = bins[s];
        if (!bin || s === 'rules' || s === 'app') return undefined;
        const at = ctx.now();
        const flags = args(root, dirname(ctx.docsDir))[s];
        const [r, inScripts, config] = await Promise.all([
          exec(bin, flags),
          s === 'lint' || s === 'format' ? execScripts(s, bin, flags) : undefined,
          s === 'lint' ? exec(bin, ['--print-config']) : undefined,
        ]);
        return { r, inScripts, config, ms: ctx.now() - at };
      }),
    );
    // The compile step reports the compiler diagnostics that tsc does not (the mapper forwards only
    // VIBE1000-1199, and only for files it maps), and the unflattened message, docs and fixes of
    // those it does.
    const problems: Diagnostic[] = [];
    if (bins.types && vibe.length) {
      // The project's compiler, the one the gate found and the mapper uses, not one next to the CLI.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the gate above found it
      const { compile } = (await projectCompiler(root)) as typeof import('@usevibejs/compiler');
      for (const file of vibe) {
        const filename = join(root, file);
        const source = readFileSync(filename, 'utf8');
        const { diagnostics } = compile(source, { filename, id: '00000000', dev: false });
        problems.push(...diagnostics);
      }
    }
    const applyRules = async () => {
      const at = ctx.now();
      const result = await runRules(root).catch((error: unknown) => ({
        failed: { code: 1, stdout: '', stderr: String(error) },
        exceptions: 0,
      }));
      return { ...result, ms: ctx.now() - at };
    };
    const rules = only.includes('rules') ? await applyRules() : undefined;
    const applyApp = async () => {
      const at = ctx.now();
      const result = await checkApp(root);
      return result && { ...result, ms: ctx.now() - at };
    };
    const app = only.includes('app') ? await applyApp() : undefined;
    const [types, , , lint, format, tests] = await pending;

    const errors: VibeError[] = [];
    const or8301 = (tool: string, r: ExecResult, ds: CheckDiagnostic[] | null | undefined) => {
      if (ds) return ds;
      const [e, d] = unreadable(tool, r);
      errors.push(e);
      return [d];
    };
    const copyOf = (s: 'lint' | 'format') => join(root, copies(OUT)[s]);
    const found = (ds: CheckDiagnostic[] | null) => ds && inVibe(ds, scripts);
    const fromTsc = types && or8301('tsc', types.r, parseTsc(types.r, root));
    const compiled = parseCompiler(problems, root, fromTsc);
    // A forwarded diagnostic takes its message, docs and fixes from the compile step.
    const unflatten = (d: CheckDiagnostic) => {
      const c = compiled.find((x) => sameStart(x, d));
      return c ? { ...d, message: c.message, docs: c.docs, fixes: c.fixes } : d;
    };
    const tsc = fromTsc && [
      ...fromTsc.map(unflatten),
      // Each problem once: a compile diagnostic that tsc reported is left out.
      ...compiled.filter((c) => !fromTsc.some((d) => sameStart(c, d))),
    ];
    const ruled =
      rules &&
      ('failed' in rules
        ? or8301('typescript', rules.failed, null)
        : [...rules.diagnostics, ...compilerSettings(root, rules.tsconfigs)]);
    const oxlint = lint && [
      ...or8301('oxlint', lint.r, parseOxlint(lint.r, root)),
      ...(lint.inScripts
        ? or8301('oxlint', lint.inScripts, found(parseOxlint(lint.inScripts, copyOf('lint'))))
        : []),
      ...lintSettings(root, lint.config!.stdout),
    ];
    const oxfmt = format && [
      ...or8301('oxfmt', format.r, parseOxfmt(format.r, root)),
      ...(format.inScripts
        ? or8301('oxfmt', format.inScripts, found(parseOxfmt(format.inScripts, copyOf('format'))))
        : []),
    ];
    const report = tests && parseVitest(read(join(root, OUT, 'vitest.json')), root);
    const totals =
      report && parseCoverage(read(join(root, OUT, 'coverage/coverage-final.json')), root);
    // Vitest also exits non-zero without a failed test: an unhandled error, or no test files.
    const failedRun =
      tests?.r.code && report && !report.diagnostics.length
        ? [
            unplaced(
              'vitest',
              'test-failed',
              `\`vitest\` exited with code ${tests.r.code} without a failed test.\n${output(tests.r)}`,
            ),
          ]
        : [];
    const projects: TestSettings[] = JSON.parse(read(join(root, PROJECTS)) ?? '[]');
    const vitest =
      tests &&
      or8301(
        'vitest',
        tests.r,
        report && [
          ...report.diagnostics,
          ...failedRun,
          ...reportNotRun(root, report.notRun),
          ...reportNotIncluded(root, report.files, projects),
          ...testSettings(root, projects),
        ],
      );
    // Without a test report there is no coverage to read.
    const coverage = tests && report && or8301('vitest', tests.r, totals?.diagnostics);

    const catalog = projectCatalog(root);
    const all = [tsc, ruled, app?.diagnostics, oxlint, oxfmt, vitest, coverage]
      .flatMap((ds) => ds ?? [])
      .map((d) => enrich(d, catalog, d.source === 'tsc' ? sourceLine(root, d) : undefined))
      // A tsc diagnostic with a VIBE code comes from the mapper.
      .map((d) =>
        d.source === 'tsc' && /^VIBE\d{4}$/.test(d.code)
          ? { ...d, fixes: [...(d.fixes ?? []), SUPPRESSED_FIX] }
          : d,
      )
      .toSorted(order);
    const shown = all.slice(0, Number(max));
    const explain = shown.flatMap((d) => entryOf(d, catalog) ?? []).at(0);
    const next = [
      ...(explain ? [`vibejs explain ${explain.code}`] : []),
      ...(all.some((d) => d.source === 'oxfmt') ? ['vibejs check --fix'] : []),
    ];
    const first = errors.at(0);
    const error = first && envelopeError(first);
    return {
      ok: !error && !all.some((d) => d.severity === 'error'),
      command: 'check',
      version: ctx.version,
      next: next.length ? next : undefined,
      error,
      durationMs: ctx.now() - start,
      steps: {
        types: step(tsc, types?.ms),
        rules: { ...step(ruled, rules?.ms), exceptions: rules?.exceptions ?? 0 },
        app: { ...step(app?.diagnostics, app?.ms), exceptions: app?.exceptions ?? 0 },
        lint: step(oxlint, lint?.ms),
        format: step(oxfmt, format?.ms),
        tests: {
          ...step(vitest, tests?.ms),
          passed: report?.passed ?? 0,
          failed: report?.failed ?? 0,
          skipped: report?.skipped ?? 0,
        },
        coverage: {
          ...step(coverage, tests?.ms),
          lines: totals?.lines ?? 0,
          branches: totals?.branches ?? 0,
          functions: totals?.functions ?? 0,
          statements: totals?.statements ?? 0,
          filesBelow100: totals?.filesBelow100 ?? 0,
        },
      },
      diagnostics: shown,
      truncated: all.length > shown.length ? { shown: shown.length, total: all.length } : undefined,
    };
  },
  human(r) {
    // Continuation lines (a tsc message chain, a crashed tool's output) are indented under it.
    const lines = r.diagnostics.map(
      (d) => `${d.loc}  ${d.severity}  ${d.code}  ${d.message.replaceAll('\n', '\n    ')}`,
    );
    if (r.truncated) lines.push(`(${r.truncated.shown} of ${r.truncated.total} diagnostics shown)`);
    for (const [name, { status, errors, warnings, ms, ...counts }] of Object.entries(r.steps)) {
      const extra = Object.entries(counts).map(([key, n]) => `, ${key} ${n}`);
      lines.push(
        `${name}: ${status} (${errors} errors, ${warnings} warnings, ${Math.round(ms)} ms${extra.join('')})`,
      );
    }
    return lines.join('\n');
  },
};
