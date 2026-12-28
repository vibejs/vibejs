// oxlint-disable typescript/no-extraneous-class -- modules are plain classes
import type { Provider } from './di/injector.ts';
import type { Token } from './di/token.ts';
import { createApp, type App, type AppOptions } from './http/app.ts';
import { Module } from './module/decorators.ts';
import type { ModuleOptions } from './module/graph.ts';

export interface TestingModuleBuilder {
  /**
   * Replaces `token` in every module that provides it; the last override of a token wins.
   * Overriding `Logger` reaches only code that injects it; the framework's own request,
   * error and lifecycle logs go to the `logger` option, so pass `logger` to capture them.
   */
  overrideProvider<T>(token: Token<T>): OverrideBuilder<T>;
  /** Scans with the overrides, builds, runs init hooks; same `App` as production. */
  compile(): Promise<App>;
}

export interface OverrideBuilder<T> {
  useValue(value: T): TestingModuleBuilder;
  useClass(cls: new () => T): TestingModuleBuilder;
  useFactory(
    factory: (...deps: never[]) => T | Promise<T>,
    inject?: readonly Token<unknown>[],
  ): TestingModuleBuilder;
}

export const Test = {
  /**
   * A synthetic root module (`TestingModule`) with these imports, providers and controllers. A single
   * import and nothing else is the root itself, so that global guards see the same providers as in the
   * app.
   */
  createTestingModule(options: ModuleOptions & AppOptions): TestingModuleBuilder {
    const { imports, providers, controllers, exports, global, ...appOptions } = options;
    class TestingModule {}
    Module({ imports, providers, controllers, exports, global })(TestingModule);
    const only = imports?.length === 1 && !providers && !controllers && !exports && !global;
    const root = only ? imports[0] : TestingModule;
    const overrides = new Map<Token<unknown>, Provider>();
    const override = (provider: Provider & { readonly provide: Token<unknown> }) => {
      overrides.set(provider.provide, provider);
      return builder;
    };
    const builder: TestingModuleBuilder = {
      overrideProvider: (provide) => ({
        useValue: (useValue) => override({ provide, useValue }),
        useClass: (useClass) => override({ provide, useClass }),
        useFactory: (useFactory, inject) => override({ provide, useFactory, inject }),
      }),
      compile: () => createApp(root, appOptions, new Map(overrides)),
    };
    return builder;
  },
};
