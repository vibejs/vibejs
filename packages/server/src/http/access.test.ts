// oxlint-disable typescript/no-extraneous-class -- modules are plain classes
import { defineContract, get, type RouteDef } from '@usevibejs/contract';
import { describe, expect, it } from 'vitest';
import { Controller, Handle, Module, UseGuards } from '../module/decorators.ts';
import { inspect, VibeFactory } from './app.ts';
import type { CanActivate, GuardClass, RequestContext } from './context.ts';

const things = defineContract('/things', {
  open: get('/', { access: 'public' }),
  mine: get('/mine', { access: 'user' }),
});

class Guard implements CanActivate {
  canActivate(): boolean {
    return true;
  }
}
class UserGuard extends Guard {
  static readonly access: string = 'user';
}
class StaffGuard extends Guard {
  static readonly access = ['admin', 'user'];
}
class AdminGuard extends Guard {
  static readonly access = 'admin';
}
/** Reads who calls, and lets everyone pass. */
class OptionalGuard extends Guard {
  static readonly access: readonly string[] = [];
}

/** An app with the guards on the controller and on the handler of `mine`. */
function app(onClass: readonly GuardClass[] = [], onMethod: readonly GuardClass[] = []) {
  @Controller(things)
  @UseGuards(...onClass)
  class ThingsController {
    @Handle(things.open)
    open(): void {}
    @Handle(things.mine)
    @UseGuards(...onMethod)
    mine(): void {}
  }
  @Module({ controllers: [ThingsController] })
  class AppModule {}
  return AppModule;
}

const denied = expect.objectContaining({
  code: 'VIBE9309',
  args: {
    controller: 'ThingsController',
    method: 'mine',
    route: 'GET /things/mine',
    access: 'user',
  },
});

describe('the access of a route', () => {
  it('is granted by a guard of the method, of the controller or of the app', () => {
    class Inherited extends UserGuard {}
    for (const guard of [UserGuard, StaffGuard, Inherited]) {
      expect(inspect(app([guard])).routes.map((r) => r.access)).toEqual(['public', 'user']);
      expect(inspect(app([], [guard])).routes).toHaveLength(2);
      expect(inspect(app(), { guards: [guard] }).routes).toHaveLength(2);
    }
  });

  it('throws VIBE9309 without a guard that grants it', async () => {
    expect(() => inspect(app())).toThrow(denied);
    expect(() => inspect(app([Guard], [AdminGuard]), { guards: [Guard] })).toThrow(denied);
    await expect(VibeFactory.create(app())).rejects.toThrow(denied);
  });

  it('is not granted by a guard on another handler', () => {
    const two = defineContract('/two', {
      first: get('/first', { access: 'user' }),
      second: get('/second', { access: 'user' }),
    });
    @Controller(two)
    class TwoController {
      @Handle(two.first)
      @UseGuards(UserGuard)
      first(): void {}
      @Handle(two.second)
      second(): void {}
    }
    @Module({ controllers: [TwoController] })
    class AppModule {}
    expect(() => inspect(AppModule)).toThrow(
      expect.objectContaining({
        code: 'VIBE9309',
        args: expect.objectContaining({ method: 'second' }),
      }),
    );
  });

  it('throws VIBE9313 for a public route with a guard that grants an access', () => {
    const pages = defineContract('/pages', { home: get('/', { access: 'public' }) });
    const build = (onClass: readonly GuardClass[], onMethod: readonly GuardClass[]) => {
      @Controller(pages)
      @UseGuards(...onClass)
      class PagesController {
        @Handle(pages.home)
        @UseGuards(...onMethod)
        home(): void {}
      }
      @Module({ controllers: [PagesController] })
      class AppModule {}
      return inspect(AppModule, { guards: [UserGuard] }).routes;
    };
    const open = expect.objectContaining({
      code: 'VIBE9313',
      args: {
        controller: 'PagesController',
        method: 'home',
        route: 'GET /pages',
        guard: 'StaffGuard',
        access: 'admin, user',
      },
    });
    expect(() => build([], [Guard, StaffGuard])).toThrow(open);
    expect(() => build([StaffGuard], [])).toThrow(open);
    // These decide nothing about the caller.
    expect(build([Guard], [OptionalGuard])).toHaveLength(1);
    expect(build([OptionalGuard], [Guard])).toHaveLength(1);
  });

  it('throws VIBE9308 for a route without it, for code that was not type-checked', () => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as plain JavaScript could pass
    const defs = [{}, { access: '' }, { access: true }] as unknown as RouteDef[];
    for (const def of defs) {
      const loose = defineContract('/loose', { list: get('/', def as { access: string }) });
      @Controller(loose)
      class LooseController {
        @Handle(loose.list)
        list(): void {}
      }
      @Module({ controllers: [LooseController] })
      class AppModule {}
      expect(() => inspect(AppModule)).toThrow(
        expect.objectContaining({
          code: 'VIBE9308',
          args: { controller: 'LooseController', method: 'list', route: 'GET /loose' },
        }),
      );
    }
  });

  it('is visible to a guard, so that a guard of the app can let everyone pass', async () => {
    class SignedIn implements CanActivate {
      static readonly access = 'user';
      canActivate(ctx: RequestContext): boolean {
        return ctx.route.def.access === 'public' || ctx.req.headers.has('authorization');
      }
    }
    const server = await VibeFactory.create(app(), { guards: [SignedIn] });
    const status = async (path: string, headers = {}) =>
      (await server.request(path, { headers })).status;
    expect(await status('/things')).toBe(204);
    expect(await status('/things/mine')).toBe(403);
    expect(await status('/things/mine', { authorization: 'x' })).toBe(204);
  });
});
