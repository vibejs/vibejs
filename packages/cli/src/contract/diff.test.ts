import { defineContract, get, post, type RouteDef } from '@usevibejs/contract';
import { type } from 'arktype';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { describeContract } from './describe.ts';
import { compareContracts } from './diff.ts';

type Schema = NonNullable<RouteDef['query']>;
type Def = Partial<RouteDef>;

/** The contract of `POST /api/a` with `def`. */
function change(def: Def) {
  const { add } = defineContract('/a', {
    add: post('/', { access: 'public', invalidates: [], ...(def as object) }),
  });
  return describeContract({ 'POST /api/a': add }, '/api');
}
const compare = (before: Def, after: Def) =>
  compareContracts(change(before), change(after)).map((line) => line.replace(' POST /api/a:', ''));
const body = (before: Schema, after: Schema) => compare({ body: before }, { body: after });

const max = (n: number) => v.object({ a: v.pipe(v.string(), v.maxLength(n)) });
const min = (n: number) => v.object({ a: v.pipe(v.string(), v.minLength(n)) });

/** Lists and optional fields with a limit; `page` is a number in the query. */
const paged = (last: number) =>
  v.object({
    page: v.pipe(v.string(), v.transform(Number), v.number(), v.maxValue(last)),
    size: v.optional(v.pipe(v.string(), v.maxLength(last))),
  });

/** A tree of nodes with a `leaf`. */
function tree(leaf: v.GenericSchema): v.GenericSchema {
  const node: v.GenericSchema = v.object({ leaf, children: v.array(v.lazy(() => node)) });
  return node;
}

/** The same with zod, which points to the whole schema with `#`. */
function zodTree(leaf: z.ZodType): z.ZodType {
  const node: z.ZodType = z.object({ leaf, next: z.lazy(() => node).optional() });
  return node;
}

/** A contract as a lock file has it. */
const entry = (json: object) => ({ 'GET /a': { access: 'public', status: 200, body: json } });

describe('routes', () => {
  const { list } = defineContract('/a', { list: get('/', { access: 'admin' }) });

  it('says which routes are new and gone', () => {
    const none = describeContract({}, '/api');
    const one = describeContract({ 'GET /api/a': list }, '/api');
    expect(compareContracts(none, one)).toEqual(['looser: GET /api/a is new, with access "admin"']);
    expect(compareContracts(one, none)).toEqual(['stricter: GET /api/a is gone']);
    expect(compareContracts(one, one)).toEqual([]);
  });

  it.each<[Def, Def, string[]]>([
    [
      { access: 'admin' },
      { access: 'public' },
      ['looser: everyone may call it now, was access "admin"'],
    ],
    [{ access: 'public' }, { access: 'admin' }, ['stricter: access is "admin" now, was "public"']],
    [{ access: 'user' }, { access: 'admin' }, ['changed: access is "admin" now, was "user"']],
    [{ status: 201 }, {}, ['changed: it answers 204 now, was 201']],
    [{ errors: { A: 404 } }, {}, ['changed: the error A is gone']],
    [{}, { errors: { A: 404 } }, ['changed: the error A (404) is new']],
    [{ errors: { A: 404, B: 404 } }, { errors: { A: 404 } }, ['changed: the error B is gone']],
    [{ errors: { A: 404 } }, { errors: { A: 409 } }, ['changed: the error A is 409 now, was 404']],
  ])('compares %j with %j', (before, after, lines) => {
    expect(compare(before, after)).toEqual(lines);
  });

  it('compares the reads that a change makes stale', () => {
    const [a, b] = [['GET /api/a'], ['GET /api/b']].map((invalidates) => ({
      'POST /api/a': { access: 'public', status: 204, invalidates },
    }));
    expect(compareContracts(a, b)).toEqual([
      'changed: POST /api/a: it no longer makes GET /api/a stale',
      'changed: POST /api/a: it makes GET /api/b stale now',
    ]);
  });

  it('says when a whole part comes or goes', () => {
    const schema = v.object({ a: v.string() });
    expect(compare({ body: schema }, {})).toEqual([
      'looser: the body is not in the contract any more',
    ]);
    expect(compare({}, { query: schema })).toEqual(['stricter: the query is new']);
    expect(compare({ response: schema, status: 200 }, { status: 200 })).toEqual([
      'changed: the response is not in the contract any more',
    ]);
  });
});

describe('schemas', () => {
  it.each<[string, Schema, Schema, string[]]>([
    [
      'a removed validation',
      min(1),
      v.object({ a: v.string() }),
      ['looser: body.a: minLength 1 is gone'],
    ],
    [
      'a new validation',
      v.object({ a: v.string() }),
      min(1),
      ['stricter: body.a: minLength 1 is new'],
    ],
    ['a larger maximum', max(5), max(9), ['looser: body.a: maxLength is 9 now, was 5']],
    ['a smaller maximum', max(9), max(5), ['stricter: body.a: maxLength is 5 now, was 9']],
    ['a larger minimum', min(1), min(2), ['stricter: body.a: minLength is 2 now, was 1']],
    ['a smaller minimum', min(2), min(1), ['looser: body.a: minLength is 1 now, was 2']],
    [
      'an optional field',
      v.object({ a: v.string() }),
      v.object({ a: v.optional(v.string()) }),
      ['looser: body.a is optional now'],
    ],
    [
      'a required field',
      v.object({ a: v.optional(v.string()) }),
      v.object({ a: v.string() }),
      ['stricter: body.a is required now'],
    ],
    [
      'new and removed fields',
      v.object({ a: v.string() }),
      v.object({ b: v.string(), c: v.optional(v.string()) }),
      [
        'changed: body.a is gone',
        'stricter: body.b is new and required',
        'looser: body.c is new and optional',
      ],
    ],
    [
      'a step',
      v.object({ a: v.pipe(v.number(), v.multipleOf(2)) }),
      v.object({ a: v.pipe(v.number(), v.multipleOf(3)) }),
      ['changed: body.a: multipleOf is 3 now, was 2'],
    ],
    [
      'more choices',
      v.object({ a: v.picklist(['x']) }),
      v.object({ a: v.picklist(['x', 'y']) }),
      ['looser: body.a: enum is ["x","y"] now, was ["x"]'],
    ],
    [
      'fewer choices',
      v.object({ a: v.picklist(['x', 'y']) }),
      v.object({ a: v.picklist(['x']) }),
      ['stricter: body.a: enum is ["x"] now, was ["x","y"]'],
    ],
    [
      'other choices',
      v.object({ a: v.picklist(['x']) }),
      v.object({ a: v.picklist(['y']) }),
      ['changed: body.a: enum is ["y"] now, was ["x"]'],
    ],
    [
      'another type',
      v.object({ a: v.string() }),
      v.object({ a: v.number() }),
      ['changed: body.a: type is "number" now, was "string"'],
    ],
    [
      'null',
      v.object({ a: v.string() }),
      v.object({ a: v.nullable(v.string()) }),
      ['looser: body.a accepts {"type":"null"} too'],
    ],
    [
      'no null',
      v.object({ a: v.nullable(v.string()) }),
      v.object({ a: v.string() }),
      ['stricter: body.a accepts no {"type":"null"} now'],
    ],
    [
      'items, records and alternatives',
      v.object({
        l: v.array(v.string()),
        r: v.record(v.string(), v.string()),
        u: v.nullable(max(5)),
      }),
      v.object({
        l: v.array(v.number()),
        r: v.record(v.string(), v.number()),
        u: v.nullable(max(9)),
      }),
      [
        'changed: body.l[]: type is "number" now, was "string"',
        'changed: body.r.*: type is "number" now, was "string"',
        'looser: body.u (anyOf 1).a: maxLength is 9 now, was 5',
      ],
    ],
    [
      'unknown fields',
      v.strictObject({ a: v.string() }),
      v.object({ a: v.string() }),
      ['looser: body: additionalProperties false is gone'],
    ],
    [
      'a default',
      v.object({ a: v.optional(v.string(), 'x') }),
      v.object({ a: v.optional(v.string(), 'y') }),
      ['changed: body.a: default is "y" now, was "x"'],
    ],
    [
      'a rule without a JSON Schema',
      v.object({
        a: v.pipe(
          v.string(),
          v.trim(),
          v.check((s) => s !== 'x'),
        ),
      }),
      v.object({
        a: v.pipe(
          v.string(),
          v.toLowerCase(),
          v.check((s) => s !== 'x'),
        ),
      }),
      ['looser: body.a: rule "trim" is gone', 'stricter: body.a: rule "to_lower_case" is new'],
    ],
    [
      'a rule of the whole object',
      z.object({ a: z.string() }).refine((o) => o.a !== 'x'),
      z.object({ a: z.string() }),
      ['looser: body: rule "custom" is gone'],
    ],
    [
      'arktype',
      type({ a: 'string >= 1' }),
      type({ 'a?': 'string' }),
      ['looser: body.a is optional now', 'looser: body.a: minLength 1 is gone'],
    ],
  ])('compares %s', (_, before, after, lines) => {
    expect(body(before, after)).toEqual(lines);
    expect(body(before, before)).toEqual([]);
  });

  it('sees a rule after a conversion, and says nothing twice', () => {
    expect(compare({ query: paged(9) }, { query: paged(5) })).toEqual([
      'stricter: query.size: maxLength is 5 now, was 9',
      'stricter: query (parsed).page: maximum is 5 now, was 9',
    ]);
  });

  it('compares a new conversion with what the caller sent before', () => {
    const before = v.object({ page: v.string() });
    const query = v.object({ page: v.pipe(v.string(), v.transform(Number)) });
    expect(compare({ query: before }, { query })).toEqual([
      'stricter: query (parsed).page: rule "transform" is new',
    ]);
    expect(compare({}, { query })).toEqual(['stricter: the query is new']);
  });

  it('calls no change of a response looser or stricter', () => {
    const response = v.object({ a: v.string(), b: v.string() });
    expect(compare({ response: min(1) }, { response })).toEqual([
      'changed: response.a: minLength 1 is gone',
      'changed: response.b is new and required',
    ]);
  });

  it('follows a recursive schema to its end', () => {
    const root = (leaf: v.GenericSchema) => v.object({ tree: v.lazy(() => tree(leaf)) });
    const [a, b] = [tree(v.string()), tree(v.number())];
    expect(body(a, b)).toEqual([
      'changed: body.children[].leaf: type is "number" now, was "string"',
      'changed: body.leaf: type is "number" now, was "string"',
    ]);
    expect(body(root(v.string()), root(v.string()))).toEqual([]);
    expect(body(zodTree(z.string()), zodTree(z.number()))).toEqual([
      'changed: body.leaf: type is "number" now, was "string"',
      'changed: body.next.leaf: type is "number" now, was "string"',
    ]);
  });

  it('cuts long values', () => {
    const [line] = body(
      v.object({ a: v.literal('x'.repeat(80)) }),
      v.object({ a: v.literal('y') }),
    );
    expect(line).toBe(`changed: body.a: const is "y" now, was "${'x'.repeat(56)}...`);
  });

  it('points to the file for a difference that it has no words for', () => {
    expect(
      compareContracts(entry({ $defs: { A: {} } }), entry({ $defs: { A: { type: 'string' } } })),
    ).toEqual(['changed: GET /a: see the file']);
    // A lock file that someone edited.
    expect(compareContracts({ 'GET /a': {} }, entry({}))).toEqual([
      'looser: GET /a: everyone may call it now, was access null',
      'changed: GET /a: it answers 200 now, was null',
      'stricter: GET /a: the body is new',
    ]);
    expect(
      compareContracts(
        entry({ properties: { a: true, b: true } }),
        entry({ properties: { a: {}, b: true } }),
      ),
    ).toEqual(['changed: GET /a: body.a is {} now, was true']);
    expect(compareContracts(entry({ $ref: '#/$defs/B' }), entry({ $ref: '#/$defs/C' }))).toEqual([
      'changed: GET /a: see the file',
    ]);
  });
});
