import { existsSync, globSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import type { VibeError } from '@usevibejs/errors';
import type { Token } from '@usevibejs/server';
import type { Plugin } from 'vite';
import type { ModuleRunner } from 'vite/module-runner';
import type { Contract } from '../contract/describe.ts';
import { checkLimits, type LimitFinding } from '../contract/limits.ts';
import { checkLock, contractOf, routesOf } from '../contract/lock.ts';
import { APP_MODULE, loadAppModule, loadError, withServerRunner } from '../dev/app-module.ts';
import { vibeError } from '../errors.gen.ts';
import type { CheckDiagnostic } from '../output.ts';
import { applyExceptions, diagnose, NO_LIMIT, UNREACHED, type Finding } from '../rules/engine.ts';
import { rel } from './parse.ts';
import { readSource, REGISTER, type Built, type Source } from './source.ts';

/** Test code by its name: `users.test.ts`, `fake-mail.module.ts`, `testing/app.ts`. */
const TEST_CODE =
  /(?:^|[/._-])(?:tests?|testing|specs?|mocks?|fakes?|stubs?|fixtures?|__\w+__)(?:[/._-]|$)/i;

interface Registered {
  built: Built;
  /** The tokens it injects, in the order of `built.tokens`. */
  tokens: () => readonly Token<unknown>[];
}

/** The class names that a graph error is about, the most specific first, and the method. */
function subjects({ args }: VibeError): { classes: string[]; method: string } {
  const arg = (key: string) => String(args[key] ?? '');
  /** `AppModule > UsersModule`: the module, then its importer, for a module that a package declares. */
  const path = (key: string) => arg(key).split(', ').at(-1)!.split(' > ').toReversed();
  const classes = [
    arg('importer'),
    arg('controller'),
    arg('controllers').split(', ').at(-1)!,
    // `A -> B -> Missing`: B asks for it.
    arg('chain').split(' -> ').at(-2) ?? '',
    arg('cycle').split(/ -> | > /)[0],
    ...path('modules'),
    ...path('module'),
    arg('token'),
  ];
  return { classes, method: arg('method') || arg('methods').split(', ').at(-1)! };
}

/**
 * Checks the module graph of the app as `VibeFactory.create` does, without constructing anything,
 * looks for controllers and modules that are not part of it, and compares its contract with the
 * accepted one. `undefined` without a server.
 */
export async function checkApp(
  project: string,
): Promise<{ diagnostics: CheckDiagnostic[]; exceptions: number } | undefined> {
  if (!existsSync(join(project, APP_MODULE))) return undefined;
  // The path that Vite reports.
  const root = realpathSync.native(project);
  const own = `${root.replaceAll('\\', '/')}/`;

  const sources = new Map<string, Source>();
  const read = (file: string, text: string): Source => {
    const source = sources.get(file) ?? readSource(file, text);
    sources.set(file, source);
    return source;
  };
  const registered = new Map<unknown, Registered>();
  const reached = new Set<string>();

  const tokensOf = (value: unknown): readonly Token<unknown>[] => {
    try {
      return registered.get(value)?.tokens() ?? [];
    } catch {
      // A token that cannot be read here fails where it is injected.
      return [];
    }
  };
  /** What `built` and the classes it extends inject. */
  const injected = (built: object): Token<unknown>[] => {
    const found: Token<unknown>[] = [];
    for (let c: object | null = built; c; c = Reflect.getPrototypeOf(c)) {
      reached.add(registered.get(c)?.built.name ?? '');
      found.push(...tokensOf(c));
    }
    return found;
  };

  /** The class or method that a graph error names, else the first line of the project in its stack. */
  function locate(error: VibeError): CheckDiagnostic {
    const files = [...sources].filter(([file]) => file.startsWith(own));
    const { classes, method } = subjects(error);
    for (const name of classes) {
      const found = files.flatMap(([file, { text, built }]) =>
        built.filter((b) => name && b.name === name).map((b) => ({ file, text, b })),
      );
      if (found.length !== 1) continue;
      const [{ file, text, b }] = found;
      const value = [...registered].find(([, r]) => r.built === b)?.[0];
      const missing = tokensOf(value).findIndex(
        (t) => (typeof t === 'function' ? t.name : t.description) === error.args.token,
      );
      const { start, end } = b.methods.get(method) ?? (missing < 0 ? b : b.tokens[missing]);
      return diagnose(rel(root, file), text, { start, end, error });
    }
    const { stack = '' } = error.cause instanceof Error ? error.cause : error;
    for (const line of stack.replaceAll('\\', '/').split('\n')) {
      for (const [file, { text }] of files) {
        const at = line.indexOf(`${file}:`);
        if (at < 0) continue;
        const [row, column] = line
          .slice(at + file.length + 1)
          .split(':')
          .map(parseFloat);
        const start =
          text
            .split('\n')
            .slice(0, row - 1)
            .join('\n').length + column;
        return diagnose(rel(root, file), text, { start, end: start, error });
      }
    }
    return diagnose(APP_MODULE, '', { start: 0, end: 0, error });
  }

  const plugin: Plugin = {
    name: 'vibejs:check',
    enforce: 'pre',
    transform(code, id) {
      if (!/^[^\0?]+\.[cm]?[jt]s$/.test(id) || id.includes('/node_modules/')) return undefined;
      return { code: read(id, code).code, map: null };
    },
  };
  Reflect.set(
    globalThis,
    REGISTER,
    (value: unknown, file: string, index: number, tokens: Registered['tokens']) => {
      registered.set(value, { built: sources.get(file)!.built[index], tokens });
      return value;
    },
  );
  let contract: Contract = {};
  let limits: LimitFinding[] = [];
  const load = async (runner: ModuleRunner): Promise<CheckDiagnostic | undefined> => {
    const app = await loadAppModule(runner, root);
    app.server.inspect(app.AppModule, app.appOptions, injected);
    contract = contractOf(app);
    const texts = [...sources].filter(([file]) => file.startsWith(own));
    limits = checkLimits(
      contract,
      routesOf(app),
      new Map(texts.map(([file, { text }]) => [file, text])),
    );
    return undefined;
  };
  const report = (error: unknown) => locate(loadError(error));
  // The inner catch reads the stack while the runner still maps it to the sources.
  const run = (runner: ModuleRunner) => load(runner).catch(report);
  const failure = await withServerRunner(root, run, [plugin]).catch(report);
  Reflect.deleteProperty(globalThis, REGISTER);
  if (failure) return { diagnostics: [failure], exceptions: 0 };

  const changes = checkLock(root, contract);
  let exceptions = 0;
  for (const file of new Set(limits.map((l) => l.file))) {
    // The contract of a library: the app can change neither it nor write an exception there.
    if (file === undefined) continue;
    const mine = limits.filter((l) => l.file === file);
    const text = sources.get(file)!.text;
    const result = applyExceptions(text, mine, (code) => code === NO_LIMIT, NO_LIMIT);
    exceptions += result.exceptions;
    changes.push(
      ...result.findings
        .filter(({ error }) => error.code === NO_LIMIT)
        .map((finding) => diagnose(rel(root, file), text, finding)),
    );
  }
  const files = globSync('server/**/*.{ts,mts,js,mjs}', {
    cwd: root,
    exclude: ['**/node_modules/**', '**/dist/**', '**/.*/**'],
  })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => !TEST_CODE.test(file))
    .map((file) => [file, read(own + file, readFileSync(own + file, 'utf8'))] as const);
  if (files.some(([, { opaque }]) => opaque)) {
    return { diagnostics: changes, exceptions };
  }
  const results = files.map(([file, { text, built }]) => {
    const findings = built.flatMap(({ name, decorator }): Finding[] => {
      if (!decorator || reached.has(name) || files.some(([, { used }]) => used.has(name)))
        return [];
      const error = vibeError(UNREACHED, { name, decorator: `@${decorator.name}()` });
      return [{ start: decorator.start, end: decorator.end, error }];
    });
    const result = applyExceptions(text, findings, (code) => code === UNREACHED);
    return {
      diagnostics: result.findings.map((finding) => diagnose(file, text, finding)),
      exceptions: result.exceptions,
    };
  });
  return {
    diagnostics: [...results.flatMap((r) => r.diagnostics), ...changes],
    exceptions: results.reduce((sum, r) => sum + r.exceptions, exceptions),
  };
}
