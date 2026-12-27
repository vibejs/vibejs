import type { StandardSchemaV1 } from '@standard-schema/spec';
import { expectTypeOf } from 'vitest';
import { files } from './files.ts';
import { del, get, post, raw, type ParamKeys, type RawBody, type RouteSpec } from './route.ts';

declare function schema<I, O = I>(): StandardSchemaV1<I, O>;

expectTypeOf<ParamKeys<'/'>>().toEqualTypeOf<never>();
expectTypeOf<ParamKeys<'/users'>>().toEqualTypeOf<never>();
expectTypeOf<ParamKeys<'/users/:id'>>().toEqualTypeOf<'id'>();
expectTypeOf<ParamKeys<'/orgs/:orgId/users/:id'>>().toEqualTypeOf<'orgId' | 'id'>();
expectTypeOf<ParamKeys<'/:a/:b/c'>>().toEqualTypeOf<'a' | 'b'>();

expectTypeOf(raw()).toEqualTypeOf<RawBody>();
expectTypeOf(
  files({ maxBytes: 1, maxFiles: 1, types: ['image/png'] }).kind,
).toEqualTypeOf<'files'>();
get('/search', {
  access: 'public',
  // @ts-expect-error a GET route takes no files() body
  body: files({ maxBytes: 1, maxFiles: 1, types: ['image/png'] }),
});
expectTypeOf(get('/users', { access: 'public' })).toEqualTypeOf<
  RouteSpec<'GET', '/users', { readonly access: 'public' }>
>();
expectTypeOf(
  del('/users/:id', { access: 'public', invalidates: [] }).method,
).toEqualTypeOf<'DELETE'>();
const summary = post('/users', {
  access: 'public',
  invalidates: ['list'],
  summary: 'Create',
  status: 201,
});
expectTypeOf(summary.def).toEqualTypeOf<{
  readonly access: 'public';
  readonly invalidates: readonly ['list'];
  readonly summary: 'Create';
  readonly status: 201;
}>();

// A params schema covers every own path param; extra keys are allowed.
get('/users/:id', { access: 'public', params: schema<{ id: string }, { id: number }>() });
get('/orgs/:orgId/users/:id', {
  access: 'public',
  params: schema<{ orgId: string; id: string; x?: string }>(),
});

// @ts-expect-error the params schema misses the path param orgId
get('/orgs/:orgId/users/:id', { access: 'public', params: schema<{ id: string }>() });
// @ts-expect-error a route without path params takes no params schema
get('/users', { access: 'public', params: schema<{ id: string }>() });
// @ts-expect-error status is 200, 201 or 202
get('/users', { access: 'public', status: 204 });
// @ts-expect-error an error status is a number
get('/users', { access: 'public', errors: { NOT_FOUND: '404' } });
// @ts-expect-error a GET route takes no body
get('/users', { access: 'public', body: schema<{ a: number }>() });
// @ts-expect-error a response is a schema or raw()
get('/users', { access: 'public', response: 'text/plain' });
// @ts-expect-error a route says who may call it
get('/users');
// @ts-expect-error access has no default
post('/users', { invalidates: [], summary: 'x' });
// @ts-expect-error a route that changes data says which reads it makes stale
post('/users', { access: 'public' });
// @ts-expect-error invalidates is a list
post('/users', { access: 'public', invalidates: 'list' });
// @ts-expect-error a GET route changes nothing
get('/users', { access: 'public', invalidates: [] });
// @ts-expect-error access is a string
get('/users', { access: true });
expectTypeOf(get('/users', { access: 'user' }).def).toEqualTypeOf<{ readonly access: 'user' }>();
// @ts-expect-error respnse is not a def key
get('/users', { access: 'public', summary: 'x', respnse: schema<{ a: 1 }>() });
