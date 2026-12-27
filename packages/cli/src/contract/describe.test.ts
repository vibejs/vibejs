import { defineContract, files, get, post, raw, type RouteDef } from '@usevibejs/contract';
import { type } from 'arktype';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { describeContract, unknownParts, type Json } from './describe.ts';

type Schema = NonNullable<RouteDef['query']>;

/** The entry of `POST /api/a` with `body`. */
function bodyOf(body: Schema): Json {
  const { add } = defineContract('/a', {
    add: post('/', { access: 'public', invalidates: [], body }),
  });
  return describeContract({ 'POST /api/a': add }, '/api')['POST /api/a'];
}

/** A schema of a library without a JSON Schema. */
function standard(props: object): Schema {
  return {
    '~standard': { version: 1, vendor: 'own', validate: (value) => ({ value }), ...props },
  };
}

it('describes what a route gives its callers, with sorted keys', () => {
  const { list, add } = defineContract('/a', {
    list: get('/', { access: 'public', response: raw('text/csv') }),
    add: post('/', {
      access: 'admin',
      invalidates: ['list'],
      status: 201,
      summary: 'Not a part of the contract',
      body: files({ maxBytes: 10, maxFiles: 2, types: ['image/png', 'image/gif'] }),
      response: v.object({ b: v.string(), a: v.optional(v.string()) }),
      errors: { NOPE: 409 },
    }),
  });
  const contract = describeContract({ 'POST /api/a': add, 'GET /api/a': list }, '/api');
  expect(JSON.stringify(contract, null, 2)).toMatchInlineSnapshot(`
    "{
      "GET /api/a": {
        "access": "public",
        "response": {
          "contentType": "text/csv"
        },
        "status": 200
      },
      "POST /api/a": {
        "access": "admin",
        "body": {
          "maxBytes": 10,
          "maxFiles": 2,
          "types": [
            "image/gif",
            "image/png"
          ]
        },
        "errors": {
          "NOPE": 409
        },
        "invalidates": [
          "GET /api/a"
        ],
        "response": {
          "properties": {
            "a": {
              "type": "string"
            },
            "b": {
              "type": "string"
            }
          },
          "required": [
            "b"
          ],
          "type": "object"
        },
        "status": 201
      }
    }"
  `);
});

describe('what JSON Schema cannot express', () => {
  it('is named, with valibot', () => {
    expect(
      bodyOf(
        v.object({
          at: v.date(),
          name: v.pipe(
            v.string(),
            v.trim(),
            v.check((s) => s !== ''),
          ),
        }),
      ),
    ).toMatchInlineSnapshot(`
      {
        "access": "public",
        "body": {
          "properties": {
            "at": {
              "x-rules": [
                "date",
              ],
            },
            "name": {
              "type": "string",
              "x-rules": [
                "trim",
                "check",
              ],
            },
          },
          "required": [
            "at",
            "name",
          ],
          "type": "object",
        },
        "invalidates": [],
        "status": 204,
      }
    `);
  });

  it('is named, with zod', () => {
    const schema = z
      .object({
        at: z.date().min(new Date(0)),
        name: z.string().min(1).trim().refine(Boolean),
        id: z.uuid(),
        any: z.unknown(),
      })
      .refine(Boolean);
    expect(bodyOf(schema)).toMatchInlineSnapshot(`
      {
        "access": "public",
        "body": {
          "properties": {
            "any": {},
            "at": {
              "x-rules": [
                "date",
                "greater_than",
              ],
            },
            "id": {
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$",
              "type": "string",
            },
            "name": {
              "minLength": 1,
              "type": "string",
              "x-rules": [
                "overwrite",
                "custom",
              ],
            },
          },
          "required": [
            "any",
            "at",
            "id",
            "name",
          ],
          "type": "object",
          "x-rules": [
            "custom",
          ],
        },
        "invalidates": [],
        "status": 204,
      }
    `);
  });

  it('is named, with arktype', () => {
    const schema = type({ at: 'Date', name: type('string').narrow(Boolean) });
    expect(bodyOf(schema)).toMatchInlineSnapshot(`
      {
        "access": "public",
        "body": {
          "properties": {
            "at": {
              "x-rules": [
                "date",
              ],
            },
            "name": {
              "type": "string",
              "x-rules": [
                "predicate",
              ],
            },
          },
          "required": [
            "at",
            "name",
          ],
          "type": "object",
        },
        "invalidates": [],
        "status": 204,
      }
    `);
  });
});

it('keeps what the server reads after a conversion', () => {
  const schema = v.object({
    n: v.pipe(v.string(), v.transform(Number), v.number(), v.minValue(1)),
  });
  expect(bodyOf(schema)).toMatchInlineSnapshot(`
    {
      "access": "public",
      "body": {
        "properties": {
          "n": {
            "type": "string",
          },
        },
        "required": [
          "n",
        ],
        "type": "object",
      },
      "body (parsed)": {
        "properties": {
          "n": {
            "minimum": 1,
            "type": "number",
          },
        },
        "required": [
          "n",
        ],
        "type": "object",
      },
      "invalidates": [],
      "status": 204,
    }
  `);
});

it('records a schema without a JSON Schema as unknown', () => {
  const { add } = defineContract('/a', {
    add: post('/', {
      access: 'public',
      invalidates: [],
      query: standard({}),
      body: standard({
        jsonSchema: {
          input: () => {
            throw new Error('no way\nmore');
          },
        },
      }),
    }),
  });
  const contract = describeContract({ 'POST /api/a': add }, '/api');
  expect(unknownParts(contract)).toEqual([
    { part: 'body of POST /api/a', reason: 'own: Error: no way' },
    { part: 'query of POST /api/a', reason: 'own gives no JSON Schema' },
  ]);
});
