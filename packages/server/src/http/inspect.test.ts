// oxlint-disable typescript/no-extraneous-class -- modules are plain classes
import { defineContract, get, post } from '@usevibejs/contract';
import { describe, expect, it, vi } from 'vitest';
import { caught } from '../../test/log.ts';
import { inject, token, type Provider, type Token } from '../index.ts';
import { JsonLogger } from '../logger.ts';
import { Controller, Handle, Module, UseGuards } from '../module/decorators.ts';
import type { ModuleImport } from '../module/graph.ts';
import { inspect, servedRoutes, VibeFactory } from './app.ts';
import type { CanActivate } from './context.ts';

const contract = defineContract('/things', {
  list: get('/', { access: 'public' }),
  add: post('/', { access: 'public', invalidates: ['list'] }),
});

describe('inspect', () => {
  it('constructs no provider, controller, enhancer or lifecycle hook', () => {
    const calls = vi.fn<(what: string) => void>();
    const fail = (what: string): never => {
      calls(what);
      throw new Error(what);
    };
    const Factory = token<string>('Factory');
    class Service {
      constructor() {
        fail('Service');
      }
      onModuleInit(): void {
        fail('onModuleInit');
      }
    }
    class Deny implements CanActivate {
      constructor() {
        fail('Deny');
      }
      canActivate(): boolean {
        return fail('canActivate');
      }
    }
    @Controller(contract)
    @UseGuards(Deny)
    class ThingsController {
      readonly service = inject(Service);
      constructor() {
        fail('ThingsController');
      }
      @Handle(contract.list)
      list(): void {}
      @Handle(contract.add)
      add(): void {}
    }
    @Module({
      providers: [Service, { provide: Factory, useFactory: () => fail('Factory') }],
      controllers: [ThingsController],
    })
    class Root {
      onModuleInit(): void {
        fail('Root.onModuleInit');
      }
    }

    expect(inspect(Root, { basePath: '/api', guards: [Deny] })).toEqual({
      routes: [
        {
          method: 'GET',
          path: '/api/things',
          handler: 'ThingsController.list',
          access: 'public',
          invalidates: [],
          guards: ['Deny', 'Deny'],
          interceptors: [],
          filters: [],
        },
        {
          method: 'POST',
          path: '/api/things',
          handler: 'ThingsController.add',
          access: 'public',
          invalidates: ['GET /api/things'],
          guards: ['Deny', 'Deny'],
          interceptors: [],
          filters: [],
        },
      ],
      modules: [
        {
          path: 'Root',
          global: false,
          imports: [],
          exports: [],
          providers: ['Service', 'Factory'],
        },
      ],
    });
    expect(servedRoutes(Root, { basePath: '/api' })).toEqual({
      'GET /api/things': contract.list,
      'POST /api/things': contract.add,
    });
    expect(Object.keys(servedRoutes(Root))).toEqual(['GET /things', 'POST /things']);
    expect(calls).not.toHaveBeenCalled();
  });

  it('throws the same scan errors as create', async () => {
    const silent = { logger: new JsonLogger({ level: 'silent' }) };
    const both = async (root: ModuleImport, options = {}) => {
      const fromInspect = await caught(() => inspect(root, options));
      const fromCreate = await caught(() => VibeFactory.create(root, { ...silent, ...options }));
      expect(fromInspect).toEqual(fromCreate);
      return fromInspect;
    };

    class Bare {}
    @Module({ imports: [Bare] })
    class Undecorated {}
    expect(await both(Undecorated)).toMatchObject({ code: 'VIBE9201' });

    const imports: ModuleImport[] = [];
    @Module({ imports })
    class Loop {}
    @Module({ imports: [Loop] })
    class Back {}
    imports.push(Back);
    expect(await both(Loop)).toMatchObject({ code: 'VIBE9202' });

    const twin = defineContract('/things', { all: get('/', { access: 'public' }) });
    @Controller(contract)
    class A {
      @Handle(contract.list)
      list(): void {}
      @Handle(contract.add)
      add(): void {}
    }
    @Controller(twin)
    class B {
      @Handle(twin.all)
      all(): void {}
    }
    @Module({ controllers: [A, B] })
    class Duplicate {}
    expect(await both(Duplicate)).toMatchObject({ code: 'VIBE9401' });

    @Module({})
    class Empty {}
    expect(await both(Empty, { basePath: 'api' })).toMatchObject({ code: 'VIBE9405' });
  });
});

describe('inspect with the injected tokens', () => {
  class Db {}
  class Clock {}
  class Service {}
  const Url = token<string>('Url');
  const app = (providers: Provider[], tokens: [object, Token<unknown>[]][], guards = [Guard]) => {
    @Module({ providers })
    class AppModule {}
    const injected = new Map<object, Token<unknown>[]>(tokens);
    return () => inspect(AppModule, { guards }, (built) => injected.get(built) ?? []);
  };
  class Guard implements CanActivate {
    canActivate(): boolean {
      return true;
    }
  }

  it('passes when every token is visible, and never calls a factory', () => {
    const useFactory = vi.fn<() => string>();
    const providers = [Db, Service, { provide: Url, useFactory }];
    const tokens: [object, Token<unknown>[]][] = [
      [Service, [Db, Url, Url]],
      [useFactory, [Db]],
      [Guard, [Service]],
    ];
    expect(app(providers, tokens)().modules).toHaveLength(1);
    expect(useFactory).not.toHaveBeenCalled();
  });

  it('throws VIBE9102 for a class, a global guard and the inject list of a factory', () => {
    const missing = { token: 'Clock', module: 'AppModule' };
    expect(app([Service], [[Service, [Clock]]])).toThrow(
      expect.objectContaining({
        code: 'VIBE9102',
        args: { ...missing, chain: 'Service -> Clock' },
      }),
    );
    expect(app([], [[Guard, [Clock]]])).toThrow(
      expect.objectContaining({ code: 'VIBE9102', args: { ...missing, chain: 'Guard -> Clock' } }),
    );
    const url = { provide: Url, useFactory: () => '', inject: [Clock] };
    expect(app([url], [])).toThrow(
      expect.objectContaining({ code: 'VIBE9102', args: { ...missing, chain: 'Url -> Clock' } }),
    );
  });

  it('throws VIBE9103 for a cycle', () => {
    const tokens: [object, Token<unknown>[]][] = [
      [Service, [Db]],
      [Db, [Service]],
    ];
    expect(app([Service, Db], tokens)).toThrow(
      expect.objectContaining({
        code: 'VIBE9103',
        args: { cycle: 'Service -> Db -> Service', module: 'AppModule' },
      }),
    );
  });
});
