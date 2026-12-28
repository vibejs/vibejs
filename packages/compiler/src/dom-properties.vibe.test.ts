// @vitest-environment jsdom
// Bindings that a plain attribute cannot hold, on output of the built vibe().
import { createApp } from '@usevibejs/ui';
import { renderToString } from '@usevibejs/ui/server';
import { expectWarning, mount } from '@usevibejs/ui/testing';
import { afterEach, expect, it, vi } from 'vitest';
import Assets from '../test/behavior/Assets.vibe';
import Properties from '../test/behavior/Properties.vibe';
import PropertyNames from '../test/behavior/PropertyNames.vibe';
import Range from '../test/behavior/Range.vibe';
import SlotRootUse from '../test/behavior/SlotRootUse.vibe';

it('hides an element only while :hidden is truthy', async () => {
  const w = mount(Properties);
  const hidden = () => w.element.querySelector('.hidden')!.getAttribute('hidden');
  expect(hidden()).toBe(null);
  await w.find('.show').trigger('click');
  expect(hidden()).toBe('');
  await w.find('.find').trigger('click');
  expect(hidden()).toBe('until-found');
});

it('writes the content that :innerHTML and :textContent bind', async () => {
  const w = mount(Properties);
  const html = (name: string) => w.element.querySelector(name)!.outerHTML;
  expect(html('.html')).toBe('<p class="html"><b>bold</b></p>');
  expect(html('.text')).toBe('<p class="text">&lt;b&gt;text&lt;/b&gt;</p>');
  await w.find('.clear').trigger('click');
  expect(html('.html')).toBe('<p class="html"></p>');
  expect(html('.text')).toBe('<p class="text"></p>');
});

it('writes them in a server render too', () => {
  const html = renderToString(createApp(Properties));
  expect(html).toContain('<p class="hidden">text</p>');
  expect(html).toContain('<p class="html"><b>bold</b></p>');
  expect(html).toContain('<p class="text">&lt;b>text&lt;/b></p>');
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('sets a name that is a DOM property of the element as that property', async () => {
  class XList extends HTMLElement {
    items: unknown;
  }
  customElements.define('x-list', XList);
  // jsdom has no media streams.
  Object.defineProperty(HTMLVideoElement.prototype, 'srcObject', { writable: true, value: null });
  const stream = {};
  const click = vi.fn<() => void>();
  const w = mount(PropertyNames, { props: { stream, click } });
  const get = (selector: string) => w.element.querySelector<HTMLElement>(selector)!;
  expect(get('video')).toMatchObject({ srcObject: stream, volume: 0.5 });
  expect(get('video').attributes).toHaveLength(0);
  const field = get('.field');
  expect(field).toMatchObject({ readOnly: false });
  field.click();
  expect(click).toHaveBeenCalledOnce();
  expect(get('.static').innerHTML).toBe('<b>static</b>');
  expect(get('label').outerHTML).toBe('<label for="field" class="named">label</label>');
  expect(get('x-list')).toMatchObject({ items: ['a'], title: 'list' });
  expect(get('svg').getAttribute('viewBox')).toBe('0 0 1 1');
  expect(get('.forced').getAttribute('value')).toBe('x');
  expect(get('.forced')).toMatchObject({ title: 'a', custom: 1 });
  await w.find('button').trigger('click');
  expect(field).toMatchObject({ readOnly: true });
});

it('does not clamp a range to the bounds before :min and :max are set', async () => {
  const w = mount(Range);
  const values = () => w.findAll('input').map((input) => Reflect.get(input.element, 'value'));
  expect(values()).toEqual(['150', '150']);
  await w.findAll('button')[0].trigger('click');
  await w.findAll('button')[1].trigger('click');
  expect(values()).toEqual(['150', '150']);
});

it('warns when the attributes of a component meet a component in its root slot', () => {
  expectWarning('VIBE5201');
  expect(mount(SlotRootUse).html()).toContain('leaf');
});

it('gives a relative address of the template the address of its file', () => {
  const src = mount(Assets).find('img').element.getAttribute('src');
  expect(src).toMatch(/\/assets\/logo\.svg$|^data:image\/svg/);
  expect(renderToString(createApp(Assets))).toContain(`src="${src}"`);
});
