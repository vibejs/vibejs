import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runRules } from '../src/rules/engine.ts';

const MODULES = fileURLToPath(new URL('../node_modules/', import.meta.url));
const MAPPER = fileURLToPath(new URL('../../language-tools/src/server.ts', import.meta.url));

/** The snippets for other rules leave out the labels of their fields. */
const UNNAMED = 'VIBE8724';

export type RuleRun = Awaited<ReturnType<typeof runRules>>;

/** Runs the rules on a new project with `files`; the content mapper runs from its sources. */
export async function runOn(files: Record<string, string>): Promise<RuleRun> {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'vibejs-rules-')));
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write(
    'node_modules/@usevibejs/language-tools/package.json',
    JSON.stringify({
      name: '@usevibejs/language-tools',
      version: '0.0.0',
      typescript: {
        contentMapper: {
          compilerOptions: [],
          dynamicConfig: false,
          exec: [process.execPath, '--conditions=vibejs-source', MAPPER],
        },
      },
    }),
  );
  for (const pkg of [
    'typescript',
    'zod',
    '@usevibejs/ui',
    '@usevibejs/compiler',
    '@usevibejs/contract',
    '@usevibejs/server',
  ]) {
    symlinkSync(realpathSync(join(MODULES, pkg)), join(root, 'node_modules', pkg), 'junction');
  }
  write('package.json', '{ "type": "module" }');
  write('tsconfig.json', '{ "extends": "./tsconfig.options.json", "include": ["src"] }');
  write(
    'tsconfig.options.json',
    JSON.stringify({
      compilerOptions: {
        target: 'es2024',
        lib: ['es2024', 'dom', 'dom.iterable'],
        module: 'esnext',
        moduleResolution: 'bundler',
        customConditions: ['vibejs-source'],
        experimentalDecorators: true,
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        types: [],
        allowImportingTsExtensions: true,
      },
      contentMappers: [{ package: '@usevibejs/language-tools', extensions: ['.vibe'] }],
    }),
  );
  for (const [path, text] of Object.entries(files)) write(path, text);
  try {
    return await runRules(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Runs the rules once on all `cases`, each a file named by its title, over the shared `files`.
 * Returns the locations reported in a case, and those marked in it with a comment `!VIBE####`. Only
 * the codes that some case marks count: the code of a case can be wrong for another rule.
 */
export async function runCases(
  extension: '.ts' | '.test.ts' | '.vibe',
  cases: Record<string, string>,
  files: Record<string, string>,
  wrap: (source: string) => string,
): Promise<(title: string) => { reported: string[]; marked: string[] }> {
  const titles = Object.keys(cases);
  const path = (title: string) => `src/case${titles.indexOf(title)}${extension}`;
  const sources = new Map(titles.map((title) => [title, wrap(cases[title])]));
  const codes = Object.values(cases)
    .join()
    .match(/(?<=\/\*!)VIBE\d+/g)!;
  const { diagnostics } = await runOn({
    ...files,
    ...Object.fromEntries(titles.map((title) => [path(title), sources.get(title)!])),
  });
  return (title) => ({
    reported: diagnostics
      .filter((d) => d.file === path(title) && codes.includes(d.code))
      .map((d) => `${d.code} ${d.range.start.line}:${d.range.start.character}`),
    marked: sources
      .get(title)!
      .split('\n')
      .flatMap((text, line) =>
        [...text.matchAll(/\/\*!(VIBE\d+)\*\//g)].map(
          ({ 0: mark, 1: code, index }) => `${code} ${line}:${index + mark.length}`,
        ),
      ),
  });
}

/**
 * The source of each finding of `code` in src/App.vibe, a component with `script` and `body`.
 * Findings of other codes fail.
 */
export async function reportedIn(
  code: string,
  script: string,
  body: string,
  files: Record<string, string> = {},
): Promise<string[]> {
  const text = `<script setup lang="ts">\n${script}\n</script>\n<template>\n${body}\n</template>\n`;
  const { diagnostics } = await runOn({ ...files, 'src/App.vibe': text });
  const lines = text.split('\n');
  const found = diagnostics.filter((d) => d.code === code || d.code !== UNNAMED);
  return found.map((d) => {
    const { start, end } = d.range;
    if (d.code !== code || d.file !== 'src/App.vibe') return `${d.code} ${d.loc} ${d.message}`;
    const [first] = lines.slice(start.line, start.line + 1);
    return first.slice(start.character, end.line === start.line ? end.character : undefined);
  });
}
