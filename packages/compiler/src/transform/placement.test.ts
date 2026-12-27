// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { baseParse } from '../template/parser.ts';
import { checkPlacement } from './placement.ts';

/** What `checkPlacement()` reports for a template, as `child in parent`. */
function reported(template: string): string[] {
  const found: string[] = [];
  const [root] = baseParse(`<template>${template}</template>`, () => {}).children;
  checkPlacement('children' in root ? root.children : [], (el, parent) =>
    found.push(`${el.tag} in ${parent}`),
  );
  return found;
}

/** The elements around a table part that make it valid. */
const AROUND: Record<string, string[]> = {
  caption: ['table'],
  colgroup: ['table'],
  thead: ['table'],
  tbody: ['table'],
  tfoot: ['table'],
  tr: ['table', 'tbody'],
  td: ['table', 'tbody', 'tr'],
  th: ['table', 'tbody', 'tr'],
};
const html = (path: readonly string[]) =>
  path.map((tag) => `<${tag}>`).join('') +
  path
    .toReversed()
    .map((tag) => `</${tag}>`)
    .join('');

/** Whether the parser of a browser keeps the elements of `path` inside each other. */
const kept = (path: readonly string[]) =>
  new DOMParser().parseFromString(`<!doctype html><body>${html(path)}`, 'text/html').body
    .innerHTML === html(path);

const OUTER =
  'a button div form label li object p section span table tbody td th thead tr colgroup caption ul'.split(
    ' ',
  );
const INNER =
  'a address article button caption col colgroup dd details div dl dt em fieldset form h1 h3 header li main nav ol p pre section span strong table tbody td tfoot th thead tr ul'.split(
    ' ',
  );
const MIDDLE = ['', 'a', 'button', 'div', 'em', 'form', 'object', 'p', 'span'];
/** The parser also ends an open `<li>`, but the check does not report it. */
const LEFT_OUT = /^li>.*li$/;

describe('checkPlacement', () => {
  it('reports what the parser of a browser moves, and nothing that it keeps', () => {
    const wrong: string[] = [];
    let moved = 0;
    for (const outer of OUTER) {
      for (const middle of MIDDLE) {
        for (const inner of INNER) {
          const path = [...(AROUND[outer] ?? []), outer, middle, inner].filter(Boolean);
          // The server render writes the `<tbody>` around a row.
          if (inner === 'tr' && path.at(-2) === 'table') continue;
          // A void element has no end tag.
          const tree = path.map((tag) => (tag === 'col' ? 'colgroup' : tag));
          const breaks = inner === 'col' ? path.at(-2) !== 'colgroup' : !kept(tree);
          const reports = reported(html(path).replace('</col>', '')).length > 0;
          if (breaks) moved++;
          if (breaks !== reports && !LEFT_OUT.test(`${outer}>${middle}>${inner}`)) {
            wrong.push(`${path.join('>')} ${breaks ? 'is moved' : 'is kept'}`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(moved).toBeGreaterThan(500);
  });

  it('looks through v-if, v-for and slot fallbacks, and names the open element', () => {
    expect(
      reported('<p><span><template v-if="a"><div v-for="x in y"/></template></span></p>'),
    ).toEqual(['div in p']);
    expect(reported('<a><slot><a/></slot></a>')).toEqual(['a in a']);
    expect(reported('<div><tr/></div>')).toEqual(['tr in div']);
  });

  it('does not compare across components, SVG, a root and a plain <template>', () => {
    for (const template of [
      '<p><Card><div/></Card></p>',
      '<a><svg><a/></svg></a>',
      '<p><svg><foreignObject><div/></foreignObject></svg></p>',
      '<tr><td/></tr>',
      '<table><Row/><tr/></table>',
      '<table><input type="hidden"></table>',
    ]) {
      expect(reported(template)).toEqual([]);
    }
  });
});
