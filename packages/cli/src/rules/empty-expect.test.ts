import { beforeAll, describe, expect, it } from 'vitest';
import { runCases, runOn } from '../../test/rules.ts';

const FILES = {
  'src/app.ts': `
import type { ComponentWrapper, DOMWrapper } from '@usevibejs/ui/testing';
export declare const wrapper: ComponentWrapper<any>;
export declare const row: DOMWrapper;
export declare const save: () => Promise<void>;
export declare const parse: (text: string) => void;
export declare const user: { name: string; readonly tags: string[]; role: 'a' | 'b' };
export declare const find: (id: string) => { id: string };
export declare const isOpen: boolean;
`,
  'src/vitest.d.ts': `
declare module 'vitest' {
  export const expect: any;
}
`,
};
const wrap = (body: string) => `
import { expect } from 'vitest';
import { find, isOpen, parse, row, save, user, wrapper } from './app.ts';
export const test = async () => {
  ${body}
};
export const all = [find, isOpen, parse, row, save, user, wrapper];
`;

const wrong: Record<string, string> = {
  'a wrapper of find() or findAll()': `
    /*!VIBE8305*/expect(wrapper.find('.a')).toBeTruthy();
    /*!VIBE8305*/expect(wrapper.findAll('.a')).toBeDefined();
    /*!VIBE8305*/expect(row.find('.a')).not.toBeNull();`,
  'what a wrapper always returns': `
    /*!VIBE8305*/expect(wrapper.emitted()).toBeTruthy();
    /*!VIBE8305*/expect(row.classes()).not.toBeUndefined();`,
  'a constant with a wrapper': `
    const cells = row.findAll('td');
    /*!VIBE8305*/expect(cells).toBeTruthy();`,
  'a promise': `
    /*!VIBE8305*/expect(save()).toBeTruthy();
    const saving = save();
    /*!VIBE8305*/expect(saving).toBeDefined();`,
  'a throw of a function that rejects': `
    /*!VIBE8305*/expect(async () => { await save(); }).not.toThrow();
    /*!VIBE8305*/expect(() => save()).not.toThrowError();`,
  'a value that is compared with itself': `
    /*!VIBE8305*/expect(true).toBe(true);
    /*!VIBE8305*/expect(null).toEqual(null);
    /*!VIBE8305*/expect('a').toBe('a');
    /*!VIBE8305*/expect(user.name).toBe(user.name);
    /*!VIBE8305*/expect(user.role).toBe(user.role);
    /*!VIBE8305*/expect(user).toStrictEqual(user);`,
};

const right: Record<string, string> = {
  'what the page shows': `
    expect(wrapper.find('.a').exists()).toBe(true);
    expect(wrapper.findAll('.a')).toHaveLength(2);
    expect(wrapper.find('.a')).toBeFalsy();
    expect(row.attributes('title')).toBeDefined();
    expect(row.text()).toBeTruthy();`,
  'get(), which throws': `expect(wrapper.get('.a')).toBeTruthy();`,
  'a value that may not be there': `
    let seen = row.find('.a');
    seen = row;
    expect(seen).toBeDefined();
    expect(find('a')).toBeDefined();
    expect(user.tags).toBeDefined();
    expect(user.name.split(' ')).toBeDefined();
    const [first] = row.findAll('a');
    expect(first).toBeDefined();
    expect(isOpen).toBeTruthy();`,
  'an awaited promise': `
    expect(await save()).toBeUndefined();
    await expect(save()).resolves.toBeDefined();`,
  'a throw of a function that throws': `
    expect(() => parse('')).not.toThrow();
    expect(() => save()).toThrow();
    expect(parse).not.toThrow();`,
  'two values': `
    expect(user.name).toBe('ada');
    expect(find('a')).toBe(find('a'));
    expect(user.tags).toBe(user.tags);
    expect(user.name).not.toBe(user.name);
    expect(true).toBe();
    expect().toBe(true);`,
  'something else than an assertion': `
    row.text().trim();
    expect(user.name);`,
};

describe('VIBE8305 in test files', () => {
  let result: Awaited<ReturnType<typeof runCases>>;
  beforeAll(async () => {
    result = await runCases('.test.ts', { ...wrong, ...right }, FILES, wrap);
  }, 60_000);

  it.each(Object.keys(wrong))('reports %s', (title) => {
    const { reported, marked } = result(title);
    expect(marked).not.toEqual([]);
    expect(reported).toEqual(marked);
  });

  it.each(Object.keys(right))('leaves %s', (title) => {
    expect(result(title).reported).toEqual([]);
  });
});

it('takes a comment with a reason, and runs in test files only', async () => {
  const source = wrap(`
  // vibe-allow VIBE8305: shows that the setup runs
  expect(true).toBe(true);
  // vibe-allow VIBE8305: the test step reads this one
  expect(user.name).toBe('ada');
  expect(1).toBe(1);`);
  const { diagnostics, exceptions } = await runOn({
    ...FILES,
    'src/a.test.ts': source,
    'src/b.ts': source.replaceAll(/\/\/ vibe-allow.*/g, ''),
  });
  expect(exceptions).toBe(1);
  expect(diagnostics.map((d) => [d.code, d.file, d.message])).toEqual([
    [
      'VIBE8305',
      'src/a.test.ts',
      'This `expect()` cannot fail: it compares `1` with itself, so it checks nothing.',
    ],
  ]);
}, 60_000);
