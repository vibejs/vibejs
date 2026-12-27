import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const imports = "import { defineContract, get, post as create } from '@usevibejs/contract';\n";
const list = 'invalidates: [/* TODO: name the GET routes that this change makes stale */]';
const argv = process.argv;
let dir: string;
let out: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'route-access-'));
  out = [];
  vi.spyOn(console, 'log').mockImplementation((line: string) => void out.push(line));
});
afterEach(() => {
  process.argv = argv;
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true });
});

/** Runs the script as `node route-access.js user <file>` on a file with `code`; returns the new code. */
async function run(code: string): Promise<string> {
  const file = join(dir, 'a.contract.ts');
  writeFileSync(file, code);
  process.argv = ['node', 'route-access.js', 'user', file];
  vi.resetModules();
  await import('./route-access.ts');
  return readFileSync(file, 'utf8');
}

it.each([
  ["get('/')", "get('/', { access: 'user' })"],
  ["create('/')", `create('/', { access: 'user', ${list} })`],
  ["create('/', {})", `create('/', { access: 'user', ${list} })`],
  ["create('/', { body })", `create('/', { access: 'user', ${list}, body })`],
  ["create('/', { access: 'x', body })", `create('/', { access: 'x', ${list}, body })`],
  ["create('/', { invalidates: [] })", "create('/', { access: 'user', invalidates: [] })"],
  ["get('/:id', { summary: 'x' })", "get('/:id', { access: 'user', summary: 'x' })"],
  ["get('/', {\n  summary: 'x',\n})", "get('/', {\n  access: 'user',\n  summary: 'x',\n})"],
  ["get('/', {summary})", "get('/', { access: 'user',summary})"],
  ["get('/', { ...shared })", "get('/', { access: 'user', ...shared })"],
])('adds the missing fields to %s', async (before, after) => {
  expect(await run(imports + before)).toBe(imports + after);
  expect(out).toEqual([expect.stringMatching(/a\.contract\.ts: 1 routes$/)]);
});

it.each([
  [`${imports}get('/', { access: 'public' })`],
  [`${imports}create('/', { access: 'public', invalidates: ['list'] })`],
  [`${imports}get('/', shared)`],
  [`${imports}get()`],
  [`${imports}post('/')`],
  [`${imports}client.get('/')`],
  ["import all, * as c from '@usevibejs/contract';\nimport { get } from './x.ts';\nget('/');"],
])('leaves %j alone', async (code) => {
  expect(await run(code)).toBe(code);
  expect(out).toEqual([expect.stringMatching(/: 0 routes$/)]);
});

it('prints its usage without files', async () => {
  process.argv = ['node', 'route-access.js', 'user'];
  vi.resetModules();
  await import('./route-access.ts');
  expect(out).toEqual([expect.stringContaining('Usage:')]);
});
