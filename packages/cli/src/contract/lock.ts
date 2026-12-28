import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Route } from '@usevibejs/contract';
import type { VibeError } from '@usevibejs/errors';
import type { LoadedApp } from '../dev/app-module.ts';
import { vibeError } from '../errors.gen.ts';
import type { CheckDiagnostic } from '../output.ts';
import { diagnose } from '../rules/engine.ts';
import { describeContract, isJson, unknownParts, type Contract } from './describe.ts';
import { compareContracts } from './diff.ts';

export const LOCK = 'contracts.lock.json';
const MAX_LINES = 30;

/** The routes of a loaded app, by `GET /api/users`. */
export function routesOf({
  server,
  AppModule,
  appOptions,
}: LoadedApp): Readonly<Record<string, Route>> {
  if ('servedRoutes' in server) return server.servedRoutes(AppModule, appOptions);
  const problem = 'cannot be compared, because `@usevibejs/server` is older than `@usevibejs/cli`';
  throw vibeError('VIBE8507', { problem });
}

/** The contract of a loaded app. */
export const contractOf = (app: LoadedApp): Contract =>
  describeContract(routesOf(app), app.appOptions.basePath);

/** The accepted contract: `undefined` without the file, `null` when it cannot be read. */
export function readLock(root: string): Contract | null | undefined {
  const file = join(root, LOCK);
  if (!existsSync(file)) return undefined;
  try {
    const lock: unknown = JSON.parse(readFileSync(file, 'utf8'));
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked in the same line
    return isJson(lock) && Object.values(lock).every(isJson) ? (lock as Contract) : null;
  } catch {
    return null;
  }
}

/** Writes `contract` with the same bytes on every platform. */
export const writeLock = (root: string, contract: Contract): void =>
  writeFileSync(join(root, LOCK), `${JSON.stringify(contract, null, 2)}\n`);

/** The changes in words, one per line, cut after `MAX_LINES`. */
export function changeLines(before: Contract, after: Contract): string[] {
  const lines = compareContracts(before, after);
  const more = lines.length - MAX_LINES;
  return more > 0 ? [...lines.slice(0, MAX_LINES), `and ${more} more changes`] : lines;
}

const report = (error: VibeError) => diagnose(LOCK, '', { start: 0, end: 0, error });

/** Reports a contract that is not the accepted one, and each part that cannot be compared. */
export function checkLock(root: string, contract: Contract): CheckDiagnostic[] {
  const unknown = unknownParts(contract).map(({ part, reason }): CheckDiagnostic => ({
    ...report(vibeError('VIBE8508', { part, reason })),
    severity: 'warning',
  }));
  const lock = readLock(root);
  if (!lock) {
    const problem = lock === null ? 'is not a valid lock file' : 'does not exist';
    return [report(vibeError('VIBE8507', { problem })), ...unknown];
  }
  const lines = changeLines(lock, contract);
  if (!lines.length) return unknown;
  const changed = report(vibeError('VIBE8506'));
  return [{ ...changed, message: [changed.message, ...lines].join('\n') }, ...unknown];
}
