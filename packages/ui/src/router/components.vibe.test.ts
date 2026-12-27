// @vitest-environment jsdom
// Runs the RouterView and RouterLink suites on their template twins, compiled by the built vibe().
import { createMemoryHistory, createRouter } from '@usevibejs/ui/router';
import { mount } from '@usevibejs/ui/testing';
import { expect, test } from 'vitest';
import * as suites from '../../test/router/components.suite.ts';
import TemplateRouterLink from '../../test/router/TemplateRouterLink.vibe';
import TemplateRouterView from '../../test/router/TemplateRouterView.vibe';

suites.RouterViewSuite.run(() => TemplateRouterView);
suites.RouterLinkSuite.run(() => TemplateRouterLink);

test('a link does not leave the site', () => {
  const routes = [{ path: '/:rest(.*)*', component: TemplateRouterView }];
  const router = createRouter({ history: createMemoryHistory(), routes });
  const w = mount(TemplateRouterLink, { props: { to: '/.//evil.com' }, plugins: [router] });
  expect(w.element.getAttribute('href')).toBe('/evil.com');
});

test('runs every router component suite on a compiled twin', () => {
  expect(new Set(Object.keys(suites))).toEqual(new Set(['RouterLinkSuite', 'RouterViewSuite']));
});
