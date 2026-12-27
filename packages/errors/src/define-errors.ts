import { DOCS_BASE } from './docs-base.gen.ts';
import { VibeError, type ErrorCode } from './vibe-error.ts';

type Args = Readonly<Record<string, string | number>>;

export type ErrorTable = {
  readonly [code: ErrorCode]: readonly [message: string, ...fixes: string[]];
};

export type Placeholders<S> = S extends `${string}{${infer P}}${infer R}`
  ? P | Placeholders<R>
  : never;

export type VibeErrorFactory<T extends ErrorTable> = <C extends keyof T & ErrorCode>(
  code: C,
  ...rest: [Placeholders<T[C][number]>] extends [never]
    ? [args?: undefined, options?: ErrorOptions]
    : [args: Record<Placeholders<T[C][number]>, string | number>, options?: ErrorOptions]
) => VibeError;

/** The docs page of a code; non-empty args become the query the page renders the message from. */
export function docsUrl(code: ErrorCode, args: Args = {}): string {
  // Not `query.size`: Safari 16.4-16.x and Chrome 111-112 (Vite 8 baseline) lack it.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- numbers convert like strings
  const query = new URLSearchParams(args as Record<string, string>).toString();
  return DOCS_BASE + code + (query && `?${query}`);
}

/** The full error of a catalog entry: message, fixes, the `explain` command and the docs URL. */
export function formatError(
  code: ErrorCode,
  entry: readonly string[],
  args: Args,
  options?: ErrorOptions,
): VibeError {
  const [message, ...fixes] = entry.map((text) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(args[key])),
  );
  const docs = docsUrl(code);
  const lines = [
    `[${code}] ${message}`,
    ...fixes.map((fix) => `  Fix: ${fix}`),
    `  Explain: vibejs explain ${code}`,
    `  Docs: ${docs}`,
  ];
  return new VibeError({ code, message: lines.join('\n'), fixes, docs, args }, options);
}

/**
 * Creates the typed `vibeError()` of a package that ships to the browser. `load()` gives the table
 * together with `formatError`, so a prod build that loads nothing drops both. The message is then
 * only the code and the docs URL with the encoded args.
 */
export function createErrors<T extends ErrorTable>(
  load: () => readonly [table: T, format: typeof formatError] | undefined,
): VibeErrorFactory<T> {
  const create = (code: ErrorCode, args: Args = {}, options?: ErrorOptions): VibeError => {
    const [table, format] = load() ?? [];
    const entry: readonly string[] | undefined = table?.[code];
    if (entry && format) return format(code, entry, args, options);
    const docs = docsUrl(code, args);
    return new VibeError({ code, message: `[${code}] ${docs}`, fixes: [], docs, args }, options);
  };
  return create;
}

/** Creates the typed `vibeError()` of a package. */
export function defineErrors<T extends ErrorTable>(load: () => T | undefined): VibeErrorFactory<T> {
  return createErrors(() => {
    const table = load();
    return table && [table, formatError];
  });
}
