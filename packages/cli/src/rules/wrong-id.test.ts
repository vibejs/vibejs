import { beforeAll, describe, expect, it } from 'vitest';
import { runCases } from '../../test/rules.ts';

const STATE = `
export interface Todo { id: string; projectId: string; title: string; slug: string; done: boolean }
export declare const todo: Todo;
export declare const maybe: Todo | undefined;
export declare const numbered: { id: number; title: string };
export declare const toast: { id: number; timer: number };
export declare function open(id: string): void;
export declare function move(todoId: string, projectId: string): void;
export declare function rename(id: string, title: string): void;
export declare function all(...ids: string[]): void;
`;

const cases: Record<string, string> = {
  arguments: `() => {
    open(/*!VIBE8712*/todo.title);
    rename(/*!VIBE8712*/todo.title, todo.title);
    move(/*!VIBE8712*/todo.title, /*!VIBE8712*/todo.title);
    open(/*!VIBE8712*/maybe!.title);
    if (maybe) open(/*!VIBE8712*/maybe.title);
  }`,
  'the params of a route': `() => [
    { name: 'todo', params: { id: /*!VIBE8712*/todo.title } },
    { params: { projectId: /*!VIBE8712*/todo.title }, body: { title: todo.title } },
  ]`,
  'ids and what can stand for one': `(event: { target: HTMLInputElement }) => {
    open(todo.id);
    open(todo.projectId);
    open(todo.slug);
    open(event.target.name);
    document.getElementById(todo.title);
    clearTimeout(toast.timer);
    move(todo.id, todo.projectId);
    all(todo.title);
    return { params: { id: todo.id } };
  }`,
  'what the types report or nobody can know': `(title: string, other: { title: string }) => {
    open(title);
    open(other.title);
    open(numbered.title);
    (globalThis as any).open(todo.title);
    return [{ id: todo.title }, { params: { title: todo.title } }];
  }`,
};

const template: Record<string, string> = {
  'an event': `<button @click="open(/*!VIBE8712*/todo.title)">{{ todo.title }}</button>`,
  'the id': `<button @click="open(todo.id)">{{ todo.title }}</button>`,
};

const IMPORT = `import { all, maybe, move, numbered, open, rename, toast, todo } from './state.ts';`;

let ts: Awaited<ReturnType<typeof runCases>>;
let vibe: typeof ts;
beforeAll(async () => {
  const files = { 'src/state.ts': STATE };
  ts = await runCases(
    '.ts',
    cases,
    files,
    (source) => `${IMPORT}\nexport const run = ${source};\n`,
  );
  vibe = await runCases(
    '.vibe',
    template,
    files,
    (source) => `<script setup lang="ts">
import { open, todo } from './state.ts';
</script>

<template>
  ${source}
</template>
`,
  );
}, 60_000);

describe('VIBE8712', () => {
  it.each(Object.keys(cases))('%s', (title) => {
    const { reported, marked } = ts(title);
    expect(reported).toEqual(marked);
  });

  it.each(Object.keys(template))('in a template: %s', (title) => {
    const { reported, marked } = vibe(title);
    expect(reported).toEqual(marked);
  });
});
