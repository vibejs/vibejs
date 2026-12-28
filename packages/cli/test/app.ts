import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';
import { LINT_RULES } from '../src/check/settings.ts';
import type { Ctx } from '../src/ctx.ts';

const MODULES = fileURLToPath(new URL('../node_modules/', import.meta.url));

/**
 * A copy of `fixtures/app` in a new temp directory, with links to the packages it imports. The
 * links sit in a real `node_modules`, so Vite's caches stay inside the copy.
 */
export function copyApp(
  links: string[] = ['vite', '@usevibejs/server', '@usevibejs/contract'],
): string {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'vibejs-app-')));
  cpSync(new URL('fixtures/app', import.meta.url), root, { recursive: true });
  for (const pkg of links) {
    const link = join(root, 'node_modules', pkg);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(realpathSync(join(MODULES, pkg)), link, 'junction');
  }
  return root;
}

/** The TCP port a listening server is bound to. */
export function portOf(server: { address(): AddressInfo | string | null }): number {
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('not listening on TCP');
  return address.port;
}

/** Replaces `from` with `to` in a file of the copy. */
export function edit(root: string, file: string, from: string, to: string): void {
  const path = join(root, file);
  writeFileSync(path, readFileSync(path, 'utf8').replace(from, to));
}

export interface TestCtx {
  ctx: Ctx;
  out: string[];
  err: string[];
  /** Resolves `untilSignal` with `SIGINT`. */
  stop(): void;
}

/** A context for `cwd` that records stdout and stderr. */
export function testCtx(cwd: string, agent = true): TestCtx {
  let stop!: (signal: string) => void;
  const signal = new Promise<string>((resolve) => (stop = resolve));
  const out: string[] = [];
  const err: string[] = [];
  const ctx: Ctx = {
    version: '1.2.3',
    agent: { active: agent },
    consent: undefined,
    docsDir: fileURLToPath(new URL('fixtures/docs', import.meta.url)),
    cwd,
    now: () => performance.now(),
    exec: vi.fn<Ctx['exec']>(),
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    untilSignal: () => signal,
  };
  return { ctx, out, err, stop: () => stop('SIGINT') };
}

type Vite = typeof import('vite');

/**
 * Vite whose `createServer` resolves the workspace packages to their sources, as the fixture's
 * `ui/vite.config.ts` does, for code that starts Vite without a config file:
 * `vi.mock('vite', async (original) => (await import('../../test/app.ts')).sourceVite(original))`.
 */
export async function sourceVite(original: () => Promise<Vite>): Promise<Vite> {
  const vite = await original();
  const source = {
    ssr: {
      noExternal: [/^@usevibejs\//],
      resolve: { conditions: ['vibejs-source', ...vite.defaultServerConditions] },
    },
  };
  return {
    ...vite,
    createServer: (config) => vite.createServer(vite.mergeConfig(config!, source)),
  };
}

/**
 * The workspace compiler's source. A project gets it through `installCompiler`; importing it once
 * in a `beforeAll` keeps its transform out of the first test's timeout.
 */
export const compilerSrc: string = fileURLToPath(
  new URL('../../compiler/src/index.ts', import.meta.url),
);

/**
 * Installs @usevibejs/compiler in `root` as a link to a package that re-exports the workspace
 * compiler's source. The link target is outside node_modules, so Vitest transforms the TypeScript
 * it loads.
 */
export function installCompiler(root: string): void {
  mkdirSync(join(root, 'compiler'));
  writeFileSync(
    join(root, 'compiler/package.json'),
    JSON.stringify({ version: '0.0.0', exports: './index.js' }),
  );
  writeFileSync(
    join(root, 'compiler/index.js'),
    `export * from ${JSON.stringify(compilerSrc.replaceAll('\\', '/'))};\n`,
  );
  mkdirSync(join(root, 'node_modules/@usevibejs'), { recursive: true });
  symlinkSync(join(root, 'compiler'), join(root, 'node_modules/@usevibejs/compiler'), 'junction');
}

/** What `oxlint --print-config` prints for the lint config of a new app. */
export const LINT_CONFIG: string = JSON.stringify({
  options: { typeAware: true },
  rules: Object.fromEntries(
    Object.keys(LINT_RULES).map((name) => [name.replace(/^eslint\//, ''), ['deny', []]]),
  ),
});
