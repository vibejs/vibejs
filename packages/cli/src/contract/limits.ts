import type { Route } from '@usevibejs/contract';
import { parseSync } from 'oxc-parser';
import { vibeError } from '../errors.gen.ts';
import type { Finding } from '../rules/engine.ts';
import { isJson, PARSED, RULES, type Contract, type Json } from './describe.ts';

type Kind = 'text' | 'list' | 'number' | 'any' | 'fields';
interface Open {
  /** `items`, `*`: the way to the part inside of the body. */
  path: string[];
  kind: Kind;
}

/** Formats that have a length of their own. */
const SHORT =
  /^(?:date|time|date-time|duration|uuid|guid|ulid|xid|ksuid|cuid2?|nanoid|ipv[46]|cidrv[46]|mac|e164)$/;
/**
 * Rules that JSON Schema cannot describe and that refuse nothing for its size. A brand is not one of
 * them: it marks an id, which the server looks up and does not store as it is.
 */
const NO_LIMIT_IN =
  /^(?:trim(?:_start|_end)?|to_(?:lower|upper)_case|normalize|overwrite|metadata|flavor|readonly|description|title)$/;
/** `z.int()` gives the largest integer that a number can hold as its limits. */
const limit = (value: unknown): value is number =>
  typeof value === 'number' && Math.abs(value) < Number.MAX_SAFE_INTEGER;
/** Whether a pattern that covers the whole text lets only texts up to some length through. */
const isShort = (pattern: unknown): boolean =>
  typeof pattern === 'string' &&
  /^\^.*\$$/.test(pattern) &&
  !/[*+]|\{\d*,\}/.test(pattern.replaceAll(/\\.|\[(?:\\.|[^\]])*\]/g, 'x'));

/** The parts of `schema` that take a text, a list or a number of any size, or anything at all. */
function openParts(schema: Json): Open[] {
  const defs = isJson(schema.$defs) ? schema.$defs : {};
  const seen = new Set<unknown>();
  const found: Open[] = [];

  const walk = (json: unknown, path: string[]): void => {
    if (!isJson(json) || seen.has(json)) return;
    seen.add(json);
    if (typeof json.$ref === 'string') walk(defs[json.$ref.replace('#/$defs/', '')], path);
    const options = [json.anyOf, json.oneOf, json.allOf].find(Array.isArray);
    if (options) {
      // Each part of `allOf` can hold the limit of the others.
      const all: Open[][] = options.map((option) => openPartsAt(option, path));
      found.push(...(json.allOf ? all[0].filter((o) => all.every((p) => has(p, o))) : all.flat()));
      return;
    }
    // What the schema library cannot describe, such as `v.check()`, can be the limit.
    if (json.$ref !== undefined || json.enum || 'const' in json) return;
    if ([json[RULES]].flat().some((rule) => typeof rule === 'string' && !NO_LIMIT_IN.test(rule)))
      return;
    const types = [json.type].flat();
    if (
      !Object.keys(json).some(
        (key) => !/^(?:default|title|description|examples|x-rules)$/.test(key),
      )
    ) {
      found.push({ path, kind: 'any' });
    }
    if (types.includes('string')) {
      const hasLimit =
        limit(json.maxLength) || isShort(json.pattern) || SHORT.test(String(json.format));
      if (!hasLimit) found.push({ path, kind: 'text' });
    }
    if (types.includes('number') || types.includes('integer')) {
      const hasLimits =
        (limit(json.minimum) || limit(json.exclusiveMinimum)) &&
        (limit(json.maximum) || limit(json.exclusiveMaximum));
      if (!hasLimits) found.push({ path, kind: 'number' });
    }
    if (types.includes('array')) {
      if (json.items && !limit(json.maxItems)) found.push({ path, kind: 'list' });
      walk(json.items, [...path, 'items']);
    }
    if (types.includes('object')) {
      const rest = json.additionalProperties;
      if (json.propertyNames) {
        if (!limit(json.maxProperties)) found.push({ path, kind: 'list' });
        walk(rest, [...path, '*']);
      } else if (rest === true || (isJson(rest) && !Object.keys(rest).length)) {
        found.push({ path, kind: 'fields' });
      }
      for (const [name, part] of Object.entries(isJson(json.properties) ? json.properties : {})) {
        walk(part, [...path, name]);
      }
    }
  };
  const openPartsAt = (json: unknown, path: string[]): Open[] => {
    const at = found.length;
    walk(json, path);
    return found.splice(at);
  };
  walk(schema, []);
  return found;
}
const has = (list: Open[], { path, kind }: Open) =>
  list.some((o) => o.kind === kind && o.path.join('.') === path.join('.'));

/** What to say about a part that a client fills, and about one that it only reads. */
const PROBLEMS: Record<Kind, [what: string, harm: string, fix: string]> = {
  text: [
    'takes a text of any length',
    'One request can bring a million characters, which the server then reads, stores and sends to others',
    'Give it a largest length: `v.pipe(v.string(), v.maxLength(500))` or `z.string().max(500)`',
  ],
  list: [
    'takes any number of entries',
    'One request can send many thousands, and the server works through all of them',
    'Give it a largest length: `v.pipe(v.array(Item), v.maxLength(100))` or `z.array(Item).max(100)`',
  ],
  number: [
    'takes any number',
    'A price of -5 or a quantity of a billion is accepted and stored',
    'Give it both ends: `v.pipe(v.number(), v.minValue(0), v.maxValue(1000))` or `z.number().min(0).max(1000)`',
  ],
  any: [
    'takes anything',
    'The client decides what your code gets, and the types say nothing about it',
    'Describe the value, as in `v.object({ name: v.pipe(v.string(), v.maxLength(200)) })`',
  ],
  fields: [
    'takes fields that the schema does not name',
    'A client can add `ownerId` or `role`, and code such as `{ ...input }` stores it',
    'Use `v.object()` or `z.object()`, which remove every other field',
  ],
};
const LEAK =
  'The server then answers with every field that the handler returns, such as the hash of a password';
const ANSWERS: Partial<Record<Kind, [what: string, harm: string, fix: string]>> = {
  any: [
    'can hold anything',
    LEAK,
    'Name the fields that the client needs, as in `v.object({ id: v.string(), name: v.string() })`',
  ],
  fields: [
    'can hold fields that the schema does not name',
    LEAK,
    'Use `v.object()` or `z.object()`, which remove every other field',
  ],
};

interface Node {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}
const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && 'type' in value;
const nodes = (value: unknown): Node[] => [value].flat().filter(isNode);
const nameOf = (value: unknown): unknown =>
  isNode(value) ? (value.name ?? value.value) : undefined;

/** Whether `callee` is `name` or `c.name`. */
const calls = (callee: unknown, name: string) =>
  isNode(callee) && nameOf(callee.property ?? callee) === name;

/** Finds the code of a route, and of a field in its schemas, in the files with contracts. */
function places(texts: ReadonlyMap<string, string>) {
  const consts = new Map<unknown, { file: string; value: Node }>();
  const routes: { file: string; path: unknown; name: unknown; def: Node }[] = [];
  const read = (node: unknown, file: string): void => {
    if (Array.isArray(node)) for (const item of node) read(item, file);
    if (!isNode(node)) return;
    if (node.type === 'VariableDeclarator' && isNode(node.init)) {
      consts.set(nameOf(node.id), { file, value: node.init });
    }
    if (node.type === 'CallExpression' && calls(node.callee, 'defineContract')) {
      const [prefix, list] = [0, 1].map((i) => nodes(node.arguments).at(i));
      for (const { key, value } of nodes(list?.properties)) {
        const given = isNode(value) ? nodes(value.arguments) : [];
        const path = given.at(0);
        const def = given.at(1);
        const own = nameOf(path);
        const full = `${String(nameOf(prefix))}${own === '/' ? '' : String(own)}`;
        if (def) routes.push({ file, path: full, name: nameOf(key), def });
      }
    }
    for (const value of Object.values(node)) read(value, file);
  };
  for (const [file, text] of texts) read(parseSync(file, text, { lang: 'ts' }).program, file);

  type Place = { file: string; node: Node };
  /** The property `name` in the schema `at`, through calls and through variables. */
  function property({ file, node }: Place, name: string, depth = 0): Place | undefined {
    if (depth > 20) return undefined;
    const next = (child: Node) => property({ file, node: child }, name, depth + 1);
    if (node.type === 'Identifier') {
      const found = consts.get(node.name);
      return found && property({ file: found.file, node: found.value }, name, depth + 1);
    }
    if (node.type === 'ObjectExpression') {
      const all = nodes(node.properties);
      const own = all.find((p) => nameOf(p.key) === name);
      if (own) return { file, node: own };
      return all
        .filter((p) => p.type === 'SpreadElement')
        .map((p) => next(nodes(p.argument)[0]))
        .find(Boolean);
    }
    // `v.partial(Todo)`, `Todo.extend({ … })`, `Todo.entries`
    const parts = [...nodes(node.arguments), ...nodes(node.callee), ...nodes(node.object)];
    return parts.map(next).find(Boolean);
  }

  return (route: Route, part: string, path: string[]): Place | undefined => {
    const found = routes.find((r) => r.path === route.path && r.name === route.name);
    if (!found) return undefined;
    let at = property({ file: found.file, node: found.def }, part);
    let value = at;
    for (const name of path.filter((step) => step !== 'items' && step !== '*')) {
      const next = value && property({ file: value.file, node: nodes(value.node.value)[0] }, name);
      if (!next) break;
      at = value = next;
    }
    // The schema may have a name, and its limit belongs where it is declared.
    const schema = nodes(value?.node.value).at(0);
    const declared = schema?.type === 'Identifier' ? consts.get(schema.name) : undefined;
    return declared ? { file: declared.file, node: declared.value } : at;
  };
}

export interface LimitFinding extends Finding {
  /** `undefined` for a contract that is not in a file of the project. */
  file: string | undefined;
}

/** VIBE8716: the parts of the contract that take a value of any size, or anything at all. */
export function checkLimits(
  contract: Contract,
  routes: Readonly<Record<string, Route>>,
  texts: ReadonlyMap<string, string>,
): LimitFinding[] {
  const found = new Map<string, LimitFinding>();
  let find: ReturnType<typeof places> | undefined;
  for (const [route, entry] of Object.entries(contract)) {
    for (const part of ['body', 'response']) {
      const json = entry[part];
      if (!isJson(json)) continue;
      const parsed = entry[part + PARSED];
      const after = isJson(parsed) ? openParts(parsed) : undefined;
      for (const open of openParts(json)) {
        const words = part === 'body' ? PROBLEMS[open.kind] : ANSWERS[open.kind];
        // A rule that comes after a conversion is only in the parsed schema.
        if (!words || (after && !has(after, open))) continue;
        const [what, harm, fix] = words;
        const name = [part === 'body' ? 'body' : 'answer', ...open.path]
          .join('.')
          .replaceAll('.items', '[]');
        const error = vibeError('VIBE8716', {
          problem: `\`${name}\` of ${route} ${what}.`,
          harm,
          fix,
        });
        const place = (find ??= places(texts))(routes[route], part, open.path);
        const { start = 0, end = 0 } = place?.node ?? {};
        // Several routes share a schema; one message is enough.
        const key = place ? `${place.file}:${start}:${open.kind}` : `${route} ${name}`;
        if (!found.has(key)) found.set(key, { file: place?.file, start, end, error });
      }
    }
  }
  return [...found.values()];
}
