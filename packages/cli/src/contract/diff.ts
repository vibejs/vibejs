import {
  isJson,
  PARSED,
  RULES,
  same,
  SETS,
  UNKNOWN,
  type Contract,
  type Json,
} from './describe.ts';

/** What a change means for the callers of the API. */
type Effect = 'looser' | 'stricter' | 'changed';
type Say = (effect: Effect, text: string) => void;

/** Limits that accept more when they grow, and limits that accept less. */
const MAXIMA = ['maximum', 'exclusiveMaximum', 'maxLength', 'maxItems', 'maxProperties'].concat(
  'maxBytes',
  'maxFiles',
);
const MINIMA = ['minimum', 'exclusiveMinimum', 'minLength', 'minItems', 'minProperties'];
/** They tell about a value and accept or refuse none. */
const NOTES = ['default', 'title', 'description', 'examples', 'deprecated', UNKNOWN];
/** Compared on their own, not as keywords. */
const STRUCTURE = ['properties', 'required', '$defs', '$ref'];

const list = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value === undefined ? [] : [value];
const keys = (...records: Json[]) =>
  [...new Set(records.flatMap((r) => Object.keys(r)))].toSorted();
const own = (record: Json, key: string): unknown =>
  Object.hasOwn(record, key) ? record[key] : undefined;
const text = (value: unknown): string => {
  const json = JSON.stringify(value ?? null);
  return json.length > 60 ? `${json.slice(0, 57)}...` : json;
};
/** The items of `a` that `b` lacks; an item that is there twice counts twice. */
function without(a: unknown[], b: unknown[]): unknown[] {
  const rest = b.map((item) => JSON.stringify(item));
  return a.filter((item) => {
    const at = rest.indexOf(JSON.stringify(item));
    if (at >= 0) rest.splice(at, 1);
    return at < 0;
  });
}

/** `schema` with its `$ref` into `root` replaced by the definition. */
function resolve(schema: Json, root: Json): Json {
  const { $ref, ...rest } = schema;
  if (typeof $ref !== 'string') return schema;
  const name = /^#\/\$defs\/(.+)$/.exec($ref)?.[1];
  const defs = isJson(root.$defs) ? root.$defs : {};
  const found = name === undefined ? root : own(defs, name);
  return isJson(found) ? resolve({ ...found, ...rest }, root) : schema;
}

/** Says how the JSON Schema at `at` changed; `$ref` is resolved in the roots. */
function compareSchemas(before: Json, after: Json, at: string, say: Say): void {
  // A recursive schema comes back to the same pair.
  const seen = new Set<string>();

  const walk = (left: Json, right: Json, path: string): void => {
    if (left.$ref !== undefined && right.$ref !== undefined) {
      const pair = `${text(left.$ref)} ${text(right.$ref)}`;
      if (seen.has(pair)) return;
      seen.add(pair);
    }
    const a = resolve(left, before);
    const b = resolve(right, after);
    const [aOptions, bOptions] = [a, b].map((s) => s.anyOf ?? s.oneOf);
    if (list(aOptions).length !== list(bOptions).length) {
      // A schema without alternatives is the only one of its own: `string` became `string | null`.
      const [from, to] = [list(aOptions ?? a), list(bOptions ?? b)];
      for (const item of without(to, from)) say('looser', `${path} accepts ${text(item)} too`);
      for (const item of without(from, to)) say('stricter', `${path} accepts no ${text(item)} now`);
      return;
    }
    const [aProps, bProps] = [a, b].map((s) => (isJson(s.properties) ? s.properties : {}));
    for (const name of keys(aProps, bProps)) {
      const field = `${path}.${name}`;
      const [was, is] = [a, b].map((s) => list(s.required).includes(name));
      const [x, y] = [own(aProps, name), own(bProps, name)];
      if (y === undefined) say('changed', `${field} is gone`);
      else if (x === undefined) {
        say(is ? 'stricter' : 'looser', `${field} is new and ${is ? 'required' : 'optional'}`);
      } else {
        if (was !== is)
          say(is ? 'stricter' : 'looser', `${field} is ${is ? 'required' : 'optional'} now`);
        if (isJson(x) && isJson(y)) walk(x, y, field);
        else if (x !== y) say('changed', `${field} is ${text(y)} now, was ${text(x)}`);
      }
    }
    for (const key of keys(a, b)) {
      if (!STRUCTURE.includes(key)) compareKeyword(key, a[key], b[key], path);
    }
  };

  const compareKeyword = (key: string, a: unknown, b: unknown, path: string): void => {
    const nested =
      key === 'items' ? `${path}[]` : key === 'additionalProperties' ? `${path}.*` : '';
    if (nested && isJson(a) && isJson(b)) return walk(a, b, nested);
    const [from, to] = [list(a), list(b)];
    // `anyOf`, `allOf` and `prefixItems`
    if (Array.isArray(a) && from.length === to.length && from.every(isJson) && to.every(isJson)) {
      return from.forEach((item, i) => walk(item, to[i], `${path} (${key} ${i + 1})`));
    }
    if (same(a, b)) return undefined;
    if (key === RULES) {
      for (const name of without(from, to)) say('looser', `${path}: rule ${text(name)} is gone`);
      for (const name of without(to, from)) say('stricter', `${path}: rule ${text(name)} is new`);
    } else if (NOTES.includes(key)) {
      say('changed', `${path}: ${key} is ${text(b)} now, was ${text(a)}`);
    } else if (b === undefined) say('looser', `${path}: ${key} ${text(a)} is gone`);
    else if (a === undefined) say('stricter', `${path}: ${key} ${text(b)} is new`);
    else say(direction(key, a, b), `${path}: ${key} is ${text(b)} now, was ${text(a)}`);
  };

  walk(before, after, at);
}

/** Whether the new value of a keyword accepts more or less. */
function direction(key: string, a: unknown, b: unknown): Effect {
  if (typeof a === 'number' && typeof b === 'number') {
    if (MAXIMA.includes(key)) return b > a ? 'looser' : 'stricter';
    if (MINIMA.includes(key)) return b < a ? 'looser' : 'stricter';
  }
  if (SETS.includes(key)) {
    if (!without(list(a), list(b)).length) return 'looser';
    if (!without(list(b), list(a)).length) return 'stricter';
  }
  return 'changed';
}

const isPublic = (access: unknown) => access === 'public';

function compareRoute(a: Json, b: Json, say: Say): void {
  if (a.access !== b.access) {
    if (isPublic(b.access)) say('looser', `everyone may call it now, was access ${text(a.access)}`);
    else
      say(
        isPublic(a.access) ? 'stricter' : 'changed',
        `access is ${text(b.access)} now, was ${text(a.access)}`,
      );
  }
  for (const read of without(list(a.invalidates), list(b.invalidates)))
    say('changed', `it no longer makes ${String(read)} stale`);
  for (const read of without(list(b.invalidates), list(a.invalidates)))
    say('changed', `it makes ${String(read)} stale now`);
  if (a.status !== b.status)
    say('changed', `it answers ${text(b.status)} now, was ${text(a.status)}`);
  const [aErrors, bErrors] = [a, b].map((r) => (isJson(r.errors) ? r.errors : {}));
  for (const code of keys(aErrors, bErrors)) {
    const [was, is] = [own(aErrors, code), own(bErrors, code)];
    if (is === undefined) say('changed', `the error ${code} is gone`);
    else if (was === undefined) say('changed', `the error ${code} (${text(is)}) is new`);
    else if (was !== is) say('changed', `the error ${code} is ${text(is)} now, was ${text(was)}`);
  }
  const told = new Set<string>();
  for (const part of keys(a, b)) {
    if (['access', 'invalidates', 'status', 'errors'].includes(part)) continue;
    // Without an entry of its own, the parsed part is the same as what the caller sends.
    const base = part.replace(PARSED, '');
    const [x, y] = [a[part] ?? a[base], b[part] ?? b[base]];
    const tell: Say = (effect, what) => {
      if (told.has(what.replace(PARSED, ''))) return;
      told.add(what);
      // What the server answers is neither looser nor stricter for the caller.
      say(part === 'response' ? 'changed' : effect, what);
    };
    if (isJson(x) && isJson(y)) compareSchemas(x, y, part, tell);
    else if (part !== base) continue;
    else if (isJson(x)) tell('looser', `the ${part} is not in the contract any more`);
    else tell('stricter', `the ${part} is new`);
  }
}

/** The routes that needed a login before and are open to everyone now. */
export const newlyPublic = (before: Contract, after: Contract): string[] =>
  keys(before).filter((route) => {
    const [a, b] = [own(before, route), own(after, route)];
    return isJson(a) && isJson(b) && !isPublic(a.access) && isPublic(b.access);
  });

/** Says in one line each what became looser or stricter for the callers. */
export function compareContracts(before: Contract, after: Contract): string[] {
  return keys(before, after).flatMap((route) => {
    const [a, b] = [own(before, route), own(after, route)];
    if (!isJson(b)) return [`stricter: ${route} is gone`];
    if (!isJson(a)) return [`looser: ${route} is new, with access ${text(b.access)}`];
    if (same(a, b)) return [];
    const lines: string[] = [];
    compareRoute(a, b, (effect, what) => lines.push(`${effect}: ${route}: ${what}`));
    // A difference that has no words here, such as in a definition that nothing uses.
    return lines.length ? lines : [`changed: ${route}: see the file`];
  });
}
