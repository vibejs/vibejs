import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyApp, testCtx } from '../../test/app.ts';
import { contract } from '../commands/contract.ts';
import { LOCK } from '../contract/lock.ts';
import { checkApp } from './app.ts';

vi.mock('vite', async (original) => (await import('../../test/app.ts')).sourceVite(original));
vi.setConfig({ testTimeout: 30_000 });

let root: string;
beforeEach(() => {
  root = copyApp();
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    const path = join(root, 'server/src', file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}

/** The code, place and message of each finding in the code. */
async function findings(files: Record<string, string>): Promise<string[]> {
  write(files);
  const { diagnostics } = (await checkApp(root))!;
  // These apps are not the one of the lock file; its tests are at the end.
  return diagnostics.filter((d) => d.file !== LOCK).map((d) => `${d.code} ${d.loc} ${d.message}`);
}

const SERVER = `import * as v from '@usevibejs/contract';
import { Controller, Handle, inject, Logger, Module, token, type AppOptions } from '@usevibejs/server';
export const users = v.defineContract('/users', { list: v.get('/', { access: 'public' }), create: v.post('/', { access: 'public', invalidates: [] }) });
export const appOptions: AppOptions = { basePath: '/api' };
`;

/** An app module with `code` after the imports and the contract \`users\`; \`code\` starts at line 5. */
const app = (code: string) => ({ 'app.module.ts': SERVER + code });

const module = (name: string, options = '{}') =>
  `import { Module } from '@usevibejs/server';\n@Module(${options})\nexport class ${name} {}\n`;
const empty = (imports = '') => app(`${imports}\n@Module({})\nexport class AppModule {}\n`);

it('gives undefined without a server', async () => {
  rmSync(join(root, 'server'), { recursive: true });
  expect(await checkApp(root)).toBeUndefined();
});

it('passes a complete app and constructs nothing', async () => {
  expect(
    await findings(
      app(`const Url = token<string>('Url');
const Db = token<string>('Db');
const names = { Maybe: token<string>('Maybe') };
type Options = { url: string };
class Base { url = inject(Url); }
class Service extends Base {
  maybe = inject(names.Maybe, { optional: true });
  other: string;
  constructor() {
    super();
    if (!this.url) throw new Error('never constructed');
    this.other = inject(names.Maybe);
  }
}
@Controller(users)
class UsersController {
  readonly service = inject(Service);
  @Handle(users.list) list() {}
  @Handle(users.create) create() {}
}
@Module({
  controllers: [UsersController],
  providers: [
    Service,
    { provide: Url, useFactory: () => { throw new Error('never called'); } },
    { provide: Db, useFactory: (url: string) => inject(Url) + url, inject: [Url] },
  ],
})
export class AppModule {}
`),
    ),
  ).toEqual([]);
});

it('says nothing about a token that has no value yet', async () => {
  const code = `declare const Later: new () => object;
@Module({ providers: [class Service { a = inject(Later); }] })
export class AppModule {}
`;
  expect(await findings(app(code))).toEqual([]);
});

describe('graph errors point at the source', () => {
  it.each([
    [
      'a missing handler',
      `@Controller(users)
class UsersController { @Handle(users.list) list() {} }
@Module({ controllers: [UsersController] })
export class AppModule {}
`,
      'VIBE9303 server/src/app.module.ts:6:7 The route POST /users of the contract of UsersController has no handler.',
    ],
    [
      'a route with two handlers',
      `@Controller(users)
class UsersController {
  @Handle(users.list) list() {}
  @Handle(users.list) all() {}
}
@Module({ controllers: [UsersController] })
export class AppModule {}
`,
      'VIBE9304 server/src/app.module.ts:8:23 The route GET /users is handled by more than one method of UsersController: list, all.',
    ],
    [
      'an unregistered provider, in the class that injects it',
      `class Clock {}
class Service {
  // A comment.
  clock = inject(Clock);
}
@Module({ providers: [Service] })
export class AppModule {}
`,
      'VIBE9102 server/src/app.module.ts:8:18 No provider for Clock is visible in AppModule (requested by Service -> Clock).',
    ],
    [
      'an unregistered token',
      `const Url = token<string>('BASE_URL');
class Service { log = inject(Logger); url = inject(Url); }
@Module({ providers: [Service] })
export class AppModule {}
`,
      'VIBE9102 server/src/app.module.ts:6:52 No provider for BASE_URL is visible in AppModule (requested by Service -> BASE_URL).',
    ],
    [
      'an unregistered provider that a factory injects, in the module',
      `class Clock {}
const Now = token<number>('Now');
@Module({ providers: [{ provide: Now, useFactory: () => inject(Clock) && 1 }] })
export class AppModule {}
`,
      'VIBE9102 server/src/app.module.ts:8:14 No provider for Clock is visible in AppModule (requested by Now -> Clock).',
    ],
    [
      'a cycle',
      `class A { b = inject(B); }
class B { a = inject(A); }
@Module({ providers: [A, B] })
export class AppModule {}
`,
      'VIBE9103 server/src/app.module.ts:5:7 Circular dependency in AppModule: A -> B -> A.',
    ],
    [
      'a handler with the name of another route',
      `@Controller(users)
class UsersController {
  @Handle(users.create) list() {}
  @Handle(users.list) create() {}
}
@Module({ controllers: [UsersController] })
export class AppModule {}
`,
      'VIBE9310 server/src/app.module.ts:8:23 The method UsersController.create handles the route `list`, but `create` is another route of the contract.',
    ],
    [
      'a module without its settings, where it is imported',
      `@Module({})
class MailModule { static forRoot() {} }
@Module({ imports: [MailModule] })
export class AppModule {}
`,
      'VIBE9311 server/src/app.module.ts:8:14 AppModule imports MailModule without `forRoot()`, so MailModule has no settings.',
    ],
    [
      'a global module imported twice',
      `@Module({})
class DbModule {
  static forRoot() {
    return { module: DbModule, global: true, providers: [Db], exports: [Db] };
  }
}
class Db {}
@Module({ imports: [DbModule.forRoot(), DbModule.forRoot()] })
export class AppModule {}
`,
      'VIBE9312 server/src/app.module.ts:6:7 The global modules AppModule > DbModule, AppModule > DbModule both export Db, and only the first one is used.',
    ],
    [
      'an export that is no provider',
      `class Clock {}
@Module({ exports: [Clock] })
export class AppModule {}
`,
      'VIBE9203 server/src/app.module.ts:7:14 AppModule exports Clock, which is neither one of its providers nor one of its imports.',
    ],
  ])('%s', async (_, code, expected) => {
    expect(await findings(app(code))).toEqual([expected]);
  });

  it('an error while the module loads, at the line that threw it', async () => {
    const [found] = await findings(
      app(`const secret = (value?: string) => {
  if (!value) throw new Error('secret is empty');
  return value;
};
secret(process.env.NO_SUCH_VARIABLE);
`),
    );
    // Vitest replaces the stack mapping of the runner; check.integration.test.ts checks the line.
    expect(found).toMatch(
      /^VIBE8501 server\/src\/app\.module\.ts:\d+:1 Could not load .*: Error: secret is empty\.$/,
    );
  });

  it('points at the start of the app module when the source does not tell more', async () => {
    const two = `class Clock {}\nclass Service { clock = inject(Clock); }\n`;
    write({
      'other.ts': `import { inject } from '@usevibejs/server';\n${two}export { Service };\n`,
    });
    expect(
      await findings(
        app(`import './other.ts';\n${two}export { };
@Module({ providers: [Service] })
class Inner {}
const { AppModule } = { AppModule: { module: Inner } };
export { Inner as AppModule };
`),
      ),
    ).toEqual([
      'VIBE9102 server/src/app.module.ts:10:7 No provider for Clock is visible in Inner (requested by Service -> Clock).',
    ]);
    expect(await findings({ 'app.module.ts': 'export {};\n' })).toEqual([
      'VIBE8202 server/src/app.module.ts:1:1 `server/src/app.module.ts` must export `AppModule` (a module class) and `appOptions` (an object); found no exports.',
    ]);
  });
});

describe('a controller or module that the app does not reach', () => {
  it('is an error, also when a file only imports or exports it', async () => {
    write({
      'users/users.module.ts': `import { Controller, Module as M } from '@usevibejs/server';
import { users } from '../app.module.ts';
@Controller(users)
export class UsersController {}
@M({ controllers: [] })
export class UsersModule {
  static forRoot() { return { module: UsersModule }; }
}
`,
      'index.ts': `export { UsersModule } from './users/users.module.ts';\n`,
      'users/users.test.ts': `import { UsersModule } from './users.module.ts';\nconsole.log(UsersModule);\n`,
    });
    expect(await findings(empty(`import { UsersModule } from './index.ts';`))).toEqual([
      'VIBE8505 server/src/users/users.module.ts:3:1 `UsersController` has `@Controller()`, but nothing uses it, so it is not part of the app.',
      'VIBE8505 server/src/users/users.module.ts:5:1 `UsersModule` has `@Module()`, but nothing uses it, so it is not part of the app.',
    ]);
  });

  it.each([
    [
      'in a condition',
      `import { AdminModule } from './admin.module.ts';\nexport const on = process.env.ADMIN ? [AdminModule] : [];`,
    ],
    [
      'under another name',
      `import { AdminModule as Admin } from './admin.module.ts';\nexport const on = [Admin];`,
    ],
    ['re-exported under another name', `export { AdminModule as Admin } from './admin.module.ts';`],
    ['by a computed import', `export const load = (name: string) => import(name);`],
    ['by a glob', `export const all = () => import.meta.glob('./*.module.ts');`],
  ])('is no error when it is used %s', async (_, imports) => {
    write({ 'admin.module.ts': module('AdminModule') });
    expect(await findings(empty(imports))).toEqual([]);
  });

  it('is no error in test code, as a default export, as a base class or in a broken file', async () => {
    write({
      'fake-mail.module.ts': module('MailModule'),
      'testing/clock.ts': module('ClockModule'),
      'default.module.ts': module('DefaultModule').replace('export class', 'export default class'),
      'plain.ts': `const dec = (c: unknown) => {};\n@dec class Plain {}\n@(dec) class Other {}\nexport { Plain, Other };\n`,
    });
    expect(await findings(empty())).toEqual([]);
    write({ 'admin.module.ts': module('AdminModule'), 'broken.ts': 'const = 1;\n' });
    expect(await findings(empty())).toEqual([]);
  });

  it('is unknown with an older server, which is an error', async () => {
    write({ 'admin.module.ts': module('AdminModule') });
    const server = join(root, 'node_modules/@usevibejs/server');
    rmSync(server);
    mkdirSync(server);
    writeFileSync(join(server, 'package.json'), '{ "type": "module", "exports": "./index.js" }');
    const old = 'export const Module = () => () => {};\nexport const inspect = () => {};\n';
    writeFileSync(join(server, 'index.js'), old);
    const code = `import { Module } from '@usevibejs/server';
@Module({})
export class AppModule {}
export const appOptions = { basePath: '/api' };
`;
    expect(await findings({ 'app.module.ts': code })).toEqual([
      'VIBE8507 server/src/app.module.ts:1:1 `contracts.lock.json` cannot be compared, because `@usevibejs/server` is older than `@usevibejs/cli`, so a change of the API contract stays unseen.',
    ]);
  });

  it('takes an exception with a reason', async () => {
    const text = module('AdminModule');
    const allow = '// vibe-allow VIBE8505: waits for the admin page\n@Module';
    write({ 'admin.module.ts': text.replace('@Module', allow) });
    await expect(findings(empty())).resolves.toEqual([]);
    expect((await checkApp(root))!.exceptions).toBe(1);
    write({ 'admin.module.ts': text.replace('@Module', '// vibe-allow VIBE8505:\n@Module') });
    expect((await findings(empty())).map((f) => f.slice(0, 8))).toEqual(['VIBE8505', 'VIBE8790']);
  });
});

const lock = () => readFileSync(join(root, LOCK), 'utf8');
const accept = () => contract.run({ values: {}, positionals: ['accept'] }, testCtx(root).ctx);
const checked = async () =>
  (await checkApp(root))!.diagnostics.map((d) => [d.severity, d.code, d.loc, d.message]);
const api = (create: string) => ({
  'app.module.ts': `import { defineContract, get, post } from '@usevibejs/contract';
import { Controller, Handle, Module, type AppOptions } from '@usevibejs/server';
const own = { '~standard': { version: 1, vendor: 'own', validate: (value) => ({ value }) } };
const users = defineContract('/users', { list: get('/', { access: 'public' }), create: post('/', { access: 'public', invalidates: ['list'], ${create} }) });
@Controller(users)
class UsersController { @Handle(users.list) list() {} @Handle(users.create) create() {} }
@Module({ controllers: [UsersController] })
export class AppModule {}
export const appOptions: AppOptions = { basePath: '/api' };
`,
});

/** An app whose contract has a text without a limit. */
const openText = (exception: string) =>
  app(`import { z } from 'zod';
const notes = v.defineContract('/notes', {
  add: v.post('/', { access: 'public', invalidates: [], body: z.object({
    // vibe-allow VIBE8716: for a rule about the code
    title: z.string().max(9),
${exception}
    text: z.string(),
  }) }),
});
@Controller(notes) class Notes { @Handle(notes.add) add() {} }
@Module({ controllers: [Notes] }) export class AppModule {}
`);

describe('a body without a limit', () => {
  beforeEach(() => {
    rmSync(root, { recursive: true });
    root = copyApp(['vite', '@usevibejs/server', '@usevibejs/contract', 'zod']);
  });

  it('is reported at the field', async () => {
    expect(await findings(openText(''))).toEqual([
      expect.stringMatching(
        /^VIBE8716 server\/src\/app\.module\.ts:11:5 `body\.text` of POST \/api\/notes takes a text of any length\./,
      ),
    ]);
  });

  it('is reported at the app when the code of the contract is not found', async () => {
    const [[file, text]] = Object.entries(openText(''));
    const hidden = text.replace(
      'const notes = v.defineContract',
      'const make = v.defineContract; const notes = make',
    );
    expect(await findings({ [file]: hidden })).toEqual([
      expect.stringMatching(/^VIBE8716 server\/src\/app\.module\.ts:1:1 /),
    ]);
  });

  it('takes an exception, and leaves the other codes to the rules', async () => {
    write(openText('    // vibe-allow VIBE8716: an import of old notes'));
    const result = (await checkApp(root))!;
    expect(result.diagnostics.filter((d) => d.file !== LOCK)).toEqual([]);
    expect(result.exceptions).toBe(1);
    expect(await findings(openText('    // vibe-allow VIBE8716'))).toEqual([
      expect.stringContaining('VIBE8716'),
    ]);
  });
});

describe('the accepted contract', () => {
  it('is an error without the file, or when it cannot be read', async () => {
    write(api(''));
    rmSync(join(root, LOCK));
    expect(await checked()).toEqual([
      [
        'error',
        'VIBE8507',
        'contracts.lock.json:1:1',
        '`contracts.lock.json` does not exist, so a change of the API contract stays unseen.',
      ],
    ]);
    for (const text of ['<<<<<<< HEAD', '[]', '{ "GET /api/users": 1 }']) {
      writeFileSync(join(root, LOCK), text);
      expect(await checked()).toEqual([
        [
          'error',
          'VIBE8507',
          'contracts.lock.json:1:1',
          expect.stringContaining('is not a valid lock file'),
        ],
      ]);
    }
    expect(await accept()).toMatchObject({ ok: true, op: 'update', changes: [] });
    expect(await checked()).toEqual([]);
  });

  it('says what changed until it is accepted', async () => {
    write(api(''));
    rmSync(join(root, LOCK));
    expect(await accept()).toEqual({
      ok: true,
      command: 'contract',
      version: '1.2.3',
      file: LOCK,
      op: 'create',
      changes: [],
      unknown: [],
    });
    const before = lock();
    expect(before.endsWith('}\n')).toBe(true);
    // Git can write the file with other line ends.
    writeFileSync(join(root, LOCK), before.replaceAll('\n', '\r\n'));
    expect(await checked()).toEqual([]);
    expect(await accept()).toMatchObject({ op: 'skip', changes: [] });
    write(api('errors: { TAKEN: 409 }'));
    const line = 'changed: POST /api/users: the error TAKEN (409) is new';
    expect(await checked()).toEqual([
      [
        'error',
        'VIBE8506',
        'contracts.lock.json:1:1',
        `The API contract is not the one in \`contracts.lock.json\`.\n${line}`,
      ],
    ]);
    const accepted = await accept();
    expect(accepted).toMatchObject({ op: 'update', changes: [line] });
    expect(contract.human(accepted)).toBe(`contracts.lock.json: update\n${line}`);
    expect(await checked()).toEqual([]);
    write(api(''));
    await accept();
    expect(lock()).toBe(before);
  });

  it('wants the name of each route that is open to everyone now', async () => {
    const run = (...names: string[]) =>
      contract.run(
        { values: names.length ? { public: names } : {}, positionals: ['accept'] },
        testCtx(root).ctx,
      );
    write(api(''));
    await accept();
    const before = lock().replace('"access": "public"', '"access": "user"');
    writeFileSync(join(root, LOCK), before);
    const route = Object.keys(JSON.parse(before))[0];
    const refused = await run('GET /other');
    expect(refused).toMatchObject({
      ok: false,
      changes: [`looser: ${route}: everyone may call it now, was access "user"`],
      next: [`vibejs contract accept --public "${route}"`],
      error: { code: 'VIBE8506', message: expect.stringContaining(`\`${route}\``) },
    });
    expect(lock()).toBe(before);
    expect(await run()).toMatchObject({ ok: false });
    expect(await run(route)).toMatchObject({ ok: true, op: 'update' });
  });

  it('cuts a long list of changes', async () => {
    write(api(''));
    writeFileSync(
      join(root, LOCK),
      JSON.stringify(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`GET /${i}`, {}]))),
    );
    const { changes } = await accept();
    expect(changes).toHaveLength(31);
    expect(changes.at(-1)).toBe('and 12 more changes');
  });

  it('warns about a schema that it cannot compare', async () => {
    write(api('body: own'));
    const accepted = await accept();
    expect(accepted.unknown).toEqual(['the body of POST /api/users: own gives no JSON Schema']);
    expect(contract.human(accepted)).toContain('Not compared: the body of POST /api/users');
    expect(await checked()).toEqual([
      [
        'warning',
        'VIBE8508',
        'contracts.lock.json:1:1',
        'The body of POST /api/users is not compared with `contracts.lock.json`: own gives no JSON Schema.',
      ],
    ]);
  });

  it('rejects a wrong action, a folder without an app and an app that does not load', async () => {
    const run = (action: string, cwd = root) =>
      contract.run({ values: {}, positionals: [action] }, testCtx(cwd).ctx);
    expect(await run('check')).toMatchObject({ ok: false, error: { code: 'VIBE8004' } });
    write({ 'app.module.ts': 'throw new Error("no");' });
    expect(await run('accept')).toMatchObject({ ok: false, error: { code: 'VIBE8501' } });
    rmSync(join(root, 'server'), { recursive: true });
    expect(await run('accept')).toMatchObject({ ok: false, error: { code: 'VIBE8201' } });
  });
});
