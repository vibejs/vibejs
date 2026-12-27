// @vitest-environment jsdom
// Bindings that a plain attribute cannot hold, on output of the built vibe().
import { createApp } from '@usevibejs/ui';
import { renderToString } from '@usevibejs/ui/server';
import { mount } from '@usevibejs/ui/testing';
import { expect, it } from 'vitest';
import Properties from '../test/behavior/Properties.vibe';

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
