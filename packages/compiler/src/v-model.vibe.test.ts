// @vitest-environment jsdom
// v-model on form elements and components, on output of the built vibe().
import { mount } from '@usevibejs/ui/testing';
import { expect, it } from 'vitest';
import Models from '../test/behavior/Models.vibe';

const setup = (props = {}) => {
  const w = mount(Models, { props });
  const all = <T extends Element>(selector: string) => [...w.element.querySelectorAll<T>(selector)];
  return { w, all };
};

const values = (el: HTMLSelectElement) => [...el.selectedOptions].map((o) => o.value);

it('checks the radio buttons and checkboxes whose value comes after v-model', async () => {
  const { w, all } = setup();
  const checked = (name: string) => all<HTMLInputElement>(`.${name}`).map((el) => el.checked);
  expect(checked('radio')).toEqual([false, true]);
  expect(checked('box')).toEqual([false, true]);
  expect(checked('spread')).toEqual([true]);
  await w.find('button').trigger('click');
  expect(checked('radio')).toEqual([true, false]);
});

it('selects the model again when the options of a select change', async () => {
  const { w, all } = setup();
  const [one, many] = all<HTMLSelectElement>('select');
  expect(values(one)).toEqual([]);
  await w.setProps({ later: ['a', 'b', 'c'].map((value, id) => ({ id, value })) });
  expect(values(one)).toEqual(['b']);
  expect(values(many)).toEqual(['b', 'c']);
  // The same rows with other values.
  await w.setProps({ later: ['b', 'c', 'a'].map((value, id) => ({ id, value })) });
  expect(values(one)).toEqual(['b']);
  expect(values(many)).toEqual(['b', 'c']);
});

it('casts the model of a component by number and trim', async () => {
  const { w, all } = setup();
  const type = (name: string, value: string) => w.find(`.${name} input`).setValue(value);
  await type('number', '42');
  await type('trim', '  x ');
  expect(w.find('output').text()).toBe('[42,"x"]');
  expect(all('.number, .trim').map((el) => el.getAttributeNames())).toEqual([['class'], ['class']]);
});
