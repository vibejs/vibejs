import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CheckDiagnostic } from '../output.ts';

/** The script block of a `.vibe` file: the tag, whose attributes can hold a `>`, and the code. */
const SCRIPT = /(<script\b(?:"[^"]*"|'[^']*'|[^>"'])*>)([\s\S]*?)<\/script>/;
/** Rules that ask whether, or how, a variable is used. The uses in the template are not in the script. */
const USE_RULES = /\((?:no-unused-vars|no-unassigned-vars|prefer-const|consistent-type-imports)\)$/;

interface Script {
  /** The `.vibe` file, relative to the project, with `/`. */
  file: string;
  source: string;
  start: number;
  code: string;
}

export function readScripts(root: string, files: readonly string[]): Script[] {
  return files.flatMap((path) => {
    const file = path.replaceAll('\\', '/');
    const source = readFileSync(join(root, file), 'utf8');
    const match = SCRIPT.exec(source);
    if (!match?.[2].trim()) return [];
    return [{ file, source, start: match.index + match[1].length, code: match[2] }];
  });
}

const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

/** Not `App.vibe.ts`: an import of `./App.vibe` in another copy would find that file. */
export const copyName = (file: string): string => `${file}.script.ts`;

/** The directories of the copies, below the output directory of the check. */
export const copies = (out: string): Record<'lint' | 'format', string> => ({
  lint: join(out, 'scripts/lint'),
  format: join(out, 'scripts/format'),
});

const MACROS = ['Props', 'Emits', 'Slots', 'Model', 'Expose', 'Options'];
/** In a script the macros are globals. Without a type, the rules with types skip what they return. */
const MACRO_TYPES = `import type * as tooling from '@usevibejs/ui/tooling';
declare global {
${MACROS.map((name) => `  const define${name}: typeof tooling.define${name};\n`).join('')}}
`;

/**
 * oxlint and oxfmt do not read `.vibe` files, so they get a copy of each script as a TypeScript
 * file, at the same path below another directory. The copy for oxlint has spaces in place of the
 * rest of the file, which keeps every position. The configs of the project are copied too, because
 * their globs are relative to them.
 */
export function writeScripts(root: string, out: string, scripts: readonly Script[]): void {
  const { lint, format } = copies(join(root, out));
  for (const { file, source, start, code } of scripts) {
    write(join(lint, copyName(file)), source.slice(0, start).replaceAll(/[^\r\n]/g, ' ') + code);
    write(join(format, copyName(file)), trimStart(code));
  }
  const configs = globSync('**/{.oxlintrc,.oxfmtrc}.{json,jsonc}', {
    cwd: root,
    exclude: ['**/node_modules/**', '**/dist/**', '.vibejs/**'],
  });
  for (const file of configs) {
    // `"extends": ["./base.json"]` stays relative to the original.
    const text = readFileSync(join(root, file), 'utf8').replaceAll(
      /("(?:extends|jsPlugins)"\s*:\s*\[)([^\]]*)/g,
      (_, key: string, list: string) =>
        key +
        list.replaceAll(/"(\.{1,2}\/[^"]*)"/g, (_path, path: string) =>
          JSON.stringify(join(root, dirname(file), path)),
        ),
    );
    write(join(file.includes('oxlint') ? lint : format, file), text);
  }
  write(join(lint, 'macros.d.ts'), MACRO_TYPES);
  // Rules with types resolve `./api.ts` in the copy to the file next to the original.
  const dirs = new Set(scripts.map(({ file }) => configDir(root, dirname(file))));
  for (const dir of dirs) {
    if (dir === undefined) continue;
    write(
      join(lint, dir, 'tsconfig.json'),
      JSON.stringify({
        extends: join(root, dir, 'tsconfig.json'),
        compilerOptions: {
          // `noEmit` replaces what a project with references needs. `tsBuildInfoFile` needs `incremental`.
          composite: false,
          incremental: true,
          emitDeclarationOnly: false,
          noEmit: true,
          rootDir: root,
          rootDirs: [root, lint],
        },
        files: [join(lint, 'macros.d.ts')],
        include: ['.'],
        references: [],
      }),
    );
  }
}

/** The directory of the closest `tsconfig.json`, from `dir` up to the project. */
function configDir(root: string, dir: string): string | undefined {
  if (existsSync(join(root, dir, 'tsconfig.json'))) return dir;
  return dir === '.' ? undefined : configDir(root, dirname(dir));
}

/** The code without the line break after the tag, as oxfmt writes the start of a file. */
const trimStart = (code: string) => code.replace(/^[ \t]*\r?\n/, '');

/** Puts the formatted copies back into the `.vibe` files. */
export function restoreScripts(root: string, out: string, scripts: readonly Script[]): void {
  for (const { file, source, start, code } of scripts) {
    const formatted = readFileSync(join(copies(join(root, out)).format, copyName(file)), 'utf8');
    if (formatted === trimStart(code)) continue;
    const eol = source.includes('\r\n') ? '\r\n' : '\n';
    const rest = source.slice(start + code.length);
    writeFileSync(join(root, file), `${source.slice(0, start)}${eol}${formatted}${rest}`);
  }
}

/**
 * Points the findings in the copies to the `.vibe` files. A variable that the template uses is not
 * unused, and one that it writes cannot be a `const`.
 */
export function inVibe(
  diagnostics: CheckDiagnostic[],
  scripts: readonly Script[],
): CheckDiagnostic[] {
  return diagnostics.flatMap((d) => {
    const file = d.file.replace(/\.script\.ts$/, '');
    const script = scripts.find((s) => s.file === file);
    if (!script) return d;
    if (USE_RULES.test(d.code)) {
      const name = /['`"]([\w$]+)['`"]/.exec(d.message)?.[1];
      const template = script.source.replace(script.code, '');
      // `<todo-item>` is `TodoItem`, and `v-focus` is `vFocus`.
      const camel = template.replaceAll(/-(\w)/g, (_, c: string) => c);
      const words = new Set(`${template} ${camel}`.toLowerCase().match(/[\w$]+/g));
      if (!name || words.has(name.toLowerCase())) return [];
    }
    const move = (text: string) => text.replace(d.file, file);
    return { ...d, file, loc: move(d.loc), message: move(d.message) };
  });
}
