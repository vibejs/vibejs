import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const template = (file: string) =>
  readFileSync(new URL(`templates/fullstack/${file}`, import.meta.url), 'utf8');
const json = (file: string) => JSON.parse(template(file));

/** The repo's `catalog` versions. */
function catalog(): Record<string, string> {
  const yaml = readFileSync(new URL('../../pnpm-workspace.yaml', import.meta.url), 'utf8');
  const versions: Record<string, string> = {};
  let section = '';
  for (const line of yaml.split(/\r?\n/)) {
    if (!line.startsWith(' ')) section = line;
    const entry = /^ +'?([^':]+)'?: (\S+)$/.exec(line);
    if (entry && section === 'catalog:') versions[entry[1]] = entry[2];
  }
  return versions;
}

it('pins the third-party tools to the repo catalog, with a stable TypeScript', () => {
  const { dependencies, devDependencies, engines } = json('package.json');
  const pins = catalog();
  expect(pins.typescript).toMatch(/^\d+\.\d+\.\d+$/);
  for (const [name, spec] of Object.entries({ ...dependencies, ...devDependencies })) {
    const expected = name.startsWith('@usevibejs/') ? '0.0.0-template' : pins[name];
    expect([name, spec]).toEqual([name, expected]);
  }
  expect(engines).toEqual({ node: '^24.15.0 || >=26' });
});

it('excludes only the vibe.js packages from the release age gate', () => {
  expect(template('pnpm-workspace.yaml')).toBe(
    "minimumReleaseAgeExclude:\n  - '@usevibejs/*'\n  - create-vibejs\n",
  );
});

it('has the CONTRACTS C6 ui tsconfig and a decorator-enabled server tsconfig', () => {
  expect(json('ui/tsconfig.json')).toEqual({
    extends: '../tsconfig.base.json',
    compilerOptions: {
      lib: ['es2024', 'dom'],
      types: ['vite/client'],
      verbatimModuleSyntax: true,
      noEmit: true,
    },
    contentMappers: [{ package: '@usevibejs/language-tools', extensions: ['.vibe'] }],
    include: ['src'],
    references: [{ path: '../contracts' }],
  });
  const server = json('server/tsconfig.json');
  expect(server.compilerOptions.experimentalDecorators).toBe(true);
  expect(template('server/tsconfig.json')).not.toContain('emitDecoratorMetadata');
});

it('keeps the 100% coverage opt-in commented and lists the covered files', () => {
  const config = template('vitest.config.ts');
  expect(config).toContain('\n      // thresholds: { 100: true, perFile: true },\n');
  expect(config).toContain(
    "include: ['ui/src/**/*.{ts,vibe}', 'server/src/**/*.ts', 'contracts/src/**/*.ts'],",
  );
});

it('gives JSON from outside no type, in each project', () => {
  expect(json('tsconfig.base.json').files).toEqual(['json.d.ts']);
  for (const project of ['contracts', 'server', 'ui']) {
    // Its own `files` would replace those of the base.
    expect(json(`${project}/tsconfig.json`)).not.toHaveProperty('files');
  }
  expect(template('json.d.ts')).toContain('json(): Promise<unknown>;');
});

it('forbids server imports in ui code, and process.env in server code', () => {
  const lint = json('.oxlintrc.json');
  const ui = lint.overrides.find((o: { files: string[] }) => o.files.includes('ui/**'));
  const [, { paths, patterns }] = ui.rules['eslint/no-restricted-imports'];
  expect(paths.map((p: { name: string }) => p.name)).toEqual(['@usevibejs/server']);
  expect(patterns[0].group).toContain('@usevibejs/server/*');
  const server = lint.overrides.find((o: { files: string[] }) => o.files.includes('server/src/**'));
  expect(server.rules).toEqual({ 'node/no-process-env': 'error' });
  expect(template('server/src/main.ts')).not.toContain('process.env');
});

it('lints with types, and has the package that does it', () => {
  const lint = json('.oxlintrc.json');
  expect(lint.options).toEqual({ typeAware: true });
  expect(Object.keys(lint.rules)).toEqual(
    expect.arrayContaining(['typescript/no-floating-promises', 'typescript/no-misused-promises']),
  );
  expect(json('package.json').devDependencies).toHaveProperty('oxlint-tsgolint');
});
