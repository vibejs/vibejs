import { describe, expect, it } from 'vitest';
import { readSource } from './source.ts';

const IMPORT = `import { inject, Module as M } from '@usevibejs/server';\n`;
const read = (code: string) => readSource('/app/a.ts', IMPORT + code);
const tokens = (code: string) =>
  read(code).built.map(({ tokens: spans }) =>
    spans.map(({ start, end }) => (IMPORT + code).slice(start, end)),
  );

describe('what a class injects whenever it is built', () => {
  it.each([
    ['a field', 'class S { private a = inject(A); accessor b = inject(B); }', ['A', 'B']],
    ['inside an expression', 'class S { a = { b: [inject(A).url, `${inject(B)}`] }; }', ['A', 'B']],
    [
      'a member or a cast token',
      'class S { a = inject(t.A); b = inject(B as Token<B>); }',
      ['t.A', 'B as Token<B>'],
    ],
    [
      'the constructor',
      'class S { constructor() { super(); const x = inject(A); this.y = inject(B); } }',
      ['A', 'B'],
    ],
    [
      'the tested part of a condition',
      'class S { a = inject(A) ? inject(B) : 1; b = inject(C) ?? inject(D); }',
      ['A', 'C'],
    ],
  ])('%s', (_, code, expected) => {
    expect(tokens(code)).toEqual([expected]);
  });

  it.each([
    ['an optional token', 'class S { a = inject(A, { optional: true }); }'],
    [
      'a static or an empty field and other methods',
      'class S { static a = inject(A); b?: B; run() { inject(A); } }',
    ],
    [
      'a computed or a private token',
      'class S { a = inject(t[k]); b = inject(this.t); c = inject(make()); constructor() { inject(this.t); } }',
    ],
    ['a callback', 'class S { a = () => inject(A); b = lazy(function () { inject(A); }); }'],
    [
      'a default, an optional chain or an assignment that may not run',
      'class S { constructor() { const { a = inject(A) } = x; x?.y(inject(A)); this.a ??= inject(A); } }',
    ],
    [
      'a loop, a try block and a branch',
      'class S { constructor() { for (;;) inject(A); try { inject(A); } catch {} if (x) inject(A); } }',
    ],
    ['code after a possible return', 'class S { constructor() { if (x) return; inject(A); } }'],
    [
      'a local variable of the same name',
      'class S { constructor() { const A = make(); class B {} inject(A); inject(B); } }',
    ],
    ['another inject', 'class S { a = other.inject(A); b = injectAll(A); }'],
    ['an overload', 'class S { constructor(); constructor() {} }'],
  ])('leaves out %s', (_, code) => {
    expect(tokens(code)).toEqual([[]].concat(code.includes('class B') ? [[]] : []));
  });

  it('reads factories in useFactory, and only those that inject', () => {
    expect(
      tokens('const p = [{ useFactory: () => inject(A) }, { useFactory() { inject(A); } }];'),
    ).toEqual([['A']]);
    expect(tokens('const p = { useFactory: function* () { inject(A); } };')).toEqual([]);
    expect(tokens('const p = { useFactory: create, useValue: 1 };')).toEqual([]);
    expect(tokens('const p = { useFactory: (a: A, { b }: B) => inject(a) && inject(b) };')).toEqual(
      [],
    );
  });

  it('registers each class and factory without moving a line', () => {
    const { code } = read(
      'class S {\n  a = inject(A)\n}\nconst p = { useFactory: () => inject(B) };\n',
    );
    expect(code).toBe(
      `${IMPORT}class S {\n  a = inject(A)\n;static{globalThis.__vibejs_built(this,"/app/a.ts",0,()=>[A])}}\n` +
        'const p = { useFactory: globalThis.__vibejs_built(() => inject(B),"/app/a.ts",1,()=>[B]) };\n',
    );
  });
});

it('leaves declarations without code alone', () => {
  expect(tokens('declare class S { a: A }\ndeclare module "x" { class T {} }')).toEqual([]);
});

it('finds the decorators under a local name', () => {
  const { built } = read('@other @M({}) class S {}\n@Module({}) class T {}');
  expect(built.map((b) => b.decorator?.name)).toEqual(['Module', undefined]);
  expect(read('export default class {}').built).toMatchObject([{ name: '' }]);
});

it('collects the names that a file uses', () => {
  const { used, opaque } = read(`import { A, B as C } from './a.ts';
import D from './d.ts';
export { A, E, F as G };
export * from './h.ts';
export default class I { static i = I; }
class J extends K {}
class L { l = L; }
const m: N = o.p;
`);
  expect([...used].toSorted()).toEqual(
    ['B', 'F', 'I', 'K', 'N', 'i', 'l', 'm', 'o', 'p', 'Module'].toSorted(),
  );
  expect(opaque).toBe(false);
});

it.each([
  ['a syntax error', 'const = 1;', true],
  ['a computed import', 'import(name);', true],
  ['a glob', "import.meta.glob('./*.ts');", true],
  ['a literal import', "import('./a.ts');", false],
])('%s: opaque', (_, code, opaque) => {
  expect(read(code).opaque).toBe(opaque);
});
