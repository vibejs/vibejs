import { toJsonSchema } from '@valibot/to-json-schema';
import type { Route, RouteDef } from '@usevibejs/contract';

export type Json = Readonly<Record<string, unknown>>;
type Schema = Exclude<RouteDef['response'], { kind: 'raw' } | undefined>;
type Io = 'input' | 'output';

/** What a caller of each route can rely on, by `GET /api/users`. */
export type Contract = Readonly<Record<string, Json>>;

/** The key for what JSON Schema cannot express: the names of rules and types. */
export const RULES = 'x-rules';
/** The key of a schema that has no JSON Schema: the reason. */
export const UNKNOWN = 'x-unknown';
/** Marks a part as the server reads it, after its conversions, next to what the caller sends. */
export const PARSED = ' (parsed)';

const target = 'draft-2020-12';
const DIALECT = 'https://json-schema.org/draft/2020-12/schema';

export const isJson = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `json` with one more name under `RULES`. */
const withRules = (json: Json, ...names: string[]): Json => ({
  ...json,
  [RULES]: [...(Array.isArray(json[RULES]) ? json[RULES] : []), ...names],
});

// zod: what `toJSONSchema()` writes into the schema; everything else goes to `RULES`.
const ZOD_CHECKS = new Set([
  'less_than',
  'greater_than',
  'multiple_of',
  'number_format',
  'min_length',
  'max_length',
  'length_equals',
  'string_format',
]);
const ZOD_WRAPPERS = new Set([
  'any',
  'unknown',
  'optional',
  'nonoptional',
  'nullable',
  'default',
  'prefault',
  'readonly',
  'catch',
  'lazy',
  'pipe',
  'promise',
]);

interface ZodContext {
  zodSchema: {
    _zod: {
      def: { type: string; catchall?: unknown; checks?: { _zod: { def: { check: string } } }[] };
    };
  };
  jsonSchema: Record<string, unknown>;
}

/** The options of the converters that a schema brings along. */
const libraryOptions = {
  // zod
  unrepresentable: 'any',
  override({ zodSchema: { _zod: zod }, jsonSchema }: ZodContext) {
    const { type, catchall, checks = [] } = zod.def;
    // zod drops unknown fields, and says so only for the output.
    if (type === 'object' && !catchall) delete jsonSchema.additionalProperties;
    const empty = !Object.keys(jsonSchema).length && !ZOD_WRAPPERS.has(type);
    const names = checks
      .map(({ _zod: { def } }) => def.check)
      .filter((name) => empty || !ZOD_CHECKS.has(name));
    if (empty) names.unshift(type);
    if (names.length) Object.assign(jsonSchema, { [RULES]: names });
  },
  // arktype
  fallback: ({ base, code }: { base: Json; code: string }) => withRules(base, code),
};

/** The JSON Schema of `schema`, with a name for each rule that it cannot express. */
function convert(schema: Schema, io: Io): Json {
  const std = schema['~standard'];
  try {
    if (std.vendor === 'valibot') {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- valibot made it
      const own = schema as Parameters<typeof toJsonSchema>[0];
      const json = toJsonSchema(own, {
        target,
        typeMode: io,
        errorMode: 'ignore',
        overrideSchema: ({ errors, jsonSchema, valibotSchema }) =>
          errors
            ? withRules({ ...jsonSchema }, valibotSchema.type)
            : valibotSchema.type === 'loose_object'
              ? { ...jsonSchema, additionalProperties: {} }
              : undefined,
        overrideAction: ({ errors, jsonSchema, valibotAction }) =>
          errors && withRules({ ...jsonSchema }, valibotAction.type),
      });
      return { ...json };
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- optional in Standard JSON Schema
    const { jsonSchema } = std as { jsonSchema?: Record<Io, (options: object) => Json> };
    if (jsonSchema) return jsonSchema[io]({ target, libraryOptions });
    return { [UNKNOWN]: `${std.vendor} gives no JSON Schema` };
  } catch (error) {
    return { [UNKNOWN]: `${std.vendor}: ${String(error).split('\n', 1)[0]}` };
  }
}

/** Lists whose order means nothing. */
export const SETS: readonly string[] = ['required', 'enum', 'type', 'types'];

/** A copy whose keys, and the lists whose order means nothing, are sorted by code unit. */
function sorted(value: unknown, key = ''): unknown {
  if (Array.isArray(value)) {
    const items = value.map((item: unknown) => sorted(item));
    return SETS.includes(key) ? items.toSorted((a, b) => (String(a) < String(b) ? -1 : 1)) : items;
  }
  if (!isJson(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name, item]) => item !== undefined && !(name === '$schema' && item === DIALECT))
      .toSorted(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, item]) => [name, sorted(item, name)]),
  );
}

export const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

function describeRoute(route: Route, basePath: string): Json {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every route def is a RouteDef
  const def = route.def as RouteDef<`:${string}`>;
  const { access, errors, response } = def;
  const parts: Record<string, Json> = {};
  for (const part of ['params', 'query', 'headers', 'body'] as const) {
    const schema = def[part];
    if (!schema) continue;
    if (!('~standard' in schema)) {
      const { maxBytes, maxFiles, types } = schema;
      parts[part] = { maxBytes, maxFiles, types };
      continue;
    }
    parts[part] = convert(schema, 'input');
    // A rule after a conversion, such as the minimum of a number in the query, is only in here.
    const output = convert(schema, 'output');
    if (!same(parts[part], output)) parts[part + PARSED] = output;
  }
  return {
    access,
    ...(route.method !== 'GET' && {
      invalidates: route.invalidates.map((read) => `GET ${basePath}${read.path}`).toSorted(),
    }),
    ...parts,
    status: def.status ?? (response ? 200 : 204),
    ...(response && {
      response:
        '~standard' in response
          ? convert(response, 'output')
          : { contentType: response.contentType },
    }),
    errors,
  };
}

/** The contract that `routes`, by `GET /api/users`, give their callers. */
export function describeContract(
  routes: Readonly<Record<string, Route>>,
  basePath: string,
): Contract {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a copy of the same shape
  return sorted(
    Object.fromEntries(
      Object.entries(routes).map(([key, route]) => [key, describeRoute(route, basePath)]),
    ),
  ) as Contract;
}

/** Each part of a route that has no JSON Schema: `the body of POST /api/users` and the reason. */
export function unknownParts(contract: Contract): { part: string; reason: string }[] {
  return Object.entries(contract).flatMap(([route, entry]) =>
    Object.entries(entry).flatMap(([part, json]) =>
      isJson(json) && typeof json[UNKNOWN] === 'string' && !part.endsWith(PARSED)
        ? [{ part: `${part} of ${route}`, reason: json[UNKNOWN] }]
        : [],
    ),
  );
}
