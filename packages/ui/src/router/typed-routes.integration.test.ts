import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// The repo's TypeScript; its exports map hides the bin.
const TSC = createRequire(import.meta.url)
  .resolve('typescript/package.json')
  .replace(/package\.json$/, 'bin/tsc');
const FIXTURES = fileURLToPath(new URL('../../test/fixtures', import.meta.url));

// The fixture is a user project that registers its router. It resolves the package to dist, and
// to src through the `vibejs-source` condition: the router internals must not depend on `Register`.
it.each([
  'typed-routes/tsconfig.json',
  'typed-routes/tsconfig.source.json',
  'route-meta/tsconfig.json',
  'route-meta/tsconfig.source.json',
])(
  'type-checks the registered routes, the lazy page, 300 routes and a declared `meta` (%s)',
  (config) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [TSC, '-p', `${FIXTURES}/${config}`, '--extendedDiagnostics', '--pretty', 'false'],
      { encoding: 'utf8' },
    );
    expect(stderr).toBe('');
    expect(stdout).not.toContain('TS7022');
    expect(stdout).not.toContain('error TS');
    expect(status).toBe(0);
    // Reported, not gated.
    for (const line of stdout.split('\n')) {
      if (/^(Check time|Instantiations):/.test(line)) {
        process.stdout.write(`${config} ${line}\n`);
      }
    }
  },
);
