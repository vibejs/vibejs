import { describe, expect, it } from 'vitest';
import { defineContract, isRoute } from './contract.ts';
import { del, get, post } from './route.ts';

const nonEmpty = expect.arrayContaining([expect.any(String)]);

describe('defineContract', () => {
  it('binds full paths, names and methods', () => {
    const users = defineContract('/users', {
      list: get('/', { access: 'public' }),
      create: post('/', { access: 'public', invalidates: [] }),
      remove: del('/:id', { access: 'public', invalidates: [] }),
    });
    expect(users.list).toMatchObject({ method: 'GET', path: '/users', name: 'list' });
    expect(users.create).toMatchObject({ method: 'POST', path: '/users', name: 'create' });
    expect(users.remove).toMatchObject({ method: 'DELETE', path: '/users/:id', name: 'remove' });
  });

  it('freezes the record and the routes, and keeps def by identity', () => {
    const def = { access: 'public', summary: 'One user' };
    const spec = get('/:id', def);
    const a = defineContract('/orgs/:orgId/users', { one: spec });
    const b = defineContract('/orgs/:orgId/users', { one: spec });
    expect(a.one.path).toBe('/orgs/:orgId/users/:id');
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a.one)).toBe(true);
    expect(a.one.def).toBe(def);
    expect(Object.isFrozen(def)).toBe(false);
    expect(a.one).not.toBe(b.one);
    expect(a.one).not.toBe(spec);
  });

  it('keeps a __proto__ key as an own route', () => {
    // A computed key defines an own `__proto__` property instead of setting the prototype.
    const contract = defineContract('/a', { ['__proto__']: get('/x', { access: 'public' }) });
    expect(Object.keys(contract)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(contract)).toBe(Object.prototype);
  });

  it.each([
    ['/', ''],
    ['/users/', ''],
    ['users', 'users'],
    ['/a b', 'a b'],
  ])('rejects the prefix %j with VIBE9001', (prefix, segment) => {
    expect(() => defineContract(prefix, {})).toThrow(
      expect.objectContaining({
        code: 'VIBE9001',
        args: { path: prefix, segment },
        fixes: nonEmpty,
      }),
    );
  });

  it.each([
    ['/a', '/:id/x/:id', '/a/:id/x/:id'],
    ['/orgs/:id', '/:id', '/orgs/:id/:id'],
  ])('rejects %j + %j with VIBE9002', (prefix, path, full) => {
    expect(() => defineContract(prefix, { r: get(path, { access: 'public' }) })).toThrow(
      expect.objectContaining({
        code: 'VIBE9002',
        args: { path: full, param: 'id' },
        fixes: nonEmpty,
      }),
    );
  });

  it('binds the routes that invalidates names, also one that is declared later', () => {
    const projects = defineContract('/projects', { get: get('/:id', { access: 'public' }) });
    const todos = defineContract('/todos', {
      add: post('/', { access: 'public', invalidates: ['list', projects.get] }),
      ping: post('/ping', { access: 'public', invalidates: [] }),
      list: get('/', { access: 'public' }),
    });
    expect(todos.add.invalidates).toEqual([todos.list, projects.get]);
    expect(todos.add.invalidates[0]).toBe(todos.list);
    expect(Object.isFrozen(todos.add.invalidates)).toBe(true);
    expect(todos.ping.invalidates).toEqual([]);
    expect(todos.list.invalidates).toEqual([]);
  });

  it.each([undefined, null, 'list', {}])('rejects invalidates: %j with VIBE9006', (invalidates) => {
    const def = { access: 'public', invalidates };
    // Called the way untyped JavaScript would call it.
    const add: unknown = Reflect.apply(post, undefined, ['/', def]);
    expect(() => Reflect.apply(defineContract, undefined, ['/a', { add }])).toThrow(
      expect.objectContaining({
        code: 'VIBE9006',
        args: { key: 'add', method: 'POST' },
        fixes: nonEmpty,
      }),
    );
  });

  it.each([
    ['lst', '"lst" is not a route of this contract'],
    ['toString', '"toString" is not a route of this contract'],
    [undefined, '"undefined" is not a route of this contract'],
    ['add', '"add" is not a GET route'],
  ])('rejects the entry %j with VIBE9007', (entry, reason) => {
    const list = get('/', { access: 'public' });
    const add: unknown = Reflect.apply(post, undefined, [
      '/',
      { access: 'public', invalidates: [entry] },
    ]);
    expect(() => Reflect.apply(defineContract, undefined, ['/a', { list, add }])).toThrow(
      expect.objectContaining({ code: 'VIBE9007', args: { key: 'add', reason }, fixes: nonEmpty }),
    );
  });

  it('rejects invalidates on a GET route with VIBE9007', () => {
    // @ts-expect-error a GET route takes no invalidates
    const list = get('/', { access: 'public', invalidates: [] });
    expect(() => defineContract('/a', { list })).toThrow(
      expect.objectContaining({
        code: 'VIBE9007',
        args: { key: 'list', reason: 'a GET route changes nothing' },
      }),
    );
  });

  it('rejects values that are not route specs with VIBE9003', () => {
    const bound = defineContract('/a', { one: get('/', { access: 'public' }) }).one;
    for (const value of [{ method: 'GET', path: '/', def: {} }, undefined, bound]) {
      // Called the way untyped JavaScript would call it.
      expect(() => Reflect.apply(defineContract, undefined, ['/a', { bad: value }])).toThrow(
        expect.objectContaining({ code: 'VIBE9003', args: { key: 'bad' }, fixes: nonEmpty }),
      );
    }
  });
});

describe('isRoute', () => {
  it('is true only for bound routes', () => {
    const spec = get('/', { access: 'public' });
    const bound = defineContract('/a', { spec }).spec;
    expect(isRoute(bound)).toBe(true);
    for (const value of [
      spec,
      Object.create(bound),
      { [Symbol.for('vibejs.route')]: false },
      { method: 'GET', path: '/a', def: {}, name: 'x' },
      null,
      undefined,
      1,
      'x',
    ]) {
      expect(isRoute(value)).toBe(false);
    }
  });
});
