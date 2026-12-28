import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { runOn } from '../../test/rules.ts';

const APP = fileURLToPath(new URL('../../test/fixtures/rules-app/', import.meta.url));

it('reports nothing in an app without silent errors', async () => {
  const files = readdirSync(APP, { recursive: true, encoding: 'utf8' }).filter((file) =>
    /\.\w+$/.test(file),
  );
  expect(files.length).toBeGreaterThan(3);
  const app = Object.fromEntries(
    files.map((file) => [file, readFileSync(join(APP, file), 'utf8')]),
  );
  app['tsconfig.json'] = '{ "extends": "./tsconfig.options.json", "include": ["ui", "server"] }';
  expect(await runOn(app)).toMatchObject({ diagnostics: [], exceptions: 1 });
}, 60_000);
