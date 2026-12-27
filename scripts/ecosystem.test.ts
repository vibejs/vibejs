import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { firstError, LIBRARIES } from './ecosystem.ts';

it('takes the first line that looks like an error, else the last line', () => {
  expect(
    firstError('$ error\n\u001b[31msrc/a.ts(1,2): error TS2322: a | b\u001b[0m\nerror: 2'),
  ).toBe('src/a.ts(1,2): error TS2322: a \\| b');
  expect(firstError('Found 0 errors.\nx is not formatted\n\n[ELIFECYCLE] exit code 1.\n')).toBe(
    'x is not formatted',
  );
  expect(firstError('')).toBe('');
});

it('has a job for each library in the workflow', () => {
  const file = new URL('../.github/workflows/ecosystem.yml', import.meta.url);
  const jobs = [...readFileSync(file, 'utf8').matchAll(/^ {10}- (vibe\w+)$/gm)].map((m) => m[1]);
  expect(jobs).toEqual(LIBRARIES);
});

const json = (value: object): string => JSON.stringify({ version: '0.1.0', ...value });
/** A script that passes with one version of the core. */
const only = (version: string): string =>
  `node -e "if (require('@usevibejs/errors').version !== '${version}') throw Error('core')"`;

// The script runs on Linux in CI and on the machines of the maintainers.
describe.skipIf(process.platform === 'win32')('main', () => {
  let root: string;
  const lines: string[] = [];
  const put = (files: Record<string, string>): void => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
  };
  /** A library with `scripts`, the old core and more dependencies, which are folders in it. */
  const library = (dir: string, scripts: object, devDependencies: object = {}): void => {
    put({
      [`${dir}/package.json`]: json({
        name: dir.replace(/.*vibe/, '@usevibejs/'),
        scripts,
        devDependencies: { '@usevibejs/errors': 'file:old', ...devDependencies },
      }),
      [`${dir}/index.js`]: `exports.from = ${JSON.stringify(dir)};\n`,
      [`${dir}/old/package.json`]: json({ name: '@usevibejs/errors' }),
      [`${dir}/old/index.js`]: "exports.version = 'old';\n",
    });
    execFileSync('pnpm', ['install', '--lockfile-only'], { cwd: join(root, dir) });
  };
  /** Commits a library, so that it can be cloned. */
  const publish = (name: string): void => {
    const git = (...args: string[]): Buffer =>
      execFileSync('git', ['-c', 'user.name=a', '-c', 'user.email=a@example.com', ...args], {
        cwd: join(root, 'main', name),
      });
    git('init', '--quiet');
    git('add', '.');
    git('commit', '--quiet', '-m', 'a');
  };
  const run = async (args: string[], ci = ''): Promise<number> => {
    lines.length = 0;
    vi.stubEnv('CI', ci);
    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    vi.stubEnv('GIT_CONFIG_KEY_0', `url.file://${root}/main/.insteadOf`);
    vi.stubEnv('GIT_CONFIG_VALUE_0', 'https://github.com/vibejs/');
    // The script reads the environment when it is loaded.
    vi.resetModules();
    const { main } = await import('./ecosystem.ts');
    return main(args, join(root, 'core'));
  };

  beforeAll(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'vibejs-ecosystem-test-')));
    vi.spyOn(console, 'log').mockImplementation((line: string) => lines.push(line));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const form = `node -e "if (require('@usevibejs/form').from !== 'branch/vibeform') throw Error('form')"`;
    put({
      'core/packages/errors/package.json': json({ name: '@usevibejs/errors', version: '0.2.0' }),
      'core/packages/errors/index.js': "exports.version = 'new';\n",
      'main/vibecn/form/package.json': json({
        name: '@usevibejs/form',
        peerDependencies: { '@usevibejs/errors': '^0.1.0' },
      }),
      'main/vibecn/form/index.js': "exports.from = 'release';\n",
      'main/vibeauth/playwright/package.json': json({ name: 'playwright', bin: 'bin.js' }),
      'main/vibeauth/playwright/bin.js': '#!/usr/bin/env node\nprocess.exitCode = 1;\n',
    });
    library('main/vibedb', { check: only('old'), build: only('new') });
    library('main/vibejobs', { check: only('old') });
    library('main/vibequery', { check: 'exit 1' });
    put({ 'main/vibestorage/package.json': json({ dependencies: { a: 'file:missing' } }) });
    library('main/vibeform', { check: only('old'), build: 'exit 0' });
    library('main/vibeauth', { check: only('new') }, { playwright: 'file:playwright' });
    library('main/vibecn', { check: form }, { '@usevibejs/form': 'file:form' });
    library('branch/vibeform', { check: only('new'), build: only('new'), prepack: 'echo a' });
    library('broken/vibeform', { build: 'exit 1' });
    for (const name of [
      'vibedb',
      'vibejobs',
      'vibequery',
      'vibestorage',
      'vibeform',
      'vibeauth',
      'vibecn',
    ])
      publish(name);
  }, 120_000);
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('exits 1 when the new core breaks a core library, and names the step', async () => {
    expect(await run(['vibedb'])).toBe(1);
    expect(lines).toEqual([
      '| Library | Level | Result | First error |\n| --- | --- | --- | --- |',
      expect.stringMatching(/^\| vibedb \| core \| red \| check: .*Error.* \|$/),
    ]);
  }, 60_000);

  it('only reports the other libraries, and what is red without the new core', async () => {
    // vibemail has no repository here, so it cannot be cloned.
    expect(await run(['vibejobs', 'vibequery', 'vibemail', 'vibestorage'])).toBe(0);
    expect(lines.slice(1)).toEqual([
      expect.stringMatching(/^\| vibequery \| core \| red, also with its own core \| check: /),
      expect.stringMatching(/^\| vibejobs \| reported \| red \| check: /),
      expect.stringMatching(
        /^\| vibemail \| reported \| red, also with its own core \| clone: fatal: /,
      ),
      expect.stringMatching(/^\| vibestorage \| reported \| red, also .* \| install: /),
    ]);
  }, 60_000);

  it('gives the build of a local folder to the libraries that use it', async () => {
    const branch = `vibeform=${join(root, 'branch/vibeform')}`;
    expect(await run(['vibeform', 'vibecn', '--local', branch])).toBe(0);
    expect(lines.slice(1)).toEqual([
      '| vibeform | core | green |  |',
      '| vibecn | core | green |  |',
    ]);
    // Without a build of the folder they get the release.
    const broken = `vibeform=${join(root, 'broken/vibeform')}`;
    expect(await run(['vibeform', 'vibecn', '--local', broken])).toBe(1);
    expect(lines.slice(1)).toEqual([
      expect.stringMatching(/^\| vibeform \| core \| red \| build: /),
      expect.stringMatching(/^\| vibecn \| core \| red, also with its own core \| check: /),
    ]);
  }, 120_000);

  it('installs the browser of a library in CI', async () => {
    expect(await run(['vibeauth'])).toBe(0);
    expect(lines[1]).toBe('| vibeauth | core | green |  |');
    expect(await run(['vibeauth'], 'true')).toBe(0);
    expect(lines[1]).toMatch(/^\| vibeauth \| core \| red, also with its own core \| browser: /);
  }, 60_000);

  it('runs as a script and rejects an unknown library', async () => {
    const argv = process.argv;
    process.argv = ['node', fileURLToPath(new URL('ecosystem.ts', import.meta.url)), 'vibex'];
    vi.resetModules();
    try {
      await import('./ecosystem.ts');
      expect(process.exitCode).toBe(2);
    } finally {
      process.argv = argv;
      process.exitCode = undefined;
    }
  });
});
