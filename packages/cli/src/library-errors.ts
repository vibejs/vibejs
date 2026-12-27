import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CATALOG, type CatalogEntry } from './catalog.gen.ts';
import { installed } from './project.ts';

const isText = (value: unknown): value is string => typeof value === 'string';

/** The entry of `code` in the errors file of `library`, or none when a part is missing. */
function toEntry(library: string, code: string, value: unknown): CatalogEntry[] {
  const { title, message, fixes, docs, body = '' }: Record<string, unknown> = Object(value);
  const complete = isText(title) && isText(message) && isText(docs) && isText(body);
  if (!complete || !Array.isArray(fixes) || !fixes.every(isText)) return [];
  return [{ code, package: library, title, message, fixes, body, docs, retired: false }];
}

/** The errors file that the `vibejs.errors` field of the package in `dir` names. */
function readErrors(dir: string): Record<string, unknown> {
  try {
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    return JSON.parse(readFileSync(join(dir, manifest.vibejs.errors), 'utf8'));
  } catch {
    // No field, or a broken package: `vibejs explain` then does not know the code (VIBE8008).
    return {};
  }
}

/** The catalog of vibe.js, then the codes that the installed libraries of the project register. */
export function projectCatalog(root: string | undefined): readonly CatalogEntry[] {
  const libraries = root === undefined ? [] : installed(root);
  return [
    ...CATALOG,
    ...libraries.flatMap(({ name, dir }) =>
      Object.entries(readErrors(dir)).flatMap(([code, value]) => toEntry(name, code, value)),
    ),
  ];
}
