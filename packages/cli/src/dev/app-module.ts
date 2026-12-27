import { Console } from 'node:console';
import { join } from 'node:path';
import { isVibeError, type VibeError } from '@usevibejs/errors';
import type * as Server from '@usevibejs/server';
import type { Plugin } from 'vite';
import type { ModuleRunner } from 'vite/module-runner';
import { vibeError } from '../errors.gen.ts';

export const APP_MODULE = 'server/src/app.module.ts';

/**
 * The runner's SSR options: `@usevibejs/server` keeps the decorator metadata in module state,
 * so the app and `loadAppModule()` must share one instance. Vite externalizes an installed (not
 * linked) package for the app's imports only, which would load a second one.
 */
export const SSR_OPTIONS: { noExternal: string[] } = { noExternal: ['@usevibejs/server'] };

export interface LoadedApp {
  server: typeof Server;
  AppModule: Server.ModuleImport;
  /** With a non-empty `basePath`. */
  appOptions: Server.AppOptions & { basePath: string };
}

/**
 * Imports `server/src/app.module.ts` and the project's `@usevibejs/server` through `runner`;
 * checks the exports (VIBE8202) and the base path (VIBE8205).
 */
export async function loadAppModule(runner: ModuleRunner, root: string): Promise<LoadedApp> {
  const mod: Record<string, unknown> = await runner.import(join(root, APP_MODULE));
  const { AppModule, appOptions } = mod;
  if (typeof AppModule !== 'function' || typeof appOptions !== 'object' || !appOptions) {
    const names = Object.keys(mod);
    const found = names.length ? `the exports ${names.join(', ')}` : 'no exports';
    throw vibeError('VIBE8202', { found });
  }
  const options: Server.AppOptions = appOptions;
  const { basePath } = options;
  // The UI is served at the root, so a root-mounted backend would shadow it.
  if (!basePath) throw vibeError('VIBE8205');
  const server: typeof Server = await runner.import('@usevibejs/server');
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the server rejects a class that is not a module
  const module = AppModule as Server.ModuleImport;
  return { server, AppModule: module, appOptions: { ...options, basePath } };
}

/**
 * `appOptions` without `static`. `vibejs dev` and `vibejs request` serve the UI with Vite, so they
 * do not read the production file root.
 */
export function withoutStatic(options: Server.AppOptions): Server.AppOptions {
  const { static: _static, ...rest } = options;
  return rest;
}

/**
 * A Vite SSR module runner over `<root>/server`, without a config file, watcher or output;
 * closed after `fn`. What the app prints goes to stderr, as stdout carries the command's result.
 */
export async function withServerRunner<T>(
  root: string,
  fn: (runner: ModuleRunner) => Promise<T>,
  plugins: Plugin[] = [],
): Promise<T> {
  // Loaded here, so the other commands start without Vite.
  const { createServer, createServerModuleRunner } = await import('vite');
  const { NODE_ENV } = process.env;
  const vite = await createServer({
    plugins,
    root: join(root, 'server'),
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, watch: null, ws: false },
    ssr: SSR_OPTIONS,
  });
  const runner = createServerModuleRunner(vite.environments.ssr, { hmr: false });
  const { console } = globalThis;
  globalThis.console = new Console(process.stderr);
  try {
    return await fn(runner);
  } finally {
    globalThis.console = console;
    // Vite sets it, and the tools that `vibejs check` starts would inherit it.
    if (NODE_ENV === undefined) delete process.env.NODE_ENV;
    await runner.close();
    await vite.close();
  }
}

/** A VibeError as itself, any other error as VIBE8501. */
export function loadError(error: unknown): VibeError {
  if (isVibeError(error)) return error;
  const reason = String(error).split('\n', 1)[0];
  return vibeError('VIBE8501', { reason }, { cause: error });
}
