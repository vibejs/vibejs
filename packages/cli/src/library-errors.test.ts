import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CATALOG } from './catalog.gen.ts';
import { docs } from './commands/docs.ts';
import { explain } from './commands/explain.ts';
import type { Ctx } from './ctx.ts';
import { projectCatalog } from './library-errors.ts';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'vibejs-library-errors-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(path: string, content: unknown): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), typeof content === 'string' ? content : JSON.stringify(content));
}

const entry = {
  title: 'No client',
  message: 'No QueryClient was provided.',
  fixes: ['Install the plugin.'],
  docs: 'https://example.com/QUERY001',
};

function setup() {
  write('package.json', {
    dependencies: { good: '1', none: '1', missing: '1' },
    devDependencies: { '@usevibejs/cli': '1', broken: '1' },
  });
  write('node_modules/good/package.json', { vibejs: { errors: './dist/errors.json' } });
  write('node_modules/none/package.json', {});
  write('node_modules/broken/package.json', { vibejs: { errors: './errors.json' } });
  write('node_modules/broken/errors.json', '{');
}

it('adds the codes of the installed libraries and leaves out incomplete entries', () => {
  setup();
  write('node_modules/good/dist/errors.json', {
    QUERY001: entry,
    QUERY002: { ...entry, body: 'More.' },
    QUERY003: { ...entry, fixes: 'one' },
    QUERY004: { ...entry, fixes: [1] },
    QUERY005: { ...entry, docs: undefined },
    QUERY006: null,
  });
  expect(projectCatalog(root).slice(CATALOG.length)).toEqual([
    { ...entry, code: 'QUERY001', package: 'good', body: '', retired: false },
    { ...entry, code: 'QUERY002', package: 'good', body: 'More.', retired: false },
  ]);
  expect(projectCatalog(undefined)).toEqual(CATALOG);
});

it('explains a code of a library with explain and docs', async () => {
  setup();
  write('node_modules/good/dist/errors.json', { QUERY001: entry });
  const ctx: Ctx = {
    version: '1.2.3',
    agent: { active: true },
    consent: undefined,
    docsDir: '',
    cwd: root,
    now: () => 0,
    exec: vi.fn<Ctx['exec']>(),
    out: vi.fn<Ctx['out']>(),
    err: vi.fn<Ctx['err']>(),
    untilSignal: vi.fn<Ctx['untilSignal']>(),
  };
  for (const command of [explain, docs]) {
    expect(await command.run({ values: {}, positionals: ['query001'] }, ctx)).toMatchObject({
      ok: true,
      entry: { code: 'QUERY001', package: 'good', fixes: ['Install the plugin.'] },
    });
  }
});
