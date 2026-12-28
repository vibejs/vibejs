import { expect, it } from 'vitest';
import { reportedIn, runCases, runOn } from '../../test/rules.ts';

const STATE = `
import { Buffer } from './buffer.ts';
interface Todo { id: string; title: string; budget: number; due?: Date }
declare const todos: Todo[];
declare const frozen: readonly Todo[];
declare const maybe: Todo[] | undefined;
declare const lists: Record<string, Todo[]>;
declare const map: Map<string, number>;
declare const text: string;
declare const url: URL;
declare const request: Request;
declare const odd: { url: Record<string, string> };
declare const own: { protocol: string; sort(cb: (a: number) => number): void };
declare function use(...values: unknown[]): void;
declare function keep(todo: Todo): boolean;
declare class Base { get name(): string; set name(value: string); }
`;

const cases: Record<string, string> = {
  'a result that is thrown away': `() => {
    /*!VIBE8725*/todos.filter((todo) => todo.budget > 1);
    /*!VIBE8725*/frozen.toSorted();
    /*!VIBE8725*/text.trim();
    /*!VIBE8725*/'a'.replaceAll('a', 'b');
  }`,
  'a result that is used, and a loop': `() => {
    void todos.slice();
    todos.map((todo) => use(todo));
    todos.some(function (todo) { return keep(todo); });
    todos.filter(keep);
    todos.sort();
    todos.push(...todos.slice());
    own.sort(() => 1);
    use();
    return text.trim();
  }`,
  'the same code in both branches': `() => {
    if (text) { use(1); } else /*!VIBE8725*/{
      use(1);
    }
    return text ? 'a' : /*!VIBE8725*/'a';
  }`,
  'branches that differ, or whose types do': `(value: string | number) => {
    if (text) use(1); else use(2);
    if (text) use(1); else if (value) use(1);
    if (text) use(1);
    if (text) {} else {}
    return typeof value === 'string' ? value : value;
  }`,
  'a comparator without a negative number': `() => [
    todos.toSorted((a, b) => /*!VIBE8725*/a.budget > b.budget ? 1 : 0),
    todos.sort((a, b) => /*!VIBE8725*/(a.budget > b.budget) ? 1 : (a.id > b.id ? 2 : 0)),
  ]`,
  'other comparators': `() => [
    todos.toSorted((a, b) => a.budget - b.budget),
    todos.toSorted((a, b) => (a.budget > b.budget ? 1 : -1)),
    todos.toSorted((a, b) => { return a.budget > b.budget ? 1 : 0; }),
    todos.toSorted(), todos.toSorted(() => 0),
  ]`,
  'the first index': `() => [
    /*!VIBE8725*/todos.indexOf(todos[1]) > 0,
    /*!VIBE8725*/todos.findIndex(keep) > 0,
    todos.indexOf(todos[1]) >= 0, text.indexOf('@') > 0, todos.length > 0, use() ?? 1 > 0,
  ]`,
  'a list as a condition': `() => {
    if (/*!VIBE8725*/todos) use();
    while (/*!VIBE8725*/map) use();
    return [/*!VIBE8725*/frozen ? 1 : 2, !/*!VIBE8725*/todos];
  }`,
  'a list that may be missing': `() => {
    const list = lists['a'];
    if (list) use();
    if (lists['a']) use();
    if (lists.a) use();
    if (maybe) use();
    if (todos.length) use();
    return [-todos.length, !text, todos && 1];
  }`,
  'collections without properties': `(form: FormData, params: URLSearchParams) => [
    /*!VIBE8725*/Object.keys(map),
    /*!VIBE8725*/Object.entries(form),
    /*!VIBE8725*/JSON.stringify(params),
    Object.keys(lists), JSON.stringify(todos), JSON.stringify([...map]), Object.keys(todos),
  ]`,
  'parts of an address': `() => [
    /*!VIBE8725*/url.protocol === 'https',
    /*!VIBE8725*/'top' !== url.hash,
    /*!VIBE8725*/location.pathname === 'todos',
    url.protocol === 'https:', url.hash === '', own.protocol === 'https', url.host === 'a', url.protocol === text,
  ]`,
  'a whole address as a query': `() => [
    /*!VIBE8725*/new URLSearchParams('https://a.test/?q=1'),
    /*!VIBE8725*/new URLSearchParams(location.href),
    /*!VIBE8725*/new URLSearchParams(request.url),
    new URLSearchParams(location.search), new URLSearchParams('q=1'), new URLSearchParams(text),
    new URLSearchParams(), new URLSearchParams({ q: 'https://a.test' }), new URLSearchParams(odd.url),
  ]`,
  'a day as a local date': `() => {
    const day = new Date('2026-01-01');
    return [
      /*!VIBE8725*/new Date('2026-01-01').getDate(),
      /*!VIBE8725*/day.toLocaleDateString('en'),
      day.getUTCDate(), day.toLocaleDateString('en', { timeZone: 'UTC' }), day.getTime(),
      new Date('2026-01-01T00:00').getDate(), new Date().getDate(), new Date(text).getDate(),
      todos[0].due?.getDate(), new Map().getDate, request.headers.getDate?.(),
    ];
  }`,
  'the memory behind a buffer': `(buffer: Buffer, bytes: Uint8Array) => [
    /*!VIBE8725*/new Uint8Array(buffer.buffer),
    new Uint8Array(buffer.buffer, 1, 2), new Uint8Array(bytes.buffer), new Uint8Array(buffer.length), new Uint8Array(3),
  ]`,
  'members of a class': `() => [
    class extends Base { set /*!VIBE8725*/name(value: string) { use(value); } },
    class { async /*!VIBE8725*/[Symbol.dispose]() { use(); } },
    class extends Base { get name() { return 'a'; } set name(value: string) { use(value); } },
    class extends Base { set other(value: string) { use(value); } },
    class { set name(value: string) { use(value); } },
    class { [Symbol.dispose]() { use(); } async [Symbol.asyncDispose]() { use(); } async load() { use(); } },
    { set name(value: string) { use(value); } },
  ]`,
};

const ran = await runCases(
  '.ts',
  cases,
  { 'src/buffer.ts': 'export class Buffer extends Uint8Array { readonly isBuffer = true; }' },
  (source) => `${STATE}export const run = ${source};\n`,
);
it.each(Object.keys(cases))('%s', (title) => {
  const { reported, marked } = ran(title);
  expect(reported).toEqual(marked);
});

it('reads a template, where a value is shown and not thrown away', async () => {
  const script = `import { ref } from '@usevibejs/ui';
const todos = ref<string[]>([]);
const found = ref<string[]>();`;
  const body = `<ul v-if="todos"><li>{{ todos.join(', ') }}</li></ul><p v-if="found">a</p>
<p v-else-if="todos.length > 0">{{ todos.length ? 'a' : 'a' }}</p><p v-else-if="todos.length === 0">b</p><p v-else>c</p>`;
  expect(await reportedIn('VIBE8725', script, body)).toEqual(['todos', "'a'"]);
});

it('says what to write', async () => {
  const { diagnostics } = await runOn({
    'src/a.ts': 'export const f = (list: string[]) => { list.toSorted(); };\n',
  });
  expect(diagnostics.map((d) => `${d.code} ${d.message}`)).toEqual([
    'VIBE8725 `toSorted()` changes nothing and returns the result, which this line throws away. Use the result, as in `list = list.toSorted(…)`.',
  ]);
});
