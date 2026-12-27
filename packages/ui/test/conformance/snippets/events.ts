import { click, snippet } from '../snippet.ts';

/** Listeners, modifiers and keys. */
export const events = {
  'inline, method and arrow handlers': snippet(
    `
const count = ref(0);
function greet(event: Event) { log('greet', event); }
function say(message: string, event?: Event) { log(message, event); }
---
<button class="a" @click="count++">{{ count }}</button><button class="b" @click="greet">b</button><button class="c" @click="say('hi')">c</button><button class="d" @click="say('hi', $event)">d</button><button class="e" @click="(event) => say('arrow', event)">e</button><button class="f" @click="count++; say('two')">f</button><button class="g" @click="() => { count = 9; }">g</button>`,
    {},
    [click('.a'), click('.b'), click('.c'), click('.d'), click('.e'), click('.f'), click('.g')],
  ),
  'v-on in its long form and a handler that is undefined': snippet(
    `
const maybe = ref<(() => void) | undefined>();
---
<button v-on:click="maybe">a</button><i @click="maybe = () => log('called')"></i>`,
    {},
    [click('button'), click('i'), click('button')],
  ),
  'a handler on an object': snippet(
    `
const actions = reactive({ save: () => log('save'), other: () => log('other') });
---
<button class="a" @click="actions.save">a</button><button class="b" @click="actions['other']">b</button><i @click="actions.save = actions.other"></i>`,
    {},
    [click('.a'), click('.b'), click('i'), click('.a')],
  ),
  '.stop, .self and .capture': snippet(
    `
<div class="outer" @click="log('outer')" @click.capture="log('capture')"><div class="self" @click.self="log('self')"><button class="a" @click.stop="log('stop')">a</button><button class="b" @click="log('b')">b</button></div></div>`,
    {},
    [click('.a'), click('.b'), click('.self')],
  ),
  '.prevent alone and with a handler': snippet(
    `
const check = (event: Event) => log('prevented', event.defaultPrevented);
---
<div @click="check"><a href="#x" class="a" @click.prevent>a</a><a href="#y" class="b" @click.prevent="check">b</a><a href="#z" class="c" @click.stop.prevent="check">c</a></div><form @submit.prevent="log('submit')"><button class="s">s</button></form>`,
    {},
    [click('.a'), click('.b'), click('.c'), click('.s')],
  ),
  '.once and .passive': snippet(
    `
<button class="a" @click.once="log('once')">a</button><div class="b" @scroll.passive="log('scroll')">b</div>`,
    {},
    [click('.a'), click('.a'), (p) => p.fire('.b', 'scroll')],
  ),
  'the order of .self and .prevent': snippet(
    `
const check = (event: Event) => log(event.defaultPrevented);
---
<div @click="check"><div class="a" @click.self.prevent="log('a')"><i class="ai">i</i></div><div class="b" @click.prevent.self="log('b')"><i class="bi">i</i></div></div>`,
    {},
    [click('.a'), click('.ai'), click('.b'), click('.bi')],
  ),
  'key modifiers': snippet(
    `
<input @keydown.enter="log('enter')" @keydown.page-down="log('page')" @keydown.esc="log('esc')" @keydown.space="log('space')" @keydown.up="log('up')" @keydown.delete="log('delete')" @keydown.a="log('a')" @keydown.tab.prevent="log('tab')">`,
    {},
    [
      'Enter',
      'PageDown',
      'Escape',
      ' ',
      'ArrowUp',
      'Delete',
      'Backspace',
      'a',
      'A',
      'Tab',
      'x',
    ].map((key) => (p) => p.key('input', key)),
  ),
  'system key modifiers and .exact': snippet(
    `
<input @keydown.ctrl.enter="log('ctrl enter')" @keydown.alt.enter.exact="log('alt only')"><button class="a" @click.ctrl="log('ctrl')">a</button><button class="b" @click.ctrl.exact="log('only ctrl')">b</button><button class="c" @click.exact="log('none')">c</button><button class="d" @click.shift.meta="log('both')">d</button>`,
    {},
    [
      (p) => p.key('input', 'Enter'),
      (p) => p.key('input', 'Enter', { ctrlKey: true }),
      (p) => p.key('input', 'Enter', { ctrlKey: true, altKey: true }),
      (p) => p.key('input', 'Enter', { altKey: true }),
      click('.a'),
      click('.a', { ctrlKey: true, shiftKey: true }),
      click('.b', { ctrlKey: true, shiftKey: true }),
      click('.b', { ctrlKey: true }),
      click('.c', { ctrlKey: true }),
      click('.c'),
      click('.d', { shiftKey: true }),
      click('.d', { shiftKey: true, metaKey: true }),
    ],
  ),
  'mouse button modifiers': snippet(
    `
<button @click.left="log('left')" @click.right.prevent="log('right')" @click.middle="log('middle')" @mousedown.right="log('down')">a</button>`,
    {},
    [
      click('button'),
      (p) =>
        p.get('button').dispatchEvent(new MouseEvent('contextmenu', { button: 2, bubbles: true })),
      (p) => p.get('button').dispatchEvent(new MouseEvent('mouseup', { button: 1, bubbles: true })),
      (p) =>
        p.get('button').dispatchEvent(new MouseEvent('mousedown', { button: 2, bubbles: true })),
    ],
  ),
  'v-on with an object': snippet(
    `
<button v-on="{ click: () => log('click'), focus: () => log('focus') }">a</button>`,
    {},
    [click('button')],
  ),
  'a dynamic event name': snippet(
    `
const name = ref('click');
---
<button @[name]="log('event', name)">a</button><i @click="name = 'dblclick'"></i>`,
    {},
    [click('button'), click('i'), click('button'), (p) => p.fire('button', 'dblclick')],
  ),
  'two listeners of one event': snippet(
    `
<button @click="log('first')" @click.stop="log('second')">a</button>`,
    {},
    [click('button')],
  ),
  'several changes in one handler render once': snippet(
    `
const a = ref(0);
const b = ref(0);
onUpdated(() => log('updated'));
---
<p>{{ a }} {{ b }}</p><button @click="a++; b++; a++">b</button>`,
    {},
    [click('button')],
  ),
  'nextTick after a change': snippet(
    `
const n = ref(0);
const el = useTemplateRef<HTMLElement>('el');
async function add() { n.value++; log(el.value!.textContent); await nextTick(); log(el.value!.textContent); }
---
<p ref="el">{{ n }}</p><button @click="add">b</button>`,
    {},
    [click('button')],
  ),
  'a handler that throws': snippet(
    `
const n = ref(0);
function fail() { n.value++; throw new Error('x'); }
---
<button @click="fail">{{ n }}</button>`,
    {},
    [click('button'), click('button')],
  ),
  'a listener added while its event bubbles': snippet(
    `
const open = ref(false);
---
<div @click="open ? log('outside') : undefined"><button @click="open = true">a</button><p v-if="open" @click="log('p')">p</p></div>`,
    {},
    [click('button'), click('p')],
  ),
};
