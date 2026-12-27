// Compiles each snippet with both compilers and serves the output as modules of a Vite server.
import { fileURLToPath } from 'node:url';
import { compile } from '@usevibejs/compiler';
import type { Plugin } from 'vite';
import { compileScript, parse } from 'vue/compiler-sfc';
import { snippets } from './snippets/index.ts';

const ROOT = fileURLToPath(new URL('./.virtual', import.meta.url));
const COMPONENTS = 'virtual:components';

type Framework = 'vue' | 'vibe';
const names = Object.keys(snippets);

function toVue(source: string, id: string, ssr = false): string {
  const compilerOptions = { isCustomElement: (tag: string) => tag === 'my-element' };
  const { descriptor, errors } = parse(source.replaceAll("'framework'", "'vue'"), {
    filename: id,
    templateParseOptions: compilerOptions,
  });
  if (errors.length > 0) throw errors[0];
  const templateOptions = { ssr, ssrCssVars: [], compilerOptions };
  return compileScript(descriptor, { id, inlineTemplate: true, templateOptions }).content;
}

const toVibe = (source: string, filename: string) =>
  compile(source.replaceAll("'framework'", "'@usevibejs/ui'"), {
    filename,
    id: '00000000',
    dev: true,
  });

/** Whether Vue rejects a snippet when it compiles it. */
export function failsInVue(name: string): boolean {
  try {
    for (const source of Object.values(snippets[name].files)) toVue(source, 'App.vue');
    return false;
  } catch {
    return true;
  }
}

/** The codes that vibe.js reports for a snippet, or an empty list when it compiles. */
export const errorsOf = (name: string): string[] => [
  ...new Set(
    Object.entries(snippets[name].files).flatMap(([file, source]) =>
      toVibe(source, `${file}.vibe`).diagnostics.map((d) => d.code),
    ),
  ),
];

function componentsModule(): string {
  const entries = (framework: Framework) =>
    names
      .map((name, i) => ({ name, i }))
      .filter(({ name }) =>
        framework === 'vue' ? !failsInVue(name) : errorsOf(name).length === 0,
      );
  const frameworks: Framework[] = ['vue', 'vibe'];
  return [
    ...frameworks.flatMap((f) =>
      entries(f).map(({ i }) => `import ${f}${i} from '${ROOT}/${f}/${i}/App.ts';`),
    ),
    `export default {`,
    ...frameworks.map(
      (f) =>
        `${f}: {${entries(f)
          .map(({ name, i }) => `${JSON.stringify(name)}: ${f}${i}`)
          .join()}},`,
    ),
    `};`,
  ].join('\n');
}

export function conformance(): Plugin {
  return {
    name: 'conformance',
    enforce: 'pre',
    resolveId(id, importer = '') {
      if (id === COMPONENTS) return `\0${COMPONENTS}`;
      if (id.startsWith(ROOT)) return id;
      if (!importer.startsWith(ROOT)) return null;
      if (id === './log') return `${ROOT}/log.ts`;
      return id.endsWith('.sfc') ? importer.replace(/[^/]+$/, id.slice(2, -3) + 'ts') : null;
    },
    load(id, { ssr }: { ssr?: boolean | undefined } = {}) {
      if (id === `\0${COMPONENTS}`) return componentsModule();
      if (!id.startsWith(ROOT)) return null;
      if (id.endsWith('/log.ts')) {
        return ssr
          ? 'export const log = () => {};'
          : 'export const log = (...values) => globalThis.log(...values);';
      }
      const [framework, index, file] = id.slice(ROOT.length + 1, -3).split('/');
      const source = snippets[names[Number(index)]].files[file];
      return framework === 'vue' ? toVue(source, id, ssr) : toVibe(source, `${file}.vibe`).code;
    },
  };
}
