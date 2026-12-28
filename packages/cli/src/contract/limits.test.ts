import { defineContract, get, post, type Route } from '@usevibejs/contract';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { describeContract } from './describe.ts';
import { checkLimits } from './limits.ts';

/** The first sentence of each finding in the contract with this body, without the route. */
function openIn(body: v.GenericSchema | z.ZodType): string[] {
  const { add } = defineContract('/items', {
    add: post('/', { access: 'public', invalidates: [], body }),
  });
  const routes: Record<string, Route> = { 'POST /items': add };
  return checkLimits(describeContract(routes, ''), routes, new Map()).map(({ error, file }) => {
    expect(file).toBeUndefined();
    expect(error.code).toBe('VIBE8716');
    return String(error.args.problem).replace(' of POST /items', '');
  });
}

const text = 'takes a text of any length.';
const list = 'takes any number of entries.';
const number = 'takes any number.';

describe('a body without limits', () => {
  it('names each part, with valibot', () => {
    const Tree: v.GenericSchema = v.object({
      name: v.string(),
      next: v.lazy(() => v.nullable(Tree)),
    });
    expect(
      openIn(
        v.object({
          a: v.pipe(v.string(), v.trim(), v.minLength(1)),
          b: v.array(v.object({ c: v.string() })),
          d: v.record(v.string(), v.string()),
          e: v.nullable(v.pipe(v.string(), v.email())),
          f: v.pipe(v.number(), v.minValue(0)),
          g: v.pipe(v.number(), v.integer(), v.maxValue(9)),
          h: v.any(),
          i: v.looseObject({ j: v.boolean() }),
          k: v.pipe(v.string(), v.regex(/^[a-z]+$/)),
          l: v.union([v.number(), v.boolean()]),
          m: v.intersect([v.object({ n: v.string() }), v.object({ o: v.boolean() })]),
          tree: Tree,
        }),
      ),
    ).toEqual([
      `\`body.a\` ${text}`,
      `\`body.b\` ${list}`,
      `\`body.b[].c\` ${text}`,
      `\`body.d\` ${list}`,
      `\`body.d.*\` ${text}`,
      `\`body.e\` ${text}`,
      `\`body.f\` ${number}`,
      `\`body.g\` ${number}`,
      '`body.h` takes anything.',
      '`body.i` takes fields that the schema does not name.',
      `\`body.k\` ${text}`,
      `\`body.l\` ${number}`,
      `\`body.tree.name\` ${text}`,
      `\`body.tree.next.name\` ${text}`,
    ]);
  });

  it('names each part, with zod', () => {
    expect(
      openIn(
        z.object({
          a: z.string().trim(),
          b: z.array(z.int()),
          c: z.unknown(),
          d: z.looseObject({}),
          e: z.string().nullable(),
          f: z.record(z.string(), z.boolean()),
        }),
      ),
    ).toEqual([
      `\`body.a\` ${text}`,
      `\`body.b\` ${list}`,
      `\`body.b[]\` ${number}`,
      '`body.c` takes anything.',
      '`body.d` takes fields that the schema does not name.',
      `\`body.e\` ${text}`,
      `\`body.f\` ${list}`,
    ]);
  });

  it('accepts every kind of limit', () => {
    expect(
      openIn(
        v.object({
          a: v.pipe(v.string(), v.maxLength(9)),
          b: v.pipe(v.array(v.picklist(['x', 'y'])), v.maxLength(9)),
          c: v.pipe(v.record(v.string(), v.literal('x')), v.maxEntries(9)),
          d: v.pipe(v.number(), v.minValue(0), v.maxValue(9)),
          e: v.pipe(v.number(), v.gtValue(0), v.ltValue(9)),
          f: v.pipe(v.string(), v.uuid()),
          g: v.pipe(v.string(), v.regex(/^\d{4}-[a-z+]{2}$/)),
          h: v.pipe(
            v.string(),
            v.check((s) => s.length < 9),
          ),
          i: v.pipe(v.string(), v.brand('ItemId')),
          j: v.pipe(v.string(), v.transform(Number), v.number(), v.minValue(0), v.maxValue(9)),
          k: v.strictObject({ l: v.boolean() }),
          m: v.tuple([v.boolean(), v.boolean()]),
          n: v.date(),
        }),
      ),
    ).toEqual([]);
    expect(openIn(z.object({ a: z.string().max(9), b: z.iso.date(), c: z.enum(['x']) }))).toEqual(
      [],
    );
    expect(openIn(z.intersection(z.string(), z.string().max(9)))).toEqual([]);
  });
});

it('reports an answer that can hold anything', () => {
  const contract = defineContract('/items', {
    a: get('/a', { access: 'public', response: v.any() }),
    b: get('/b', { access: 'public', response: v.array(v.looseObject({ c: v.string() })) }),
    c: get('/c', {
      access: 'public',
      response: v.array(v.object({ c: v.string(), d: v.number() })),
    }),
  });
  const routes = { a: contract.a, b: contract.b, c: contract.c };
  expect(
    checkLimits(describeContract(routes, ''), routes, new Map()).map((f) => f.error.args.problem),
  ).toEqual([
    '`answer` of a can hold anything.',
    '`answer[]` of b can hold fields that the schema does not name.',
  ]);
});

describe('the place of a finding', () => {
  const FILES: Record<string, string> = {
    'shared.ts': `import * as v from 'valibot';
export const Base = v.object({ name: v.string() });
export const Loose = v.looseObject({});
export const Tag = v.string();`,
    'items.contract.ts': `const other = f({}, 1);
export const items = defineContract('/items', {
  add: post('/', { access: 'public', invalidates: [], body: v.object({ ...Base.entries, list: v.array(v.object({ note: v.string() })), size: v.number(), tag: Tag }) }),
  edit: patch('/:id', { access: 'public', invalidates: [], body: v.partial(Base) }),
  move: post('/move', { access: 'public', invalidates: [], body: Loose }),
  computed: post('/' + 'x', {}),
  lost: post('/lost', { access: 'public', invalidates: [], body: make() }),
  round: post('/round', { access: 'public', invalidates: [], body: loop }),
  bare,
  ...more,
});
const bare = post('/bare', {});
const loop = loop;
defineContract('/none');`,
  };
  const body = v.object({ name: v.string() });
  const contract = defineContract('/items', {
    add: post('/', {
      access: 'public',
      invalidates: [],
      body: v.object({
        ...body.entries,
        list: v.array(v.object({ note: v.string() })),
        size: v.number(),
        tag: v.string(),
      }),
    }),
    edit: post('/:id', { access: 'public', invalidates: [], body: v.partial(body) }),
    move: post('/move', { access: 'public', invalidates: [], body: v.looseObject({}) }),
    lost: post('/lost', { access: 'public', invalidates: [], body }),
    round: post('/round', { access: 'public', invalidates: [], body }),
    gone: post('/gone', { access: 'public', invalidates: [], body }),
  });

  it('is the field, also behind a variable of another file', () => {
    const routes: Record<string, Route> = { ...contract };
    const found = checkLimits(
      describeContract(routes, ''),
      routes,
      new Map(Object.entries(FILES)),
    ).map(({ file, start, end, error }) => {
      const code = file === undefined ? '' : FILES[file].slice(start, end);
      return `${file}: ${code.slice(0, 40)} | ${String(error.args.problem).split(' ')[0]}`;
    });
    expect(found).toEqual([
      'items.contract.ts: list: v.array(v.object({ note: v.string( | `body.list`',
      'items.contract.ts: note: v.string() | `body.list[].note`',
      'shared.ts: name: v.string() | `body.name`',
      'items.contract.ts: size: v.number() | `body.size`',
      'shared.ts: v.string() | `body.tag`',
      'undefined:  | `body.name`',
      'items.contract.ts: body: make() | `body.name`',
      'shared.ts: v.looseObject({}) | `body`',
      'items.contract.ts: loop | `body.name`',
    ]);
  });
});
