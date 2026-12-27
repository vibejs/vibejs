import { expectTypeOf } from 'vitest';
import { defineContract, isRoute, type Route } from './contract.ts';
import { del, get, post } from './route.ts';

const users = defineContract('/orgs/:orgId/users', {
  list: get('/', { access: 'public' }),
  create: post('/', { access: 'public', invalidates: ['list'], status: 201 }),
  remove: del('/:id', { access: 'public', invalidates: [] }),
});

type Public = { readonly access: 'public' };
type Create = {
  readonly access: 'public';
  readonly invalidates: readonly ['list'];
  readonly status: 201;
};
expectTypeOf(users.list).toEqualTypeOf<Route<'GET', '/orgs/:orgId/users', Public>>();
expectTypeOf(users.create).toEqualTypeOf<Route<'POST', '/orgs/:orgId/users', Create>>();
expectTypeOf(users.remove.path).toEqualTypeOf<'/orgs/:orgId/users/:id'>();
expectTypeOf(users.remove.method).toEqualTypeOf<'DELETE'>();
expectTypeOf(users).toEqualTypeOf<{
  readonly list: Route<'GET', '/orgs/:orgId/users', Public>;
  readonly create: Route<'POST', '/orgs/:orgId/users', Create>;
  readonly remove: Route<
    'DELETE',
    '/orgs/:orgId/users/:id',
    { readonly access: 'public'; readonly invalidates: readonly [] }
  >;
}>();

const value: unknown = users.list;
if (isRoute(value)) expectTypeOf(value).toEqualTypeOf<Route>();

// @ts-expect-error a contract holds route specs only
defineContract('/a', { bad: { method: 'GET', path: '/' } });
defineContract('/a', {
  list: get('/', { access: 'public' }),
  add: post('/', { access: 'public', invalidates: ['list', users.list] }),
  // @ts-expect-error the contract has no route with this name
  typo: post('/a', { access: 'public', invalidates: ['lst'] }),
  // @ts-expect-error only a GET route can be stale
  change: post('/b', { access: 'public', invalidates: ['list', 'add'] }),
});
// @ts-expect-error a route of another contract that is not a GET route
post('/', { access: 'public', invalidates: [users.create] });
// @ts-expect-error a route that no contract has bound
post('/', { access: 'public', invalidates: [get('/', { access: 'public' })] });
// Names that are not known to TypeScript are checked at runtime.
const names: string[] = [];
defineContract('/a', { add: post('/', { access: 'public', invalidates: names }) });

// @ts-expect-error the record is read-only
users.list = users.create;
