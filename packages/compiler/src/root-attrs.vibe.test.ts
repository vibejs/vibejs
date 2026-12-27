// @vitest-environment jsdom
// The class and the listener that a parent puts on a component, on output of the built vibe().
import { mount } from '@usevibejs/ui/testing';
import { expect, it, test, vi } from 'vitest';
import Roots from '../test/behavior/Roots.vibe';

/** Mounts Roots for each kind in turn; `click` returns how often the listeners of the parent ran. */
const setup = (kind: string) => {
  const w = mount(Roots, { props: { kind } });
  const roots = () => [...w.element.querySelectorAll<HTMLElement>('b, i, em, u, s, p')];
  const count = () => Number(w.find('output').text());
  const click = async (el: HTMLElement) => {
    const before = count();
    el.click();
    await w.setProps({});
    return count() - before;
  };
  return { w, roots, click };
};

it('gives the attributes of the parent to the root that v-if chooses', async () => {
  const { w, roots, click } = setup('none');
  expect(roots()).toEqual([]);
  for (const kind of ['if', 'else-if', 'template', 'last', 'component', 'if']) {
    await w.setProps({ kind });
    const [el] = roots();
    expect([kind, el.className, await click(el)]).toEqual([kind, 'card', 1]);
  }
});

test.each([
  ['attrs', 'card'],
  ['copy', 'own card'],
  ['component', 'card'],
])('a root with v-bind of $attrs gets them once: %s', async (kind, className) => {
  const { roots, click } = setup(kind);
  const own = roots().slice(-3);
  expect(own.map((el) => el.className)).toEqual([className, className, className]);
  expect([await click(own[0]), await click(own[1]), await click(own[2])]).toEqual([1, 1, 2]);
});

it('warns when the branch has more than one root', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  setup('many');
  expect(warn.mock.calls.join('\n')).toContain('VIBE5201');
});
