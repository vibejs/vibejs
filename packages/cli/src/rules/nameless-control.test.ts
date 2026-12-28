import { expect, it } from 'vitest';
import { reportedIn, runOn } from '../../test/rules.ts';

const SCRIPT = `
import { ref } from '@usevibejs/ui';
import Card from './Card.vibe';
const text = ref('');
const html = '';
const attrs = {};
const go = () => {};
`;
const FILES = {
  'public/a.png': '',
  'public/a.mp4': '',
  'public/a.mp3': '',
  'public/a.vtt': '',
  'src/define.ts': "customElements.define('app-a', HTMLElement);",
  'src/Card.vibe': '<template><p id="card"><slot /></p></template>',
};
const on = (body: string) => reportedIn('VIBE8724', SCRIPT, body, FILES);

it('reports an element without a name', async () => {
  expect(
    await on(`<img src="/a.png" /><a href="/a"></a><button type="button"><svg /></button><h2> </h2>
<iframe src="/a.html" /><a href="/a"><img src="/a.png" alt="" /></a>
<button type="button"><span aria-hidden="true">x</span></button>`),
  ).toEqual(['<img', '<a', '<button', '<h2', '<iframe', '<a', '<button']);
  expect(
    await on(`<img src="/a.png" alt="" /><img src="/a.png" role="presentation" /><img src="/a.png" role="none" />
<img src="/a.png" aria-hidden="true" /><img v-bind="attrs" /><img :alt="text" src="/a.png" />
<a href="/a">a</a><a href="/a">{{ text }}</a><a href="/a" title="a" /><a id="top"></a>
<a href="/a"><Card /></a><a href="/a"><slot /></a><a href="/a"><template v-if="text">a</template></a>
<a href="/a"><img src="/a.png" alt="a" /></a><a href="/a"><img src="/a.png" :alt="text" /></a>
<a href="/a"><span v-text="text" /></a><a href="/a"><b v-bind="attrs" /></a><a href="/a"><i>a</i></a>
<button type="button" aria-label="a"><svg /></button><h2 v-html="html" /><h2 aria-hidden="true" />
<iframe src="/a.html" title="a" />`),
  ).toEqual([]);
});

it('reports a field without a label and a label without a field', async () => {
  expect(
    await on(`<input name="a" placeholder="a" /><select name="a" /><textarea name="a" />
<label>a</label><label>a <b>b</b></label>`),
  ).toEqual(['<input', '<select', '<textarea', '<label', '<label']);
  expect(
    await on(`<label>a <input name="a" /></label><label for="a">a</label><input id="a" />
<input type="hidden" name="a" /><input type="submit" /><input aria-label="a" /><Card><input name="a" /></Card>
<label>a <Card /></label><input v-bind="attrs" /><input aria-hidden="true" tabindex="-1" />`),
  ).toEqual([]);
});

it('reports what only a mouse can use', async () => {
  expect(
    await on(
      `<a @click="go">a</a><div @click="go">a <a>b</a><input type="hidden" /></div><p @mouseover="go">a</p><p @mouseout="go">a</p>`,
    ),
  ).toEqual(['<a', '<div', '@mouseover="go"', '@mouseout="go"']);
  expect(
    await on(`<button type="button" @click="go">a</button><div role="button" tabindex="0" @click="go">a</div>
<div @click="go" @keydown="go">a</div><div @click.self="go">a</div><div @click="go"><button type="button">a</button></div>
<div class="backdrop" @click="go" /><div @click="go">a <b v-html="html" /></div><div @click="go"><Card>a</Card></div>
<div v-bind="attrs" @click="go">a</div><div tabindex="-1" @click="go">a</div><div aria-hidden="true" @click="go">a</div>
<p @mouseover="go" @focusin="go" @mouseout="go" @blur="go">a</p><div @click.stop>a</div><app-a @click="go">a</app-a>`),
  ).toEqual([]);
});

it('reports what the focus and the reader disagree on', async () => {
  expect(
    await on(`<button type="button" aria-hidden="true">a</button><div aria-activedescendant="a" id="a" />
<button type="button" tabindex="3">a</button><button type="button" :tabindex="2">a</button>
<button type="button" accesskey="s">a</button><p :accesskey="text">a</p>`),
  ).toEqual([
    'aria-hidden="true"',
    '<div',
    'tabindex="3"',
    ':tabindex="2"',
    'accesskey="s"',
    ':accesskey="text"',
  ]);
  expect(
    await on(`<button type="button" aria-hidden="true" tabindex="-1">a</button><button type="button" aria-hidden="true" inert>a</button>
<button type="button" aria-hidden="true" disabled>a</button><p aria-hidden="true">a</p><input type="hidden" aria-hidden="true" />
<input aria-activedescendant="a" id="a" aria-label="a" /><div tabindex="0" aria-activedescendant="a">a</div>`),
  ).toEqual([]);
});

it('reports roles and values that the standards do not have', async () => {
  expect(
    await on(`<p role="allert">a</p><span role="checkbox" tabindex="0">a</span><button type="button" role="heading" aria-level="2">a</button>
<input autocomplete="e-mail" aria-label="a" /><input type="e-mail" aria-label="a" /><table><tbody><tr><td scope="col">a</td><td :scope="text">a</td></tr></tbody></table>`),
  ).toEqual([
    'role="allert"',
    'role="checkbox"',
    'role="heading"',
    'autocomplete="e-mail"',
    'type="e-mail"',
    'scope="col"',
    ':scope="text"',
  ]);
  expect(
    await on(`<p role="alert">a</p><p :role="text">a</p><span role="checkbox" aria-checked="false" tabindex="0">a</span>
<input type="checkbox" role="switch" aria-label="a" /><h2 role="heading">a</h2><div role="heading" aria-level="2">a</div>
<a role="img">a</a><p role="note">a</p><input autocomplete="section-a shipping street-address" aria-label="a" />
<input type="TEXT" aria-label="a" /><table><tbody><tr><th scope="row">a</th></tr></tbody></table><svg><a /><path role="x" /></svg>`),
  ).toEqual([]);
});

it('reports films, sounds and captions in the wrong place', async () => {
  expect(
    await on(`<video src="/a.mp4" /><video src="/a.mp4" autoplay><track kind="captions" src="/a.vtt" /></video><audio src="/a.mp3" autoplay />
<figure><p>a</p><figcaption>b</figcaption><p>c</p></figure><figure><div><figcaption>b</figcaption></div></figure>`),
  ).toEqual(['<video', 'autoplay', 'autoplay', '<figcaption', '<figcaption']);
  expect(
    await on(`<video src="/a.mp4" muted autoplay /><video :src="text"><track v-for="t in 2" :key="t" /></video><video /><audio src="/a.mp3" controls />
<figure><img src="/a.png" alt="" /><figcaption>b</figcaption></figure><figure><figcaption>b</figcaption><p>a</p></figure>
<figure><p>a</p><template v-if="text"><figcaption>b</figcaption></template></figure><figcaption>b</figcaption><Card><figcaption>b</figcaption></Card>`),
  ).toEqual([]);
});

it('reports an id that the template does not have', async () => {
  expect(
    await on(
      `<label for="note">a</label><input id="notes" /><section aria-labelledby="title notes">a</section>`,
    ),
  ).toEqual(['for="note"', 'aria-labelledby="title notes"']);
  expect(
    await on(`<label for="card">a</label><label for="note">a</label><Card id="note" />`),
  ).toEqual([]);
  expect(await on(`<label for="note">a</label><input :id="text" />`)).toEqual([]);
  expect(await on(`<label for="note">a</label><Card v-bind="attrs" />`)).toEqual([]);
});

const pages = (html: string) =>
  runOn({ 'src/a.ts': 'export {};', 'index.html': html }).then(({ diagnostics }) =>
    diagnostics.map((d) => `${d.code} ${d.loc}`),
  );

it('reports a page without its language', async () => {
  expect(await pages('<!doctype html>\n<html class="a">')).toEqual(['VIBE8724 index.html:2:1']);
  expect(await pages('<!doctype html>\n<html class="a" lang="en">')).toEqual([]);
  expect(await pages('<p>a</p>')).toEqual([]);
  expect(await pages('<!-- vibe-allow VIBE8724: the server adds it -->\n<html>')).toEqual([]);
});
